import { createClient as createClickHouseClient } from '@clickhouse/client';
import { Redis } from 'ioredis';
import { Pool } from 'pg';
import { env } from './env.js';

export const redis = new Redis(env.redisUrl, {
  maxRetriesPerRequest: 2,
  enableReadyCheck: true,
});

export const pgPool = new Pool({
  connectionString: env.databaseUrl,
  max: 10,
});

export const clickhouse = createClickHouseClient({
  url: env.clickhouseUrl,
  username: env.clickhouseUser,
  password: env.clickhousePassword,
  database: env.clickhouseDatabase,
  request_timeout: 1500,
});
