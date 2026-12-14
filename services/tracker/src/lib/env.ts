import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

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

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  host: process.env.TRACKER_HOST ?? '0.0.0.0',
  port: Number(process.env.TRACKER_PORT ?? 4100),
  databaseUrl:
    process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
  redisUrl: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
  clickhouseUrl: process.env.CLICKHOUSE_URL ?? 'http://127.0.0.1:8123',
  clickhouseDatabase: process.env.CLICKHOUSE_DATABASE ?? 'brand_analytics',
  clickhouseUser: process.env.CLICKHOUSE_USER ?? 'default',
  clickhousePassword: process.env.CLICKHOUSE_PASSWORD ?? 'clickhouse_dev',
};
