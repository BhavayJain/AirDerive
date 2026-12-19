import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import { config } from './config';
import { createDatabase, setDb } from './db';
import { HttpError, clientIp, route } from './lib/http';
import { consumeRateLimit } from './lib/ratelimit';
import { resolveSession } from './middleware/auth';
import { accountRouter } from './routes/account';
import { authRouter } from './routes/auth';
import { dashboardRouter } from './routes/dashboard';
import { filesRouter } from './routes/files';
import { foldersRouter } from './routes/folders';
import { objectsRouter } from './routes/objects';
import { publicRouter } from './routes/public';
import { sharesRouter } from './routes/shares';
import { storageRouter } from './routes/storage';
import { trashRouter } from './routes/trash';
import { uploadsRouter } from './routes/uploads';
import { migrate } from './schema';
import { startCleanupJob } from './services/cleanup';

async function main(): Promise<void> {
  const db = createDatabase();
  setDb(db);
  if (config.autoMigrate) await migrate(db);

  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    if (config.isProduction || req.secure) {
      res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    }
    next();
  });

  app.use(cookieParser());
  app.use(express.json({ limit: '128kb' }));
  app.use(resolveSession);

  // Broad per-IP API rate limit (signed object delivery and public share
  // endpoints have their own dedicated limits).
  app.use('/api', (req, _res, next) => {
    if (req.path.startsWith('/objects/')) return next();
    try {
      consumeRateLimit({ key: `api:${clientIp(req)}`, limit: 1500, windowMs: 60_000 });
      return next();
    } catch (error) {
      return next(error);
    }
  });

  app.get(
    '/api/health',
    route((_req, res) => {
      res.json({ ok: true, service: 'airdrive', time: new Date().toISOString(), storageDriver: config.storage.driver });
    })
  );

  app.use('/api/auth', authRouter);
  app.use('/api/public', publicRouter);
  app.use('/api/objects', objectsRouter);

  app.use('/api/account', accountRouter);
  app.use('/api/storage', storageRouter);
  app.use('/api/folders', foldersRouter);
  app.use('/api/files', filesRouter);
  app.use('/api/uploads', uploadsRouter);
  app.use('/api/shares', sharesRouter);
  app.use('/api/trash', trashRouter);
  app.use('/api/dashboard', dashboardRouter);

  app.use('/api', (_req, _res, next) => {
    next(new HttpError(404, 'not_found', 'Unknown API endpoint.'));
  });

  // Built single-page client.
  const clientDir = path.resolve(process.cwd(), 'dist', 'client');
  const indexHtml = path.join(clientDir, 'index.html');
  if (fs.existsSync(indexHtml)) {
    app.use(
      express.static(clientDir, {
        index: false,
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        }
      })
    );
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path.startsWith('/api/')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self' data:; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
      );
      res.sendFile(indexHtml);
      return undefined;
    });
  } else {
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api/')) {
        res
          .status(503)
          .type('text/plain')
          .send('AirDrive client bundle is not built yet. Run "npm run build" and restart the server.');
        return;
      }
      next();
    });
  }

  app.use((_req, res) => {
    res.status(404).type('text/plain').send('Not found');
  });

  // Central error handler.
  app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: { code: error.code, message: error.message, details: error.details } });
      return;
    }
    const err = error as { type?: string; status?: number; message?: string; code?: string };
    if (err?.type === 'entity.too.large') {
      res.status(413).json({ error: { code: 'payload_too_large', message: 'The request body was too large.' } });
      return;
    }
    if (err?.type === 'entity.parse.failed') {
      res.status(400).json({ error: { code: 'invalid_json', message: 'The request body could not be parsed.' } });
      return;
    }
    console.error('[error]', req.method, req.path, error);
    res.status(500).json({
      error: { code: 'internal_error', message: 'Something went wrong on our side. Please try again.' }
    });
  });

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`[airdrive] listening on http://0.0.0.0:${config.port}`);
    console.log(`[airdrive] storage=${config.storage.driver} db=${db.dialect}`);
    if (config.security.ephemeralSecret) {
      console.warn('[airdrive] APP_SECRET is not set — using an ephemeral secret. Set APP_SECRET in production.');
    }
  });

  startCleanupJob();
  const { runCleanup } = await import('./services/cleanup');
  const timer = setTimeout(() => {
    runCleanup().catch((error) => console.error('[cleanup] initial run failed', error));
  }, 5_000);
  timer.unref?.();

  const shutdown = async () => {
    server.close();
    await db.close().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((error) => {
  console.error('[airdrive] fatal startup error', error);
  process.exit(1);
});
