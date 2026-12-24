import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

const rootDir = path.resolve(process.cwd(), '../..');
const candidates = [
  path.resolve(process.cwd(), '.env.local'),
  path.resolve(rootDir, '.env.local'),
  path.resolve(process.cwd(), '.env'),
  path.resolve(rootDir, '.env'),
];

for (const p of candidates) {
  if (fs.existsSync(p)) {
    dotenv.config({ path: p });
    break;
  }
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  apiHost: process.env.API_HOST ?? '0.0.0.0',
  apiPort: Number(process.env.API_PORT ?? 4000),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  platformRootDomain: (process.env.PLATFORM_ROOT_DOMAIN ?? 'hadicpanetwork.com').trim().toLowerCase(),
  proxyHostSecret: process.env.PROXY_HOST_SECRET ?? '',
  resendApiKey: process.env.RESEND_API_KEY ?? '',
  resendFromEmail:
    process.env.RESEND_FROM_EMAIL ?? 'Brand Analytics <noreply@mail.hadicpanetwork.com>',
  supabaseUrl: process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321',
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY ?? '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
  supabaseJwtSecret:
    process.env.SUPABASE_JWT_SECRET ?? 'super-secret-jwt-token-with-at-least-32-characters-long',
  databaseUrl:
    process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
  trackerPublicIp: process.env.TRACKER_PUBLIC_IP ?? '76.76.21.21',
  trackerCname: process.env.TRACKER_CNAME ?? 'cname.vercel-dns.com',
  redisUrl: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
  clickhouseUrl: process.env.CLICKHOUSE_URL ?? 'http://127.0.0.1:8123',
  clickhouseDatabase: process.env.CLICKHOUSE_DATABASE ?? 'brand_analytics',
  clickhouseUser: process.env.CLICKHOUSE_USER ?? 'default',
  clickhousePassword: process.env.CLICKHOUSE_PASSWORD ?? 'clickhouse_dev',
};

if (env.nodeEnv === 'production') {
  if (
    !process.env.SUPABASE_JWT_SECRET ||
    env.supabaseJwtSecret === 'super-secret-jwt-token-with-at-least-32-characters-long'
  ) {
    throw new Error('FATAL: SUPABASE_JWT_SECRET must be set to a secure value in production');
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('FATAL: SUPABASE_SERVICE_ROLE_KEY must be set in production');
  }
}
