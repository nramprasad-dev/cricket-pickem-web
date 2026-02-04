
/**
 * Transform & import exported JSON into DynamoDB single-table.
 * Usage:
 *  TABLE=Pickem REGION=us-east-1 node ./dist/import_dynamodb.js
 */
import { readFileSync } from 'fs';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, BatchWriteCommand } from '@aws-sdk/lib-dynamodb';
import { v4 as uuid } from 'uuid';

const TABLE = process.env.TABLE || 'Pickem';
const REGION = process.env.REGION || process.env.AWS_REGION || 'us-east-1';
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({ region: REGION }), { marshallOptions: { removeUndefinedValues: true } });

function chunk<T>(arr: T[], size=25) { const out: T[][] = []; for (let i=0;i<arr.length;i+=size) out.push(arr.slice(i,i+size)); return out; }

async function writeAll(items: any[]) {
  for (const group of chunk(items)) {
    await ddb.send(new BatchWriteCommand({
      RequestItems: { [TABLE]: group.map(Item => ({ PutRequest: { Item } })) }
    }));
  }
}

async function run() {
  const users = JSON.parse(readFileSync('users.json','utf-8'));
  const matches = JSON.parse(readFileSync('matches.json','utf-8'));
  const picks = JSON.parse(readFileSync('picks.json','utf-8'));
  let items: any[] = [];

  // Users → PROFILE + initial AGG
  for (const u of users) {
    const uid = u.id || uuid();
    items.push({ PK: `USER#${uid}`, SK: 'PROFILE', email: u.email, name: u.name, isGlobalAdmin: !!u.is_admin, totals: { points: u.total_points||0, wins: u.wins||0, losses: u.losses||0, currentCorrectStreak: u.current_correct_streak||0, currentIncorrectStreak: u.current_incorrect_streak||0, last5Results: u.last_5_results||[] } });
    items.push({ PK: `LEAGUE#ipl-2026`, SK: `AGG#USER#${uid}`, totalPoints: u.total_points||0, wins: u.wins||0, losses: u.losses||0, currentCorrectStreak: u.current_correct_streak||0, currentIncorrectStreak: u.current_incorrect_streak||0, last5Results: u.last_5_results||[] });
    items.push({ PK: `LEAGUE#ipl-2026`, SK: `MEMBER#${uid}`, role: 'member', joinedAt: new Date().toISOString(), GSI1PK: `USER#${uid}`, GSI1SK: `MEMBER#ipl-2026` });
  }

  // Matches → MATCH
  for (const m of matches) {
    const mid = m.id || uuid();
    const start = m.start_time || new Date().toISOString();
    const startMs = Date.parse(start);
    const tossTime = new Date(startMs - 30*60*1000).toISOString();
    const lockTime = new Date(startMs - 35*60*1000).toISOString();
    items.push({ PK: `LEAGUE#ipl-2026`, SK: `MATCH#${mid}`, teamA: m.team_a, teamB: m.team_b, startTime: start, tossTime, lockTime, status: m.status || 'Scheduled', winner: m.winner || null });
  }

  // Picks → PICK
  for (const p of picks) {
    const uid = p.user_id; const mid = p.match_id; if (!uid || !mid) continue;
    items.push({ PK: `LEAGUE#ipl-2026#MATCH#${mid}`, SK: `PICK#${uid}`, pickedTeam: p.picked_team, createdAt: p.created_at || new Date().toISOString(), pointsForMatch: p.points_for_match || 0, outcome: p.outcome || null, isLocked: !!p.is_locked, GSI3PK: `USER#${uid}`, GSI3SK: `LEAGUE#ipl-2026#MATCH#${mid}`, GSI4PK: `LEAGUE#ipl-2026#MATCH#${mid}`, GSI4SK: `PICK#${uid}` });
  }

  console.log(`Writing ${items.length} items to ${TABLE} ...`);
  await writeAll(items);
  console.log('Done');
}

run().catch(e => { console.error(e); process.exit(1); });
