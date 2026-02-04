
import { ok, created, badRequest, forbidden, serverError } from '../util/http.js';
import { ddb, TABLE } from '../util/ddb.js';
import { PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { v4 as uuid } from 'uuid';
import { isGlobalAdmin, getUserId } from '../util/auth.js';

export const handler = async (event: any) => {
  try {
    const method = event.httpMethod;
    if (method === 'GET' && event.resource === '/v1/leagues') {
      const userId = getUserId(event);
      const q = await ddb.send(new QueryCommand({
        TableName: TABLE,
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :u AND begins_with(GSI1SK, :m)',
        ExpressionAttributeValues: { ':u': `USER#${userId}`, ':m': 'MEMBER#' },
      }));
      return ok(q.Items || []);
    }

    if (method === 'POST' && event.resource === '/v1/leagues') {
      if (!isGlobalAdmin(event)) return forbidden();
      const body = JSON.parse(event.body || '{}');
      const leagueId = body.leagueId || uuid();
      const name = body.name || 'IPL 2026';
      await ddb.send(new PutCommand({
        TableName: TABLE,
        Item: { PK: `LEAGUE#${leagueId}`, SK: 'META', name, season: body.season || '2026' },
        ConditionExpression: 'attribute_not_exists(PK)'
      }));
      return created({ leagueId, name });
    }

    if (method === 'GET' && event.resource === '/v1/leagues/{leagueId}') {
      const leagueId = event.pathParameters.leagueId;
      const q = await ddb.send(new QueryCommand({
        TableName: TABLE,
        KeyConditionExpression: 'PK = :p',
        ExpressionAttributeValues: { ':p': `LEAGUE#${leagueId}` },
      }));
      const meta = (q.Items || []).find(i => i.SK === 'META');
      return meta ? ok(meta) : badRequest('League not found');
    }

    if (method === 'GET' && event.resource === '/v1/leagues/{leagueId}/members') {
      const leagueId = event.pathParameters.leagueId;
      const q = await ddb.send(new QueryCommand({
        TableName: TABLE,
        KeyConditionExpression: 'PK = :p AND begins_with(SK, :m)',
        ExpressionAttributeValues: { ':p': `LEAGUE#${leagueId}`, ':m': 'MEMBER#' },
      }));
      return ok(q.Items || []);
    }

    return badRequest('Unsupported route');
  } catch (e:any) {
    return serverError(e);
  }
};
