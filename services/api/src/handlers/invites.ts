
import { ok, created, badRequest, forbidden, serverError } from '../util/http.js';
import { ddb, TABLE } from '../util/ddb.js';
import { PutCommand, GetCommand, QueryCommand, UpdateCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';

function code(len=6) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s=''; for (let i=0;i<len;i++) s += chars[Math.floor(Math.random()*chars.length)];
  return s;
}

export const handler = async (event: any) => {
  try {
    const method = event.httpMethod;

    if (method === 'POST' && event.resource === '/v1/leagues/{leagueId}/invites') {
      const leagueId = event.pathParameters.leagueId;
      const c = code(8);
      await ddb.send(new PutCommand({
        TableName: TABLE,
        Item: { PK: `LEAGUE#${leagueId}`, SK: `INVITE#${c}`, GSI2PK: `INVITE#${c}`, GSI2SK: `LEAGUE#${leagueId}`, usesRemaining: 50 },
        ConditionExpression: 'attribute_not_exists(PK)'
      }));
      return created({ code: c });
    }

    if (method === 'GET' && event.resource === '/v1/invites/{code}') {
      const codeV = event.pathParameters.code;
      const q = await ddb.send(new QueryCommand({
        TableName: TABLE,
        IndexName: 'GSI2',
        KeyConditionExpression: 'GSI2PK = :c',
        ExpressionAttributeValues: { ':c': `INVITE#${codeV}` },
      }));
      const item = (q.Items || [])[0];
      return item ? ok({ leagueId: item.GSI2SK.split('#')[1] }) : badRequest('Invalid code');
    }

    if (method === 'POST' && event.resource === '/v1/invites/{code}/accept') {
      const userId = event.requestContext.authorizer.claims.sub;
      const codeV = event.pathParameters.code;
      const q = await ddb.send(new QueryCommand({
        TableName: TABLE,
        IndexName: 'GSI2',
        KeyConditionExpression: 'GSI2PK = :c',
        ExpressionAttributeValues: { ':c': `INVITE#${codeV}` },
      }));
      const invite = (q.Items || [])[0];
      if (!invite) return badRequest('Invalid code');
      const leagueId = invite.GSI2SK.split('#')[1];
      await ddb.send(new TransactWriteCommand({
        TransactItems: [
          { Update: { TableName: TABLE, Key: { PK: invite.PK, SK: invite.SK }, UpdateExpression: 'SET usesRemaining = usesRemaining - :one', ConditionExpression: 'usesRemaining > :zero', ExpressionAttributeValues: { ':one': 1, ':zero': 0 } } },
          { Put: { TableName: TABLE, Item: { PK: `LEAGUE#${leagueId}`, SK: `MEMBER#${userId}`, GSI1PK: `USER#${userId}`, GSI1SK: `MEMBER#${leagueId}`, role: 'member', joinedAt: new Date().toISOString() }, ConditionExpression: 'attribute_not_exists(PK)' } }
        ]
      }));
      return ok({ joined: leagueId });
    }

    return badRequest('Unsupported route');
  } catch (e:any) {
    return serverError(e);
  }
};
