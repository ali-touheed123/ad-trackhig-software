import { buildApp } from './app.js';
import { env } from './lib/env.js';

const app = await buildApp();

if (env.nodeEnv !== 'test' && !process.env.VERCEL) {
  app.listen({ port: env.apiPort, host: env.apiHost }).catch((err) => {
    app.log.error(err);
    process.exit(1);
  });
}

export { app };
export default app;
