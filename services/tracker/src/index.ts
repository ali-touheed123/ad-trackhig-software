import { createTrackerApp } from './app.js';
import { env } from './lib/env.js';

const app = createTrackerApp();

if (env.nodeEnv !== 'test' && !process.env.VERCEL) {
  app.listen({ port: env.port, host: env.host }).catch((err) => {
    app.log.error(err);
    process.exit(1);
  });
}

export { app };
export default app;
