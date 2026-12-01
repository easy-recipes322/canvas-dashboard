import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import { fileURLToPath } from 'url';

import templateRoutes from './routes/templates.js';
import assetRoutes from './routes/assets.js';
import renderRoutes from './routes/render.js';
import renderJobRoutes from './routes/render-job.js';

// Import DB to trigger migration on startup
import db from './db/connection.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = Number(process.env.APP_PORT) || 3000;

export function createApiApp() {
  const app = express();

  /* ── Middleware ── */
  app.use(cors());
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: false }));
  app.use(express.json({ limit: '50mb' }));

  /* ── Static files (uploaded assets & renders) ── */
  app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
  app.use('/renders', express.static(path.join(ROOT_DIR, 'renders')));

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

export async function startServer(port: number = PORT) {
  const app = createApiApp();

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      root: ROOT_DIR,
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  /* ── Error handler ── */
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Server error:', err);
    res.status(500).json({ success: false, error: err.message || 'Internal server error' });
  });

  return new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const server = app.listen(port, '0.0.0.0', () => {
      console.log(`\n  Canvas Dashboard`);
      console.log(`  ➜ App & API: http://localhost:${port}`);
      console.log(`  ➜ Health:    http://localhost:${port}/api/health\n`);
      resolve(server);
    });
  });
}

const isEntryPoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryPoint) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

export default createApiApp;

