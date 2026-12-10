import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Client as PgClient } from 'pg';
import { Redis } from 'ioredis';
import { createClient as createClickHouseClient } from '@clickhouse/client';
import { runClickHouseMigrations } from '../db/clickhouse/migrate.js';

// Load .env.local if present, else fallback to .env.example defaults
const envLocalPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath });
} else {
  dotenv.config();
}

interface CheckResult {
  service: string;
  target: string;
  ok: boolean;
  latencyMs: number;
  detail: string;
}

async function checkPostgres(): Promise<CheckResult> {
  const url =
    process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
  const start = performance.now();
  const client = new PgClient({ connectionString: url, connectionTimeoutMillis: 3000 });
  try {
    await client.connect();
    const res = await client.query('SELECT current_database() as db');
    const db = res.rows[0]?.db ?? 'postgres';
    return {
      service: 'Supabase Postgres',
      target: url.replace(/:[^:@]+@/, ':***@'),
      ok: true,
      latencyMs: Math.round(performance.now() - start),
      detail: `Connected (${db})`,
    };
  } catch (err) {
    return {
      service: 'Supabase Postgres',
      target: url.replace(/:[^:@]+@/, ':***@'),
      ok: false,
      latencyMs: Math.round(performance.now() - start),
      detail: err instanceof Error ? err.message : String(err),
    };
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function checkClickHouse(): Promise<CheckResult> {
  const url = process.env.CLICKHOUSE_URL ?? 'http://127.0.0.1:8123';
  const database = process.env.CLICKHOUSE_DATABASE ?? 'brand_analytics';
  const username = process.env.CLICKHOUSE_USER ?? 'default';
  const password = process.env.CLICKHOUSE_PASSWORD ?? 'clickhouse_dev';
  const start = performance.now();
  const client = createClickHouseClient({
    url,
    username,
    password,
    request_timeout: 3000,
  });
  try {
    await client.ping();
    const mig = await runClickHouseMigrations({ url, database, username, password });
    return {
      service: 'ClickHouse',
      target: `${url}/${database}`,
      ok: true,
      latencyMs: Math.round(performance.now() - start),
      detail: `OK (migrations applied: ${mig.applied.length}, total: ${mig.applied.length + mig.skipped.length})`,
    };
  } catch (err) {
    return {
      service: 'ClickHouse',
      target: `${url}/${database}`,
      ok: false,
      latencyMs: Math.round(performance.now() - start),
      detail: err instanceof Error ? err.message : String(err),
    };
  } finally {
    await client.close().catch(() => undefined);
  }
}

async function checkRedis(): Promise<CheckResult> {
  const url = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379';
  const start = performance.now();
  const redis = new Redis(url, {
    connectTimeout: 3000,
    maxRetriesPerRequest: 1,
    lazyConnect: true,
  });
  redis.on('error', () => {});
  try {
    await redis.connect();
    const pong = await redis.ping();
    return {
      service: 'Redis',
      target: url,
      ok: pong === 'PONG',
      latencyMs: Math.round(performance.now() - start),
      detail: `PING -> ${pong}`,
    };
  } catch (err) {
    return {
      service: 'Redis',
      target: url,
      ok: false,
      latencyMs: Math.round(performance.now() - start),
      detail: err instanceof Error ? err.message : String(err),
    };
  } finally {
    redis.disconnect();
  }
}

async function main() {
  const results = await Promise.all([checkPostgres(), checkClickHouse(), checkRedis()]);

  const GREEN = '\x1b[32m';
  const RED = '\x1b[31m';
  const RESET = '\x1b[0m';

  console.log('\nBrand Analytics — Infrastructure Doctor\n');
  console.log(
    'Status   | Service           | Latency | Target                          | Detail',
  );
  console.log(
    '---------+-------------------+---------+---------------------------------+-------------------------------',
  );
  for (const r of results) {
    const status = r.ok ? `${GREEN}GREEN${RESET}   ` : `${RED}RED${RESET}     `;
    console.log(
      `${status} | ${r.service.padEnd(17)} | ${String(r.latencyMs + 'ms').padStart(7)} | ${r.target.slice(0, 31).padEnd(31)} | ${r.detail}`,
    );
  }
  console.log('');

  if (results.some((r) => !r.ok)) {
    process.exitCode = 1;
  }
}

main();
