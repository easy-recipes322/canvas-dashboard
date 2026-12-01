import express from 'express';
import helmet from 'helmet';
import fs from 'fs';
import type Database from 'better-sqlite3';

import { createAuthRouter } from './routes/auth.js';
import { createTemplatesRouter } from './routes/templates.js';
import { createAssetsRouter } from './routes/assets.js';
import { createFoldersRouter } from './routes/folders.js';
import { createRenderRouter, type RenderExecutor } from './routes/render.js';
import { createRenderJobRouter } from './routes/render-job.js';
import { createRequireAuth } from './middleware/auth.js';
import { createPerUserRateLimiter, type RateLimiterOptions } from './middleware/rateLimit.js';
import defaultDb from './db/connection.js';
import { UPLOADS_DIR, RENDERS_DIR } from './utils/paths.js';
import type { BrowserManager } from './utils/browserManager.js';
import type { RenderQueue } from './utils/renderQueue.js';
import type { WebhookSender } from './utils/webhook.js';

export interface CreateApiAppOptions {
  db?: Database.Database;
  uploadsDir?: string;
  rendersDir?: string;
  browserManager?: BrowserManager;
  renderQueue?: RenderQueue;
  renderExecutor?: RenderExecutor;
  renderRateLimit?: RateLimiterOptions;
  webhookSender?: WebhookSender;
}

export function createApiApp(options: CreateApiAppOptions = {}) {
  const db = options.db ?? defaultDb;
  const uploadsDir = options.uploadsDir ?? UPLOADS_DIR;
  const rendersDir = options.rendersDir ?? RENDERS_DIR;

  const app = express();

  // Trust first proxy (Nginx / Cloudflare) so req.secure & X-Forwarded-Proto work accurately
  app.set('trust proxy', 1);

  // Ensure directories exist without ever overwriting or removing existing files
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
  if (!fs.existsSync(rendersDir)) {
    fs.mkdirSync(rendersDir, { recursive: true });
  }

  /* ── Security & Body Parsing Middleware ── */
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: false,
      frameguard: false, // Allows embedding in preview frames while relying on cookie/CSRF protections
    })
  );
  app.use(express.json({ limit: '50mb' }));

  // Scoped CORS for API endpoints (never wildcard '*' on authenticated endpoints)
  const allowedOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      let isSameOrigin = false;
      try {
        const originHost = new URL(origin).host.toLowerCase();
        const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)
          ?.split(',')[0]
          ?.trim()
          .toLowerCase();
        const reqHost = (forwardedHost || req.headers.host || '').toLowerCase();
        isSameOrigin = Boolean(reqHost && originHost === reqHost);
      } catch {
        isSameOrigin = false;
      }

      if (isSameOrigin || allowedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, X-API-Key, X-Requested-With, X-Render-Token, Prefer'
        );
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  /* ── Static files (uploaded assets & renders) ── */
  const staticAssetOptions = {
    fallthrough: true,
    etag: true,
    lastModified: true,
    maxAge: '30d',
    immutable: true,
    setHeaders: (res: express.Response) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
    },
  };

  const staticUploads = express.static(uploadsDir, staticAssetOptions);
  app.use('/uploads', staticUploads);
  app.use('/api/uploads', staticUploads);

  const staticRenders = express.static(rendersDir, staticAssetOptions);
  app.use('/renders', staticRenders);
  app.use('/api/renders', staticRenders);

  /* ── Auth & Protected Workspace Routes ── */
  const requireAuth = createRequireAuth(db);
  const renderRateLimiter = createPerUserRateLimiter(options.renderRateLimit);

  // Apply the render submission rate limit only to POST requests so status polling (GET) is never throttled
  const renderSubmissionRateLimit: express.RequestHandler = (req, res, next) => {
    if (req.method === 'POST') {
      renderRateLimiter(req, res, next);
      return;
    }
    next();
  };

  app.use('/api/auth', createAuthRouter(db));

  /* ── Health check (public) ── */
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  const templatesRouter = createTemplatesRouter(db, uploadsDir);
  app.use('/api/templates', requireAuth, templatesRouter);
  app.use('/api/template', requireAuth, templatesRouter); // Switchboard-compatible alias
  app.use('/api/assets', requireAuth, createAssetsRouter(db, uploadsDir));
  app.use('/api/folders', requireAuth, createFoldersRouter(db));
  app.use(
    '/api/render',
    requireAuth,
    renderSubmissionRateLimit,
    createRenderRouter({
      db,
      rendersDir,
      browserManager: options.browserManager,
      queue: options.renderQueue,
      renderExecutor: options.renderExecutor,
      webhookSender: options.webhookSender,
    })
  );
  app.use('/api/render-job', createRenderJobRouter(db));

  /* ── Protected personal API key endpoint ── */
  app.get('/api/key', requireAuth, (req, res) => {
    res.json({ success: true, apiKey: req.user!.apiKey });
  });

  /* ── API 404 handler (prevent SPA fallback for unknown API routes) ── */
  app.use('/api', (_req, res) => {
    res.status(404).json({ success: false, error: 'API endpoint not found' });
  });

  return app;
}

export default createApiApp;
