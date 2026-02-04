
import { ddb, TABLE } from './ddb.js';
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { isGlobalAdmin, getUserId } from './auth.js';

export async function assertLeagueAdmin(event: any, leagueId: string) {
  if (isGlobalAdmin(event)) return true;
  const userId = getUserId(event);
  const res = await ddb.send(new GetCommand({
    TableName: TABLE,
    Key: { PK: `LEAGUE#${leagueId}`, SK: `MEMBER#${userId}` }
  }));
  if (res.Item && res.Item.role === 'admin') return true;
  throw Object.assign(new Error('Forbidden'), { statusCode: 403 });
}
