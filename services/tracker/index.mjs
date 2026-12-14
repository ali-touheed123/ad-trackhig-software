let appPromise;

async function getApp() {
  if (!appPromise) {
    appPromise = import('./dist/index.mjs').then(async (m) => {
      const app = m.default;
      await app.ready();
      return app;
    });
  }
  return appPromise;
}

export default async function handler(req, res) {
  try {
    const app = await getApp();
    app.server.emit('request', req, res);
  } catch (err) {
    console.error('[tracker:startup]', err);
    res.statusCode = 500;
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        error: {
          code: 'STARTUP_ERROR',
          message: err instanceof Error ? err.message : 'Tracker failed to initialize',
        },
      }),
    );
  }
}
