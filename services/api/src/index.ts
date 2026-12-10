import 'dotenv/config';
import Fastify from 'fastify';

const app = Fastify({ logger: true });

app.get('/healthz', async () => {
  return { ok: true, service: 'api', timestamp: new Date().toISOString() };
});

const port = Number(process.env.API_PORT ?? 4000);
const host = process.env.API_HOST ?? '0.0.0.0';

if (process.env.NODE_ENV !== 'test') {
  app.listen({ port, host }).catch((err) => {
    app.log.error(err);
    process.exit(1);
  });
}

export { app };
