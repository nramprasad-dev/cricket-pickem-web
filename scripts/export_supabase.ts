
/**
 * Export Supabase Postgres tables to JSON files (run locally).
 * Usage:
 *  CONNECTION=postgresql://user:pass@host:6543/db node ./dist/export_supabase.js
 */
import { writeFileSync } from 'fs';
import { Client } from 'pg';

async function run() {
  const conn = process.env.CONNECTION;
  if (!conn) throw new Error('Set CONNECTION env var to your Supabase connection string');
  const client = new Client({ connectionString: conn });
  await client.connect();
  const tables = ['users','matches','picks','score_events'];
  for (const t of tables) {
    const res = await client.query(`select * from ${t}`);
    writeFileSync(`${t}.json`, JSON.stringify(res.rows, null, 2));
    console.log(`Exported ${t}: ${res.rowCount} rows`);
  }
  await client.end();
}
run().catch(e => { console.error(e); process.exit(1); });
