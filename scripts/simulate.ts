import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { createClient as createClickHouseClient } from '@clickhouse/client';
import { Redis } from 'ioredis';
import { Pool } from 'pg';
import { buildTrackerApp } from '../services/tracker/src/app.js';
import { createChClient, ensureConsumerGroups, runIngestOnce } from '../services/worker/src/ingest.js';

const envLocalPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envLocalPath)) dotenv.config({ path: envLocalPath });
else dotenv.config();

function argVal(name: string, fallback: number): number {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1]) return Number(process.argv[idx + 1]);
  return fallback;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[idx]! * 100) / 100;
}

async function main() {
  const rps = argVal('rps', 50);
  const durationSec = argVal('duration', 3);

  const pg = new Pool({ connectionString: process.env.DATABASE_URL });
  const redis = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
  const ch = createChClient({
    clickhouseUrl: process.env.CLICKHOUSE_URL ?? 'http://127.0.0.1:8123',
    clickhouseDatabase: process.env.CLICKHOUSE_DATABASE ?? 'brand_analytics',
    clickhouseUser: process.env.CLICKHOUSE_USER ?? 'default',
    clickhousePassword: process.env.CLICKHOUSE_PASSWORD ?? 'clickhouse_dev',
  });

  await ensureConsumerGroups(redis);

  // Find an active offer + publisher from TEN-101
  const offerRes = await pg.query(
    `select o.id, o.public_id, o.account_id from public.offers o
     join public.accounts a on a.id = o.account_id
     where a.display_code = 'TEN-101' and o.status = 'active' and (o.caps->>'daily')::int = 0
     limit 1`,
  );
  const pubRes = await pg.query(
    `select p.id, p.public_id from public.publishers p
     join public.accounts a on a.id = p.account_id
     where a.display_code = 'TEN-101' and p.status = 'active'
     limit 1`,
  );

  const offer = offerRes.rows[0];
  const pub = pubRes.rows[0];
  if (!offer || !pub) {
    throw new Error('Seeded active offer/publisher not found. Run `npm run seed` first.');
  }

  const app = await buildTrackerApp();
  app.log.level = 'silent';
  const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });

  const testRunTag = `sim_${Date.now()}`;
  const uas = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0',
    'Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/605.1',
    'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) Safari/605.1',
  ];

  const latencies: number[] = [];
  let totalSent = 0;
  let postbacksSent = 0;

  console.log(`Simulating ${rps} RPS for ${durationSec}s against ${baseUrl}...`);
  const startAll = performance.now();

  for (let sec = 0; sec < durationSec; sec++) {
    const secStart = performance.now();
    const batchPromises: Array<Promise<void>> = [];

    for (let i = 0; i < rps; i++) {
      const idx = sec * rps + i;
      const ua = uas[idx % uas.length]!;
      const simIp = idx % 25 === 0 ? '198.51.100.5' : `192.0.2.${(idx % 200) + 1}`;
      const url = `${baseUrl}/go-go?o=${offer.public_id}&p=${pub.public_id}&sub1=${testRunTag}&sub2=${idx}`;

      batchPromises.push(
        (async () => {
          const t0 = performance.now();
          const res = await fetch(url, {
            redirect: 'manual',
            headers: {
              'user-agent': ua,
              'x-geo-country': 'US',
              'x-forwarded-for': simIp,
            },
          });
          latencies.push(performance.now() - t0);
          totalSent++;

          if (idx % 20 === 0 && res.status === 302) {
            const loc = res.headers.get('location') ?? '';
            const match = loc.match(/clk_[A-Za-z0-9_-]+/);
            if (match) {
              await fetch(`${baseUrl}/postback?c=${match[0]}&payout=22.00`);
              postbacksSent++;
            }
          }
        })(),
      );
    }

    await Promise.all(batchPromises);
    const elapsed = performance.now() - secStart;
    if (elapsed < 1000) {
      await new Promise((r) => setTimeout(r, 1000 - elapsed));
    }
  }

  const totalTimeSec = (performance.now() - startAll) / 1000;

  // Drain stream into ClickHouse
  let drained = 0;
  for (let i = 0; i < 30; i++) {
    const res = await runIngestOnce(redis, ch, { consumerName: 'sim-worker', batchSize: 10000 });
    drained += res.clicks;
    const len = await redis.xpending('events:click', 'cg:click_ingest');
    const pendingCount = Array.isArray(len) ? Number(len[0]) : 0;
    if (res.clicks === 0 && pendingCount === 0 && drained >= totalSent) break;
  }

  // Verify exact row count in ClickHouse for this simulation tag
  const chCountRes = await ch.query({
    query: `SELECT count() AS cnt FROM brand_analytics.click_events WHERE account_id = {accountId:String} AND sub1 = {tag:String}`,
    query_params: { accountId: offer.account_id, tag: testRunTag },
    format: 'JSONEachRow',
  });
  const chRows = await chCountRes.json<Array<{ cnt: string }>>();
  const rowsInCh = Number(chRows[0]?.cnt ?? 0);

  latencies.sort((a, b) => a - b);
  console.log('\n--- Simulation Report ---');
  console.log(`Clicks sent:       ${totalSent}`);
  console.log(`Postbacks sent:    ${postbacksSent}`);
  console.log(`ClickHouse rows:   ${rowsInCh}`);
  console.log(`Effective RPS:     ${Math.round(totalSent / totalTimeSec)}`);
  console.log(`Latency p50:       ${percentile(latencies, 50)} ms`);
  console.log(`Latency p95:       ${percentile(latencies, 95)} ms`);
  console.log(`Latency p99:       ${percentile(latencies, 99)} ms`);

  await app.close();
  await ch.close();
  await pg.end();
  redis.disconnect();

  if (rowsInCh !== totalSent) {
    console.error(`Mismatch: sent ${totalSent} clicks, found ${rowsInCh} in ClickHouse`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
