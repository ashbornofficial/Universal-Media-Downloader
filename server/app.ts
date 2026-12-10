import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import axios from 'axios';
import type { AppConfig } from './config';
import { log } from './logger';
import { createCors, createSecurityHeaders } from './security/headers';
import { installSafeGlobalDispatcher, safeHttpAgent, safeHttpsAgent } from './security/safeHttp';
import { generalApiLimiter } from './security/rateLimiter';
import { startStreamCacheSweeper } from './delivery/streamProxy';
import { initYtDlpStorage, startYtDlpCacheSweeper } from './services/ytdlp';
import { startTurboStreamSweeper } from './services/ytTurboStream';
import { registerDownloadRoutes } from './routes/download';
import { registerMediaRoutes } from './routes/media';
import { registerPushRoutes } from './routes/push';
import { registerSeoRoutes } from './routes/seo';
import { registerSpotifyRoutes } from './routes/spotify';
import { registerStaticRoutes } from './routes/static';
import { registerSystemRoutes } from './routes/system';

export interface AppHandle {
  app: express.Express;
  /** Stop background timers (call on shutdown / in tests). */
  dispose: () => void;
}

/** Build the fully-configured Express application (no listening – see server.ts). */
export async function createApp(config: AppConfig): Promise<AppHandle> {
  // Every outbound request (axios + global fetch) refuses private/internal IPs at connect time.
  axios.defaults.httpAgent = safeHttpAgent;
  axios.defaults.httpsAgent = safeHttpsAgent;
  await installSafeGlobalDispatcher();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(createSecurityHeaders(config));
  app.use(createCors(config));
  // Only /api/download needs a JSON body of any real size; push routes install their own tiny parser.
  app.use('/api/download', express.json({ limit: '16kb' }));

  // Shared limiter for lightweight API endpoints. Heavier routes add their own stricter limiter.
  app.use('/api/version', generalApiLimiter);

  registerSystemRoutes(app, config);
  registerDownloadRoutes(app);
  registerSpotifyRoutes(app);
  registerMediaRoutes(app, config);
  registerPushRoutes(app, config);
  registerSeoRoutes(app, config);

  await registerStaticRoutes(app, config);

  // Final error handler: never leaks stack traces or internals to clients.
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = Number(err?.status || err?.statusCode) || 500;
    if (status >= 500) log.error('Unhandled request error', {}, err);
    if (!res.headersSent) {
      res.status(status >= 400 && status < 600 ? status : 500).json({
        success: false,
        error: status === 413 ? 'Request body too large' : status < 500 ? 'Bad request' : 'An internal error occurred. Please try again later.',
      });
    }
  });

  initYtDlpStorage();
  const stopSweeper = startStreamCacheSweeper();
  const stopYtDlpSweeper = startYtDlpCacheSweeper();
  const stopTurboSweeper = startTurboStreamSweeper();
  return {
    app,
    dispose: () => {
      stopSweeper();
      stopYtDlpSweeper();
      stopTurboSweeper();
    },
  };
}
