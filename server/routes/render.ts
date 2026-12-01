import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import fs from 'fs';
import type Database from 'better-sqlite3';
import defaultDb from '../db/connection.js';
import { RENDERS_DIR, resolveServerPort } from '../utils/paths.js';
import { sanitizeUserFolderId, signRenderJobToken } from '../utils/auth.js';
import { BrowserManager, sharedBrowserManager } from '../utils/browserManager.js';
import { defaultRenderQueue, QueueFullError, RenderQueue } from '../utils/renderQueue.js';

export interface RenderedSizeResult {
  size: { width: number; height: number };
  success: boolean;
  url: string;
  warnings: string[];
}

export interface RenderTaskInput {
  jobId: string;
  userId: string;
  sizes: Array<{ width?: number; height?: number }>;
  frontendUrl: string;
  baseRendersDir: string;
}

export type RenderExecutor = (input: RenderTaskInput) => Promise<RenderedSizeResult[]>;

export interface CreateRenderRouterOptions {
  db?: Database.Database;
  rendersDir?: string;
  browserManager?: BrowserManager;
  queue?: RenderQueue;
  renderExecutor?: RenderExecutor;
}

const MAX_SIZES_PER_REQUEST = 20;

function isAsyncRequested(req: Request): boolean {
  if (req.body?.async === true || req.body?.async === 'true') return true;
  if (req.body?.async === false || req.body?.async === 'false') return false;
  if (req.query.async === 'true' || req.query.async === '1') return true;
  if (req.query.async === 'false' || req.query.async === '0') return false;
  const prefer = String(req.headers.prefer || '').toLowerCase();
  if (prefer.includes('respond-async')) return true;
  return process.env.RENDER_DEFAULT_ASYNC === 'true';
}

export function createDefaultRenderExecutor(browserManager: BrowserManager): RenderExecutor {
  return async ({ jobId, userId, sizes, frontendUrl, baseRendersDir }) => {
    const safeUserId = sanitizeUserFolderId(userId);
    const userRenderDir = path.resolve(baseRendersDir, safeUserId);
    if (!userRenderDir.startsWith(baseRendersDir + path.sep)) {
      throw new Error('Invalid render output directory');
    }
    if (!fs.existsSync(userRenderDir)) {
      fs.mkdirSync(userRenderDir, { recursive: true });
    }

    // Mint the short-lived job-scoped token RIGHT when rendering begins
    // so jobs waiting in a busy queue never expire before Puppeteer loads them.
    const renderToken = signRenderJobToken(jobId, userId);
    const sizeResults: RenderedSizeResult[] = [];

    for (let i = 0; i < sizes.length; i++) {
      const width = Math.max(1, Math.min(8000, Number(sizes[i]?.width) || 1920));
      const height = Math.max(1, Math.min(8000, Number(sizes[i]?.height) || 1080));

      const filename = `${jobId}_${width}x${height}.png`;
      const outputPath = path.resolve(userRenderDir, filename);
      if (!outputPath.startsWith(userRenderDir + path.sep)) {
        throw new Error('Invalid render output path');
      }

      const headlessUrl = `${frontendUrl}/#/renderer/${jobId}?sizeIndex=${i}&renderToken=${encodeURIComponent(renderToken)}`;

      await browserManager.withIsolatedPage(async (page) => {
        await page.setViewport({ width, height: height + 100, deviceScaleFactor: 1 });
        await page.goto(headlessUrl, { waitUntil: 'networkidle0', timeout: 30_000 });
        await page.waitForFunction('window.__RENDER_READY === true', { timeout: 20_000 });

        const element = await page.$('#headless-artboard');
        if (!element) {
          throw new Error('Headless artboard failed to render in the DOM');
        }

        await element.screenshot({ path: outputPath, type: 'png' });
      });

      sizeResults.push({
        size: { width, height },
        success: true,
        url: `/renders/${safeUserId}/${filename}`,
        warnings: [],
      });
    }

    return sizeResults;
  };
}

