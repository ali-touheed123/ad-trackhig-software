import { Redis } from '@upstash/redis';

export function createUpstashRedis(): Redis | null {
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
    return null;
  }
  return Redis.fromEnv();
}

export const upstashRedis = createUpstashRedis();
