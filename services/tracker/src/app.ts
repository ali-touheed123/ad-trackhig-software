import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify from 'fastify';
import { redis } from './lib/clients.js';
import { env } from './lib/env.js';
import { clickRoutes } from './routes/click.js';
import { postbackRoutes } from './routes/postback.js';

export function createTrackerApp() {
  const app = Fastify({
    logger: env.nodeEnv !== 'test',
    trustProxy: true,
    bodyLimit: 65_536,
    requestIdHeader: 'x-request-id',
  });
  app.register(helmet, { contentSecurityPolicy: false });
  app.register(cors, { origin: true });
  app.register(rateLimit, {
    max: 600,
    timeWindow: '1 minute',
  });

  app.get('/healthz', async () => {
    const t0 = performance.now();
    await redis.ping();
    const redisLatencyMs = Math.round(performance.now() - t0);
    const streamLag = await redis.xlen('events:click').catch(() => 0);
    const lastInsertStr = await redis.get('metrics:ch_last_insert_ms').catch(() => null);
    const clickhouseInsertLagMs = lastInsertStr ? Number(lastInsertStr) : 0;

    return {
      ok: true,
      service: 'tracker',
      redisLatencyMs,
      streamLag,
      clickhouseInsertLagMs,
      version: '0.1.0',
    };
  });

  app.register(clickRoutes);
  app.register(postbackRoutes);
  return app;
}

export async function buildTrackerApp() {
  return createTrackerApp();
}

let serverlessApp: ReturnType<typeof createTrackerApp> | null = null;

export default async function handler(
  req: import('node:http').IncomingMessage,
  res: import('node:http').ServerResponse,
) {
  if (!serverlessApp) {
    serverlessApp = createTrackerApp();
  }
  await serverlessApp.ready();
  serverlessApp.server.emit('request', req, res);
}
