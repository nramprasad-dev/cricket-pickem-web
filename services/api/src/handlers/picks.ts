
import { ok, created, badRequest, forbidden, serverError } from '../util/http.js';
import { ddb, TABLE } from '../util/ddb.js';
import { GetCommand, PutCommand, UpdateCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';

async function getMatch(leagueId: string, matchId: string) {
  const q = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `LEAGUE#${leagueId}`, SK: `MATCH#${matchId}` } }));
  return q.Item;
}

export const handler = async (event: any) => {
  try {
    const method = event.httpMethod;
    const userId = event.requestContext.authorizer.claims.sub;

    if (method === 'GET' && event.resource === '/v1/me/leagues/{leagueId}/matches/{matchId}/pick') {
      const leagueId = event.pathParameters.leagueId;
      const matchId = event.pathParameters.matchId;
      const q = await ddb.send(new QueryCommand({
        TableName: TABLE,
        IndexName: 'GSI3',
        KeyConditionExpression: 'GSI3PK = :u AND GSI3SK = :k',
        ExpressionAttributeValues: { ':u': `USER#${userId}`, ':k': `LEAGUE#${leagueId}#MATCH#${matchId}` },
        Limit: 1,
      }));
      return ok((q.Items || [])[0] || {});
    }

    if (method === 'POST' && event.resource === '/v1/leagues/{leagueId}/matches/{matchId}/pick') {
      const leagueId = event.pathParameters.leagueId;
      const matchId = event.pathParameters.matchId;
      const body = JSON.parse(event.body || '{}');
      if (!body.pickedTeam) return badRequest('pickedTeam required');
      const match = await getMatch(leagueId, matchId);
      if (!match) return badRequest('Match not found');
      const now = Date.now();
      if (match.status === 'Completed' || now >= new Date(match.lockTime).getTime()) {
        return forbidden();
      }
      const item = { PK: `LEAGUE#${leagueId}#MATCH#${matchId}`, SK: `PICK#${userId}`, pickedTeam: body.pickedTeam, createdAt: new Date().toISOString(), isLocked: false, GSI3PK: `USER#${userId}`, GSI3SK: `LEAGUE#${leagueId}#MATCH#${matchId}`, GSI4PK: `LEAGUE#${leagueId}#MATCH#${matchId}`, GSI4SK: `PICK#${userId}` };
      await ddb.send(new PutCommand({ TableName: TABLE, Item: item }));
      return created({ saved: true });
    }

    return badRequest('Unsupported route');
  } catch (e:any) {
    return serverError(e);
  }
};
