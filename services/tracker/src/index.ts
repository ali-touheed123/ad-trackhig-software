import 'dotenv/config';
import Fastify from 'fastify';

const tracker = Fastify({ logger: true });

tracker.get('/healthz', async () => {
  return { ok: true, service: 'tracker', timestamp: new Date().toISOString() };
});

const port = Number(process.env.TRACKER_PORT ?? 4100);
const host = process.env.TRACKER_HOST ?? '0.0.0.0';

if (process.env.NODE_ENV !== 'test') {
  tracker.listen({ port, host }).catch((err) => {
    tracker.log.error(err);
    process.exit(1);
  });
}

export { tracker };
