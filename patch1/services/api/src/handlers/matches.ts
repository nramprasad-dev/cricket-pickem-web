
import { ok, created, badRequest, serverError, forbidden } from '../util/http.js';
import { ddb, TABLE } from '../util/ddb.js';
import { PutCommand, QueryCommand, UpdateCommand, GetCommand } from '@aws-sdk/lib-dynamodb';
import { v4 as uuid } from 'uuid';
import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda';
import { assertLeagueAdmin } from '../util/league.js';

const lambdaClient = new LambdaClient({});

function computeTimes(startISO: string) {
  const start = new Date(startISO).getTime();
  const toss = new Date(start - 30*60*1000).toISOString();
  const lock = new Date(start - 35*60*1000).toISOString();
  return { tossTime: toss, lockTime: lock };
}

async function getMatch(leagueId: string, matchId: string) {
  const res = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `LEAGUE#${leagueId}`, SK: `MATCH#${matchId}` } }));
  return res.Item;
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
      await assertLeagueAdmin(event, leagueId);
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
      await assertLeagueAdmin(event, leagueId);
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
      await assertLeagueAdmin(event, leagueId);
      const body = JSON.parse(event.body || '{}');
      const status = body.status || 'Completed'; // allow NoResult/Tied/Abandoned/Postponed
      if (status === 'Completed' && !body.winner) return badRequest('winner required when status=Completed');

      await ddb.send(new UpdateCommand({
        TableName: TABLE,
        Key: { PK: `LEAGUE#${leagueId}`, SK: `MATCH#${matchId}` },
        UpdateExpression: 'SET #w = :w, #s = :s',
        ExpressionAttributeNames: { '#w': 'winner', '#s': 'status' },
        ExpressionAttributeValues: { ':w': body.winner ?? null, ':s': status }
      }));

      // Invoke scorer to process results (it will no-op for NoResult/Tied/Abandoned/Postponed)
      await lambdaClient.send(new InvokeCommand({
        FunctionName: process.env.AWS_LAMBDA_FUNCTION_NAME?.replace('MatchesFn','ScorerFn') || 'ScorerFn',
        InvocationType: 'Event',
        Payload: Buffer.from(JSON.stringify({ leagueId, matchId }))
      }));

      return ok({ published: true, status });
    }

    return badRequest('Unsupported route');
  } catch (e:any) {
    return serverError(e);
  }
};
