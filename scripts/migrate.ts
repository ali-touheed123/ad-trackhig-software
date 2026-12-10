import 'dotenv/config';
import { execSync } from 'node:child_process';
import { runClickHouseMigrations } from '../db/clickhouse/migrate.js';

async function main() {
  console.log('Running Supabase local migrations...');
  execSync('npx supabase --workdir db migration up --local', { stdio: 'inherit' });

  console.log('Running ClickHouse migrations...');
  const ch = await runClickHouseMigrations();
  console.log(`ClickHouse applied: ${ch.applied.length}, skipped: ${ch.skipped.length}`);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
