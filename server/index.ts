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
const PORT = process.env.PORT || 3001;

const app = express();

/* ── Middleware ── */
app.use(cors());
app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: false }));
app.use(express.json({ limit: '50mb' }));

/* ── Static files (uploaded assets) ── */
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use('/renders', express.static(path.join(__dirname, '..', 'renders')));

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

/* ── Error handler ── */
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Server error:', err);
  res.status(500).json({ success: false, error: err.message || 'Internal server error' });
});

/* ── Start ── */
app.listen(PORT, () => {
  console.log(`\n  🎨 Canvas Dashboard API`);
  console.log(`  ➜ Server:  http://localhost:${PORT}`);
  console.log(`  ➜ Health:  http://localhost:${PORT}/api/health\n`);
});

export default app;
