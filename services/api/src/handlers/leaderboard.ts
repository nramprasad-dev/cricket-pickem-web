
import { ok, badRequest, serverError } from '../util/http.js';
import { ddb, TABLE } from '../util/ddb.js';
import { QueryCommand } from '@aws-sdk/lib-dynamodb';

export const handler = async (event: any) => {
  try {
    if (event.httpMethod === 'GET' && event.resource === '/v1/leagues/{leagueId}/leaderboard') {
      const leagueId = event.pathParameters.leagueId;
      const q = await ddb.send(new QueryCommand({
        TableName: TABLE,
        KeyConditionExpression: 'PK = :p AND begins_with(SK, :a)',
        ExpressionAttributeValues: { ':p': `LEAGUE#${leagueId}`, ':a': 'AGG#USER#' }
      }));
      const items = (q.Items || []).sort((a,b) => (a.totalPoints ?? 0) - (b.totalPoints ?? 0));
      return ok(items);
    }
    return badRequest('Unsupported route');
  } catch (e:any) {
    return serverError(e);
  }
};
