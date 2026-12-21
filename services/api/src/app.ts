import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify from 'fastify';
import { clickhouse, pgPool, redis } from './lib/clients.js';
import { env } from './lib/env.js';
import { requireAuth, requireRole } from './middleware/auth.js';
import { applicationRoutes } from './routes/applications.js';
import { authRoutes } from './routes/auth.js';
import { automationRoutes } from './routes/automations.js';
import { domainRoutes } from './routes/domains.js';
import { financeRoutes } from './routes/finance.js';
import { networkRoutes } from './routes/networks.js';
import { notificationRoutes } from './routes/notifications.js';
import { offerRoutes } from './routes/offers.js';
import { partnerFinanceRoutes } from './routes/partnerFinance.js';
import { partnerRoutes } from './routes/partner.js';
import { platformRoutes } from './routes/platform.js';
import { publicRoutes } from './routes/public.js';
import { publisherRoutes } from './routes/publishers.js';
import { reportRoutes } from './routes/reports.js';
import { settingsRoutes } from './routes/settings.js';
import { trafficRoutes } from './routes/traffic.js';
import { webhooksAndKeysRoutes } from './routes/webhooksAndKeys.js';
import { workerTickRoutes } from './routes/workerTick.js';

export function createApp() {
  const app = Fastify({
    logger: env.nodeEnv !== 'test',
    trustProxy: true,
    bodyLimit: 1_048_576,
    requestIdHeader: 'x-request-id',
  });

  app.register(helmet, { contentSecurityPolicy: false });
  app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      try {
        const u = new URL(origin);
        const h = u.hostname.toLowerCase();
        const root = env.platformRootDomain;
        const allowed =
          origin === env.corsOrigin ||
          h === root ||
          h === `www.${root}` ||
          (h.endsWith(`.${root}`) && !h.slice(0, -(root.length + 1)).includes('.')) ||
          (env.nodeEnv !== 'production' && (h === 'localhost' || h === '127.0.0.1'));
        return cb(null, allowed);
      } catch {
        return cb(null, false);
      }
    },
    credentials: true,
  });
  app.register(cookie);
  app.register(rateLimit, {
    max: 120,
    timeWindow: '1 minute',
  });

  app.get('/healthz', async () => {
    return { ok: true, service: 'api', timestamp: new Date().toISOString() };
  });

  app.register(
    async (v1) => {
      await v1.register(authRoutes);
      await v1.register(publicRoutes);
      await v1.register(applicationRoutes);
      await v1.register(networkRoutes);
      await v1.register(domainRoutes);
      await v1.register(offerRoutes);
      await v1.register(publisherRoutes);
      await v1.register(trafficRoutes);
      await v1.register(reportRoutes);
      await v1.register(financeRoutes);
      await v1.register(partnerFinanceRoutes);
      await v1.register(partnerRoutes);
      await v1.register(notificationRoutes);
      await v1.register(automationRoutes);
      await v1.register(settingsRoutes);
      await v1.register(webhooksAndKeysRoutes);
      await v1.register(platformRoutes);
      await v1.register(workerTickRoutes);

      v1.get(
        '/admin/health',
        { preHandler: [requireAuth, requireRole(['owner'])] },
        async (req) => {
          const chConfigured = Boolean(process.env.CLICKHOUSE_URL || env.nodeEnv !== 'production');
          const [pgOk, chOk, redisOk, trackerOk, clickLag, convLag, clickDlq, convDlq, runsRes] =
            await Promise.all([
              pgPool.query('select 1').then(() => true).catch(() => false),
              chConfigured ? clickhouse.ping().then((r) => r.success).catch(() => false) : Promise.resolve(true),
              redis.ping().then((r) => r === 'PONG').catch(() => false),
              process.env.TRACKER_URL
                ? fetch(new URL('/healthz', process.env.TRACKER_URL), { signal: AbortSignal.timeout(2000) })
                    .then((r) => r.ok)
                    .catch(() => false)
                : Promise.resolve(null),
              redis.xlen('events:click').catch(() => 0),
              redis.xlen('events:conversion').catch(() => 0),
              redis.xlen('events:click:dlq').catch(() => 0),
              redis.xlen('events:conversion:dlq').catch(() => 0),
              pgPool
                .query(
                  `select id, status, summary, created_at from public.automation_runs
                   where account_id = $1 order by created_at desc limit 5`,
                  [req.auth!.accountId],
                )
                .then((r) => r.rows)
                .catch(() => []),
            ]);
          return {
            ok: pgOk && chOk && redisOk,
            services: {
              postgres: pgOk,
              clickhouse: chConfigured ? chOk : 'disabled',
              redis: redisOk,
              tracker: trackerOk,
            },
            queues: {
              eventsClick: clickLag,
              eventsConversion: convLag,
              clickDlq,
              conversionDlq: convDlq,
            },
            lastAutomationRuns: runsRes,
            timestamp: new Date().toISOString(),
          };
        },
      );
    },
    { prefix: '/api/v1' },
  );

  return app;
}

export async function buildApp() {
  return createApp();
}

let serverlessApp: ReturnType<typeof createApp> | null = null;

export default async function handler(
  req: import('node:http').IncomingMessage,
  res: import('node:http').ServerResponse,
) {
  if (!serverlessApp) {
    serverlessApp = createApp();
  }
  await serverlessApp.ready();
  serverlessApp.server.emit('request', req, res);
}
