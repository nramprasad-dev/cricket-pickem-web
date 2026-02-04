
import { ddb, TABLE } from '../util/ddb.js';
import { GetCommand, QueryCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

function mulOf(n:number, m:number){ return m>0 && n>0 && n % m === 0; }

export const handler = async (event: any) => {
  const leagueId = event.leagueId;
  const matchId  = event.matchId;
  if (!leagueId || !matchId) return { statusCode: 400, body: 'leagueId & matchId required' };

  // Load match
  const mres = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `LEAGUE#${leagueId}`, SK: `MATCH#${matchId}` } }));
  const match = mres.Item;
  if (!match) return { statusCode: 404, body: 'Match not found' };

  const status = match.status;
  const winner = match.winner;

  // Skip scoring for No Result / Tied / Abandoned / Postponed
  if (status && ['NoResult','Tied','Abandoned','Postponed'].includes(status)) {
    console.log('No-op scoring for status', status);
    return { statusCode: 200, body: JSON.stringify({ skipped: status }) };
  }

  if (status !== 'Completed' || !winner) {
    console.log('Not completed or winner missing; skipping');
    return { statusCode: 200, body: JSON.stringify({ skipped: true }) };
  }

  // Fetch all picks for match
  const picksQ = await ddb.send(new QueryCommand({
    TableName: TABLE,
    IndexName: 'GSI4',
    KeyConditionExpression: 'GSI4PK = :k',
    ExpressionAttributeValues: { ':k': `LEAGUE#${leagueId}#MATCH#${matchId}` }
  }));
  const picks = (picksQ.Items || []);

  // Fetch members to identify no-pick users
  const memQ = await ddb.send(new QueryCommand({
    TableName: TABLE,
    KeyConditionExpression: 'PK = :p AND begins_with(SK, :m)',
    ExpressionAttributeValues: { ':p': `LEAGUE#${leagueId}`, ':m': 'MEMBER#' }
  }));
  const members = (memQ.Items || []).map(i => i.SK.replace('MEMBER#',''));
  const pickedUserIds = new Set(picks.map((p:any) => (p.SK as string).replace('PICK#','')));
  const noPickUserIds = members.filter(u => !pickedUserIds.has(u));

  const correct = picks.filter((p:any) => p.pickedTeam === winner);
  const incorrect = picks.filter((p:any) => p.pickedTeam && p.pickedTeam !== winner);

  const incorrectCount = incorrect.length + noPickUserIds.length;
  const correctCount = correct.length;
  const perCorrect = correctCount > 0 ? (incorrectCount * 10) / correctCount : 0;

  // Apply results
  // 1) Incorrect picks → -10
  for (const p of incorrect) {
    await ddb.send(new UpdateCommand({ TableName: TABLE, Key: { PK: p.PK, SK: p.SK }, UpdateExpression: 'SET pointsForMatch = :pt, outcome = :o, isLocked = :lk', ExpressionAttributeValues: { ':pt': -10, ':o': 'L', ':lk': true } }));
    await updateAggregates(leagueId, (p.SK as string).replace('PICK#',''),-10,'L');
  }

  // 2) No-pick users → create NP = -10
  for (const uid of noPickUserIds) {
    const pk = `LEAGUE#${leagueId}#MATCH#${matchId}`;
    const sk = `PICK#${uid}`;
    await ddb.send(new PutCommand({ TableName: TABLE, Item: { PK: pk, SK: sk, pickedTeam: null, createdAt: new Date().toISOString(), pointsForMatch: -10, outcome: 'NP', isLocked: true, GSI3PK: `USER#${uid}`, GSI3SK: `LEAGUE#${leagueId}#MATCH#${matchId}`, GSI4PK: pk, GSI4SK: sk } }));
    await updateAggregates(leagueId, uid,-10,'NP');
  }

  // 3) Correct picks → perCorrect
  for (const p of correct) {
    await ddb.send(new UpdateCommand({ TableName: TABLE, Key: { PK: p.PK, SK: p.SK }, UpdateExpression: 'SET pointsForMatch = :pt, outcome = :o, isLocked = :lk', ExpressionAttributeValues: { ':pt': perCorrect, ':o': 'W', ':lk': true } }));
    await updateAggregates(leagueId, (p.SK as string).replace('PICK#',''), perCorrect,'W');
  }

  return { statusCode: 200, body: JSON.stringify({ scored: true, perCorrect }) };
};

async function updateAggregates(leagueId: string, userId: string, deltaPoints: number, outcome: 'W'|'L'|'NP') {
  // Load current aggregate
  const aggKey = { PK: `LEAGUE#${leagueId}`, SK: `AGG#USER#${userId}` };
  const res = await ddb.send(new GetCommand({ TableName: TABLE, Key: aggKey }));
  const agg = res.Item || { totalPoints: 0, wins:0, losses:0, currentCorrectStreak:0, currentIncorrectStreak:0, last5Results: [] as string[] };

  // Update totals
  agg.totalPoints = (agg.totalPoints || 0) + deltaPoints;
  const last5: string[] = Array.isArray(agg.last5Results) ? agg.last5Results : [];

  if (outcome === 'W') {
    agg.wins = (agg.wins || 0) + 1;
    agg.currentCorrectStreak = (agg.currentCorrectStreak || 0) + 1;
    agg.currentIncorrectStreak = 0;
    last5.push('W');
  } else {
    // 'L' OR 'NP' both count as a loss per spec
    agg.losses = (agg.losses || 0) + 1;
    agg.currentIncorrectStreak = (agg.currentIncorrectStreak || 0) + 1;
    agg.currentCorrectStreak = 0;
    last5.push('L');
  }

  // trim last5
  while (last5.length > 5) last5.shift();
  agg.last5Results = last5;

  // Streak awards every multiple of N (default 5)
  const mult = parseInt(process.env.STREAK_MULTIPLE || '5', 10);
  const awardEach = (process.env.AWARD_EACH_MULTIPLE || 'true') === 'true';

  let streakDelta = 0;
  if (awardEach && outcome === 'W' && mulOf(agg.currentCorrectStreak, mult)) streakDelta += 20;
  if (awardEach && (outcome === 'L' || outcome === 'NP') && mulOf(agg.currentIncorrectStreak, mult)) streakDelta -= 20;

  agg.totalPoints = (agg.totalPoints || 0) + streakDelta;

  await ddb.send(new UpdateCommand({ TableName: TABLE, Key: aggKey, UpdateExpression: 'SET totalPoints = :tp, wins = :w, losses = :l, currentCorrectStreak = :cs, currentIncorrectStreak = :is, last5Results = :last', ExpressionAttributeValues: { ':tp': agg.totalPoints, ':w': agg.wins || 0, ':l': agg.losses || 0, ':cs': agg.currentCorrectStreak || 0, ':is': agg.currentIncorrectStreak || 0, ':last': agg.last5Results } }));
}
