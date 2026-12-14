import { buildTrackerApp } from './app.js';
import { env } from './lib/env.js';

const app = await buildTrackerApp();

if (env.nodeEnv !== 'test') {
  app.listen({ port: env.port, host: env.host }).catch((err) => {
    app.log.error(err);
    process.exit(1);
  });
}

export { app };
