import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import fs from 'fs';

import templateRoutes from './routes/templates.js';
import assetRoutes from './routes/assets.js';
import renderRoutes from './routes/render.js';
import renderJobRoutes from './routes/render-job.js';
import db from './db/connection.js';
import { UPLOADS_DIR, RENDERS_DIR } from './utils/paths.js';

export function createApiApp() {
  const app = express();

  // Ensure directories exist without ever overwriting or removing existing files
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  if (!fs.existsSync(RENDERS_DIR)) {
    fs.mkdirSync(RENDERS_DIR, { recursive: true });
  }

  /* ── Middleware ── */
  app.use(cors());
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: false }));
  app.use(express.json({ limit: '50mb' }));

  /* ── Static files (uploaded assets & renders) ── */
  // Served at both /uploads and /api/uploads (and /renders + /api/renders)
  // so existing DB paths (/uploads/...) work directly and behind Nginx setups
  // that proxy either /uploads or only /api to Express.
  // Filenames are UUIDs or content hashes, so aggressive immutable caching is safe.
  const staticAssetOptions = {
    fallthrough: true,
    etag: true,
    lastModified: true,
    maxAge: '30d',
    immutable: true,
    setHeaders: (res: express.Response) => {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
    },
  };

  const staticUploads = express.static(UPLOADS_DIR, staticAssetOptions);
  app.use('/uploads', staticUploads);
  app.use('/api/uploads', staticUploads);

  const staticRenders = express.static(RENDERS_DIR, staticAssetOptions);
  app.use('/renders', staticRenders);
  app.use('/api/renders', staticRenders);

  /* ── API Routes ── */
  app.use('/api/templates', templateRoutes);
  app.use('/api/template', templateRoutes); // Switchboard-compatible alias
  app.use('/api/assets', assetRoutes);
  app.use('/api/render', renderRoutes);
  app.use('/api/render-job', renderJobRoutes);

  /* ── Health check ── */
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  /* ── API key endpoint ── */
  app.get('/api/key', (_req, res) => {
    const row = db.prepare('SELECT key FROM api_keys LIMIT 1').get() as any;
    res.json({ success: true, apiKey: row?.key || null });
  });

  /* ── API 404 handler (prevent SPA fallback for unknown API routes) ── */
  app.use('/api', (_req, res) => {
    res.status(404).json({ success: false, error: 'API endpoint not found' });
  });

  return app;
}

export default createApiApp;
