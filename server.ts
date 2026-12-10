import { configureLogger, log } from './server/logger';
import { getConfig } from './server/config';
import { ensureYtDlpBinary } from './server/services/ytdlp';

// Load a local .env file in development (Node >= 20.12). Real environment variables always win.
try {
  process.loadEnvFile?.();
} catch {
  /* no .env file – fine */
}

async function main(): Promise<void> {
  const config = getConfig();
  configureLogger({ level: config.logLevel, json: config.isProd });
  if (config.isProd && config.signingKeyEphemeral) {
    log.warn('SECURITY_SIGNING_KEY not set; using an ephemeral per-instance signing key');
  }

  const { createApp } = await import('./server/app');
  const { app, dispose } = await createApp(config);

  const server = app.listen(config.port, config.host, () => {
    log.info('Server listening', { url: `http://localhost:${config.port}`, env: config.nodeEnv, buildId: config.buildId });
    void ensureYtDlpBinary().catch(() => {});
  });
  // Longer than typical load-balancer idle timeouts (avoids 502s on keep-alive reuse).
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info('Shutting down', { signal });
    dispose();
    server.close((err) => {
      if (err) log.error('Error while closing server', {}, err);
      process.exit(err ? 1 : 0);
    });
    // Streams can be long-lived; don't wait forever.
    setTimeout(() => {
      log.warn('Forcing shutdown after timeout');
      process.exit(1);
    }, 15_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', (reason) => {
  log.error('Unhandled promise rejection', {}, reason);
});
process.on('uncaughtException', (err) => {
  log.error('Uncaught exception', {}, err);
  process.exit(1);
});

main().catch((err) => {
  log.error('Failed to start server', {}, err);
  process.exit(1);
});
