
import { ok, created, badRequest, serverError } from '../util/http.js';
import { ddb, TABLE } from '../util/ddb.js';
import { PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { v4 as uuid } from 'uuid';

function computeTimes(startISO: string) {
  const start = new Date(startISO).getTime();
  const toss = new Date(start - 30*60*1000).toISOString();
  const lock = new Date(start - 35*60*1000).toISOString();
  return { tossTime: toss, lockTime: lock };
}

export const handler = async (event: any) => {
  try {
    const method = event.httpMethod;

    if (method === 'GET' && event.resource === '/v1/leagues/{leagueId}/matches') {
      const leagueId = event.pathParameters.leagueId;
      const q = await ddb.send(new QueryCommand({
        TableName: TABLE,
        KeyConditionExpression: 'PK = :p AND begins_with(SK, :m)',
        ExpressionAttributeValues: { ':p': `LEAGUE#${leagueId}`, ':m': 'MATCH#' }
      }));
      return ok(q.Items || []);
    }

    if (method === 'POST' && event.resource === '/v1/leagues/{leagueId}/matches') {
      const leagueId = event.pathParameters.leagueId;
      const body = JSON.parse(event.body || '{}');
      const matchId = body.matchId || uuid();
      if (!body.teamA || !body.teamB || !body.startTime) return badRequest('teamA, teamB, startTime required');
      const { tossTime, lockTime } = computeTimes(body.startTime);
      await ddb.send(new PutCommand({
        TableName: TABLE,
        Item: { PK: `LEAGUE#${leagueId}`, SK: `MATCH#${matchId}`, teamA: body.teamA, teamB: body.teamB, startTime: body.startTime, tossTime, lockTime, status: 'Scheduled', winner: null },
        ConditionExpression: 'attribute_not_exists(PK)'
      }));
      return created({ matchId });
    }

    if (method === 'PATCH' && event.resource === '/v1/leagues/{leagueId}/matches/{matchId}') {
      const leagueId = event.pathParameters.leagueId;
      const matchId = event.pathParameters.matchId;
      const body = JSON.parse(event.body || '{}');
      const expr = ['SET'];
      const names: any = {}; const values: any = {};
      for (const [k,v] of Object.entries(body)) { expr.push(`#${k} = :${k}`); names['#'+k]=k; values[':'+k]=v; }
      await ddb.send(new UpdateCommand({ TableName: TABLE, Key: { PK: `LEAGUE#${leagueId}`, SK: `MATCH#${matchId}` }, UpdateExpression: expr.join(' '), ExpressionAttributeNames: names, ExpressionAttributeValues: values }));
      return ok({ updated: true });
    }

    if (method === 'POST' && event.resource === '/v1/leagues/{leagueId}/matches/{matchId}/winner') {
      const leagueId = event.pathParameters.leagueId;
      const matchId = event.pathParameters.matchId;
      const body = JSON.parse(event.body || '{}');
      if (!body.winner) return badRequest('winner required');
      await ddb.send(new UpdateCommand({ TableName: TABLE, Key: { PK: `LEAGUE#${leagueId}`, SK: `MATCH#${matchId}` }, UpdateExpression: 'SET #w = :w, #s = :c', ExpressionAttributeNames: { '#w': 'winner', '#s': 'status' }, ExpressionAttributeValues: { ':w': body.winner, ':c': 'Completed' } }));
      // NOTE: Scoring workflow (pool + streaks) should be triggered here (e.g., EventBridge or another Lambda call)
      return ok({ published: true });
    }

    return badRequest('Unsupported route');
  } catch (e:any) {
    return serverError(e);
  }
};
