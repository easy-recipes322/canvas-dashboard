import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import puppeteer from 'puppeteer';
import fs from 'fs';
import type Database from 'better-sqlite3';
import defaultDb from '../db/connection.js';
import { RENDERS_DIR, resolveServerPort } from '../utils/paths.js';
import { sanitizeUserFolderId, signRenderJobToken } from '../utils/auth.js';

export function createRenderRouter(
  db: Database.Database = defaultDb,
  rendersDir: string = RENDERS_DIR
) {
  const router = Router();
  const baseRendersDir = path.resolve(rendersDir);

  /*
    POST /api/render — Switchboard-compatible Server-Side Image Generation
    Authenticated via user's personal API key (X-API-Key / Authorization: Bearer ck_...)
    or logged-in session. Strictly verifies the user owns the requested template.
  */
  router.post('/', async (req: Request, res: Response) => {
    const startTime = Date.now();
    const userId = req.user!.id;
    const templateLookup =
      typeof req.body?.templateId === 'string' && req.body.templateId.trim()
        ? req.body.templateId.trim()
        : typeof req.body?.template === 'string' && req.body.template.trim()
          ? req.body.template.trim()
          : '';
    const { sizes } = req.body;

    if (!templateLookup) {
      res.status(400).json({ success: false, error: 'template or templateId is required' });
      return;
    }

    if (!sizes || !Array.isArray(sizes) || sizes.length === 0) {
      res.status(400).json({ success: false, error: 'sizes array is required' });
      return;
    }

    // Look up by id or api_name, then strictly enforce ownership
    const row = db
      .prepare('SELECT * FROM templates WHERE id = ? OR api_name = ?')
      .get(templateLookup, templateLookup) as any;

    if (!row) {
      res.status(404).json({ success: false, error: `Template '${templateLookup}' not found` });
      return;
    }
    if (row.user_id !== userId) {
      res.status(403).json({ success: false, error: 'Forbidden: you do not own this template' });
      return;
    }

    // 1. Create render job record owned by current user
    const jobId = uuidv4();
    db.prepare(`
      INSERT INTO render_jobs (id, user_id, template_id, request_body, status)
      VALUES (?, ?, ?, ?, 'processing')
    `).run(jobId, userId, row.id, JSON.stringify(req.body));

    // Short-lived single-job token so Puppeteer can fetch ONLY this job
    const renderToken = signRenderJobToken(jobId, userId);

    // Determine Frontend URL dynamically from active listening port or FRONTEND_URL env
    const localPort = req.socket?.localPort || resolveServerPort();
    const FRONTEND_URL = process.env.FRONTEND_URL || `http://127.0.0.1:${localPort}`;

    let browser;
    try {
      // 2. Launch Puppeteer Headless Browser
      browser = await puppeteer.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
      });

      const safeUserId = sanitizeUserFolderId(userId);
      const userRenderDir = path.resolve(baseRendersDir, safeUserId);
      if (!userRenderDir.startsWith(baseRendersDir + path.sep)) {
        throw new Error('Invalid render output directory');
      }
      if (!fs.existsSync(userRenderDir)) {
        fs.mkdirSync(userRenderDir, { recursive: true });
      }

      const sizeResults = [];

      // 3. Process each size linearly
      for (let i = 0; i < sizes.length; i++) {
        const width = Math.max(1, Math.min(8000, Number(sizes[i]?.width) || 1920));
        const height = Math.max(1, Math.min(8000, Number(sizes[i]?.height) || 1080));
        const page = await browser.newPage();

        await page.setViewport({ width, height: height + 100, deviceScaleFactor: 1 });

        const headlessUrl = `${FRONTEND_URL}/#/renderer/${jobId}?sizeIndex=${i}&renderToken=${encodeURIComponent(renderToken)}`;
        await page.goto(headlessUrl, { waitUntil: 'networkidle0' });

        await page.waitForFunction('window.__RENDER_READY === true', { timeout: 15000 });

        const element = await page.$('#headless-artboard');
        if (!element) throw new Error('Headless artboard failed to render in the DOM');

        const filename = `${jobId}_${width}x${height}.png`;
        const outputPath = path.resolve(userRenderDir, filename);
        if (!outputPath.startsWith(userRenderDir + path.sep)) {
          throw new Error('Invalid render output path');
        }

        await element.screenshot({ path: outputPath, type: 'png' });
        await page.close();

        sizeResults.push({
          size: { width, height },
          success: true,
          url: `/renders/${safeUserId}/${filename}`,
          warnings: [],
        });
      }

      await browser.close();

      const duration = Date.now() - startTime;

      // 4. Update Database
      db.prepare(`
        UPDATE render_jobs SET status = 'completed', result_urls = ?, duration_ms = ?
        WHERE id = ? AND user_id = ?
      `).run(JSON.stringify(sizeResults.map((r) => r.url)), duration, jobId, userId);

      // 5. Return Switchboard-compatible success response
      res.json({
        success: true,
        duration,
        renderJobId: jobId,
        sizes: sizeResults,
        warnings: [],
      });
    } catch (err: any) {
      if (browser) await browser.close().catch(() => {});

      db.prepare(`
        UPDATE render_jobs SET status = 'failed', error = ?, duration_ms = ?
        WHERE id = ? AND user_id = ?
      `).run(err.message, Date.now() - startTime, jobId, userId);

      res.status(500).json({ success: false, error: err.message, renderJobId: jobId });
    }
  });

  return router;
}

export default createRenderRouter();
