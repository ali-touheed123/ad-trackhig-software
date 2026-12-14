import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Redis } from 'ioredis';
import { Pool } from 'pg';
import { runAutomationsTick } from './automation.js';
import { runAutoApprovalOnce } from './autoApprove.js';
import { runMonthlyBillingTick } from './billing.js';
import { createChClient, ensureConsumerGroups, runIngestOnce } from './ingest.js';

const rootDir = path.resolve(process.cwd(), '../..');
for (const p of [
  path.resolve(process.cwd(), '.env.local'),
  path.resolve(rootDir, '.env.local'),
  path.resolve(process.cwd(), '.env'),
  path.resolve(rootDir, '.env'),
]) {
  if (fs.existsSync(p)) {
    dotenv.config({ path: p });
    break;
  }
}

const redis = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
const pg = new Pool({ connectionString: process.env.DATABASE_URL });
const ch = createChClient({
  clickhouseUrl: process.env.CLICKHOUSE_URL ?? 'http://127.0.0.1:8123',
  clickhouseDatabase: process.env.CLICKHOUSE_DATABASE ?? 'brand_analytics',
  clickhouseUser: process.env.CLICKHOUSE_USER ?? 'default',
  clickhousePassword: process.env.CLICKHOUSE_PASSWORD ?? 'clickhouse_dev',
});

let running = true;
process.on('SIGINT', () => {
  running = false;
});
process.on('SIGTERM', () => {
  running = false;
});

async function main() {
  await ensureConsumerGroups(redis);
  console.log('[worker] Ingest & auto-approval worker started');

  let lastAutoApprove = 0;
  while (running) {
    try {
      await runIngestOnce(redis, ch, {});
      if (Date.now() - lastAutoApprove >= 60_000) {
        lastAutoApprove = Date.now();
        await runAutoApprovalOnce(pg, redis);
        await runAutomationsTick(pg, ch, redis);
        await runMonthlyBillingTick(pg, redis);
      }
    } catch (err) {
      console.error('[worker] Ingest loop error:', err);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  await pg.end();
  await ch.close();
  redis.disconnect();
}

if (process.env.NODE_ENV !== 'test') {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