export function createRenderRouter(
  dbOrOptions: Database.Database | CreateRenderRouterOptions = defaultDb,
  rendersDirArg: string = RENDERS_DIR
) {
  const isOptionsObj =
    dbOrOptions !== null &&
    typeof dbOrOptions === 'object' &&
    !('prepare' in dbOrOptions);

  const opts: CreateRenderRouterOptions = isOptionsObj
    ? (dbOrOptions as CreateRenderRouterOptions)
    : { db: dbOrOptions as Database.Database, rendersDir: rendersDirArg };

  const db = opts.db ?? defaultDb;
  const baseRendersDir = path.resolve(opts.rendersDir ?? RENDERS_DIR);
  const browserManager = opts.browserManager ?? sharedBrowserManager;
  const queue = opts.queue ?? defaultRenderQueue;
  const executeRender = opts.renderExecutor ?? createDefaultRenderExecutor(browserManager);

  const router = Router();

  /*
    POST /api/render — Hardened Switchboard-compatible Server-Side Image Generation
    - Shared Chromium instance + bounded concurrency queue (RENDER_CONCURRENCY, default 3)
    - Supports async mode (body `async: true`, `?async=true`, or `Prefer: respond-async`)
      returning `202 Accepted` with `jobId` immediately so Cloudflare never hits 100s timeout
    - Keeps backward-compatible synchronous response when async is not requested
    - Strictly enforces per-user template ownership
  */
  router.post('/', async (req: Request, res: Response) => {
    const enqueuedAt = Date.now();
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

    if (sizes.length > MAX_SIZES_PER_REQUEST) {
      res.status(400).json({
        success: false,
        error: `Maximum ${MAX_SIZES_PER_REQUEST} sizes allowed per render request`,
      });
      return;
    }

    // Look up by id or api_name, then strictly enforce ownership
    const row = db
      .prepare('SELECT id, user_id FROM templates WHERE id = ? OR api_name = ?')
      .get(templateLookup, templateLookup) as { id: string; user_id: string | null } | undefined;

    if (!row) {
      res.status(404).json({ success: false, error: `Template '${templateLookup}' not found` });
      return;
    }
    if (row.user_id !== userId) {
      res.status(403).json({ success: false, error: 'Forbidden: you do not own this template' });
      return;
    }

    // Create render job record in 'pending' state owned by current user
    const jobId = uuidv4();
    db.prepare(`
      INSERT INTO render_jobs (id, user_id, template_id, request_body, status)
      VALUES (?, ?, ?, ?, 'pending')
    `).run(jobId, userId, row.id, JSON.stringify(req.body));

    // Determine Frontend URL dynamically from active listening port or FRONTEND_URL env
    const localPort = req.socket?.localPort || resolveServerPort();
    const frontendUrl = process.env.FRONTEND_URL || `http://127.0.0.1:${localPort}`;

    const runQueuedJob = () =>
      queue.enqueue(async () => {
        db.prepare(`
          UPDATE render_jobs SET status = 'processing'
          WHERE id = ? AND user_id = ?
        `).run(jobId, userId);

        try {
          const sizeResults = await executeRender({
            jobId,
            userId,
            sizes,
            frontendUrl,
            baseRendersDir,
          });
          const duration = Date.now() - enqueuedAt;

          db.prepare(`
            UPDATE render_jobs SET status = 'completed', result_urls = ?, duration_ms = ?
            WHERE id = ? AND user_id = ?
          `).run(JSON.stringify(sizeResults.map((r) => r.url)), duration, jobId, userId);

          return { sizeResults, duration };
        } catch (err: any) {
          const duration = Date.now() - enqueuedAt;
          db.prepare(`
            UPDATE render_jobs SET status = 'failed', error = ?, duration_ms = ?
            WHERE id = ? AND user_id = ?
          `).run(err?.message || 'Render failed', duration, jobId, userId);
          throw err;
        }
      });

    // Async mode: return 202 immediately with jobId and pollUrl while queue processes in background
    if (isAsyncRequested(req)) {
      const stats = queue.getStats();
      if (stats.queued >= stats.maxQueued) {
        db.prepare(`
          UPDATE render_jobs SET status = 'failed', error = ?
          WHERE id = ? AND user_id = ?
        `).run('Render queue is full', jobId, userId);
        res.status(503).json({
          success: false,
          error: 'Render queue is currently full. Please retry shortly.',
          jobId,
          renderJobId: jobId,
        });
        return;
      }

      // Trigger background execution; errors are persisted in render_jobs
      runQueuedJob().catch(() => {});

      res.status(202).json({
        success: true,
        status: 'pending',
        jobId,
        renderJobId: jobId,
        pollUrl: `/api/render-job/${jobId}`,
      });
      return;
    }

    // Synchronous mode (backward-compatible): wait cleanly behind the shared concurrency queue
    try {
      const { sizeResults, duration } = await runQueuedJob();

      res.json({
        success: true,
        status: 'completed',
        duration,
        jobId,
        renderJobId: jobId,
        url: sizeResults[0]?.url ?? null,
        sizes: sizeResults,
        warnings: [],
      });
    } catch (err: any) {
      if (err instanceof QueueFullError) {
        db.prepare(`
          UPDATE render_jobs SET status = 'failed', error = ?
          WHERE id = ? AND user_id = ?
        `).run(err.message, jobId, userId);
        res.status(503).json({
          success: false,
          error: err.message,
          jobId,
          renderJobId: jobId,
        });
        return;
      }

      res.status(500).json({
        success: false,
        error: err?.message || 'Render failed',
        jobId,
        renderJobId: jobId,
      });
    }
  });

  return router;
}

export default createRenderRouter();
