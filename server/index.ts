import express from 'express';
import path from 'path';
import fs from 'fs';
import { createApiApp } from './app.js';
import db from './db/connection.js';
import { DB_PATH, RENDERS_DIR, ROOT_DIR, UPLOADS_DIR, resolveServerPort } from './utils/paths.js';
import { migrateEmbeddedBase64Media } from './utils/migrateBase64Templates.js';
import { startRenderCleanupScheduler } from './utils/renderCleanup.js';
import { sharedBrowserManager } from './utils/browserManager.js';
import { defaultRenderQueue } from './utils/renderQueue.js';

export { createApiApp };

export async function startServer(port: number = resolveServerPort()) {
  // Safe one-time optimization: extract any embedded base64 images/thumbnails
  // from existing SQLite template rows into server/uploads and VACUUM once verified.
  const migration = migrateEmbeddedBase64Media(db, UPLOADS_DIR, DB_PATH);
  if (migration.updatedTemplates > 0 || migration.errors.length > 0) {
    const beforeMb = migration.bytesBefore ? (migration.bytesBefore / (1024 * 1024)).toFixed(2) : '?';
    const afterMb = migration.bytesAfter ? (migration.bytesAfter / (1024 * 1024)).toFixed(2) : '?';
    console.log(
      `  ✓ Media optimization: updated ${migration.updatedTemplates} template(s), ` +
      `extracted ${migration.extractedFiles} file(s), vacuumed=${migration.vacuumed} ` +
      `(DB: ${beforeMb} MB → ${afterMb} MB)`
    );
    if (migration.errors.length > 0) {
      console.warn('  ⚠ Media optimization warnings:', migration.errors);
    }
  }

  // Start hourly cleanup of rendered images older than 24 hours so VPS disk never fills up
  const cleanupScheduler = startRenderCleanupScheduler(RENDERS_DIR);

  const app = createApiApp();

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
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

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(port, '0.0.0.0', () => {
      const queueStats = defaultRenderQueue.getStats();
      console.log(`\n  Canvas Dashboard`);
      console.log(`  ➜ App & API:   http://localhost:${port}`);
      console.log(`  ➜ Uploads:     ${UPLOADS_DIR}`);
      console.log(`  ➜ Renders:     ${RENDERS_DIR} (auto-cleanup >24h hourly)`);
      console.log(`  ➜ Concurrency: ${queueStats.concurrency} parallel render(s)`);
      console.log(`  ➜ Health:      http://localhost:${port}/api/health\n`);
      resolve(s);
    });
  });

  // Graceful shutdown: close shared Chromium instance, cleanup timer, and HTTP server
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n  Received ${signal}, shutting down cleanly...`);
    cleanupScheduler.stop();
    await sharedBrowserManager.close().catch(() => {});
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  return server;
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

export default createApiApp;
