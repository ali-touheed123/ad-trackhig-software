import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { createClient as createClickHouseClient } from '@clickhouse/client';
import { Pool } from 'pg';

const envLocalPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envLocalPath)) dotenv.config({ path: envLocalPath });
else dotenv.config();

function argVal(name: string, fallback: number): number {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1]) return Number(process.argv[idx + 1]);
  return fallback;
}

async function main() {
  const totalRows = argVal('rows', 50_000);
  const pg = new Pool({ connectionString: process.env.DATABASE_URL });
  const ch = createClickHouseClient({
    url: process.env.CLICKHOUSE_URL ?? 'http://127.0.0.1:8123',
    username: process.env.CLICKHOUSE_USER ?? 'default',
    password: process.env.CLICKHOUSE_PASSWORD ?? 'clickhouse_dev',
    database: process.env.CLICKHOUSE_DATABASE ?? 'brand_analytics',
  });

  const acctRes = await pg.query(`select id from public.accounts where display_code = 'TEN-101' limit 1`);
  const accountId = acctRes.rows[0]?.id;
  if (!accountId) throw new Error('Run npm run seed first');

  const offerRes = await pg.query(`select id from public.offers where account_id = $1 limit 10`, [accountId]);
  const pubRes = await pg.query(`select id from public.publishers where account_id = $1 limit 3`, [accountId]);
  const offerIds = offerRes.rows.map((r) => r.id);
  const pubIds = pubRes.rows.map((r) => r.id);

  const batchSize = 10_000;
  console.log(`Seeding ${totalRows.toLocaleString()} synthetic events into ClickHouse...`);
  const tStart = performance.now();

  for (let offset = 0; offset < totalRows; offset += batchSize) {
    const count = Math.min(batchSize, totalRows - offset);
    const clicks = [];
    for (let i = 0; i < count; i++) {
      const idx = offset + i;
      const dayOffset = idx % 14;
      const dt = new Date(Date.now() - dayOffset * 86400_000);
      clicks.push({
        account_id: accountId,
        click_id: `clk_seed_${idx}`,
        offer_id: offerIds[idx % offerIds.length]!,
        publisher_id: pubIds[idx % pubIds.length]!,
        network_id: '',
        domain_id: '',
        at: dt.toISOString().replace('T', ' ').replace('Z', ''),
        ip: `192.0.2.${(idx % 200) + 1}`,
        country: idx % 5 === 0 ? 'CA' : 'US',
        state: 'TX',
        device: (['pc', 'android', 'ios', 'tablet'] as const)[idx % 4],
        os: 'Windows',
        browser: 'Chrome',
        status: idx % 20 === 0 ? 'converted' : 'valid',
      });
    }
    await ch.insert({ table: 'click_events', values: clicks, format: 'JSONEachRow' });
  }

  console.log(`Inserted ${totalRows.toLocaleString()} rows in ${Math.round(performance.now() - tStart)}ms.`);

  // Benchmark Overview & 5 report shapes on stats_hourly
  const queries = [
    { name: 'Overview KPIs', sql: `SELECT sum(clicks) AS c, uniqMerge(unique_clicks) AS u FROM brand_analytics.stats_hourly WHERE account_id = {accountId:String}` },
    { name: 'Report: Date', sql: `SELECT toStartOfDay(bucket) AS d, sum(clicks) AS c FROM brand_analytics.stats_hourly WHERE account_id = {accountId:String} GROUP BY d ORDER BY d` },
    { name: 'Report: Offer x Publisher', sql: `SELECT offer_id, publisher_id, sum(clicks) AS c FROM brand_analytics.stats_hourly WHERE account_id = {accountId:String} GROUP BY offer_id, publisher_id ORDER BY c DESC LIMIT 50` },
    { name: 'Report: Network', sql: `SELECT network_id, sum(clicks) AS c FROM brand_analytics.stats_hourly WHERE account_id = {accountId:String} GROUP BY network_id` },
    { name: 'Report: Device', sql: `SELECT device, sum(clicks) AS c FROM brand_analytics.stats_hourly WHERE account_id = {accountId:String} GROUP BY device` },
    { name: 'Report: Country x OS', sql: `SELECT country, os, sum(clicks) AS c FROM brand_analytics.stats_hourly WHERE account_id = {accountId:String} GROUP BY country, os` },
  ];

  console.log('\n--- Query Benchmark (stats_hourly) ---');
  for (const q of queries) {
    const t0 = performance.now();
    await ch.query({ query: q.sql, query_params: { accountId }, format: 'JSONEachRow' });
    console.log(`${q.name.padEnd(28)} ${Math.round((performance.now() - t0) * 100) / 100} ms`);
  }

  await ch.close();
  await pg.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
