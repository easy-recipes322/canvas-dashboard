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
import {
  sendBatchWebhook,
  validateWebhookUrl,
  type BatchWebhookPayload,
  type WebhookSender,
} from '../utils/webhook.js';

export type RenderOutputFormat = 'png' | 'jpeg' | 'webp';

const ALLOWED_FORMATS = new Set<RenderOutputFormat>(['png', 'jpeg', 'webp']);
const MAX_SIZES_PER_REQUEST = 20;
export const MAX_BATCH_ITEMS = 50;

export interface RenderedSizeResult {
  size: { width: number; height: number };
  success: boolean;
  url: string;
  warnings: string[];
}

export interface RenderTaskInput {
  jobId: string;
  userId: string;
  sizes: Array<{ width?: number; height?: number; elements?: Record<string, any> }>;
  format?: RenderOutputFormat;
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
  webhookSender?: WebhookSender;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function parseRenderFormat(raw: unknown): RenderOutputFormat | null {
  if (raw === undefined || raw === null || raw === '') return 'png';
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase() as RenderOutputFormat;
  return ALLOWED_FORMATS.has(normalized) ? normalized : null;
}

/**
 * Converts a batch item's variables into Switchboard-compatible element overrides.
 * Supports both shorthand key-values (`{ title: "Hello", photo: "https://..." }`)
 * and structured objects (`{ title: { text: "Hello", textColor: "#fff" } }` or `{ elements: {...} }`).
 */
export function normalizeBatchItemToElements(
  item: Record<string, any>,
  templateElements: Array<{ apiName?: string; type?: string }>
): Record<string, Record<string, any>> {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    return {};
  }

  const rawMap =
    item.elements && typeof item.elements === 'object' && !Array.isArray(item.elements)
      ? (item.elements as Record<string, any>)
      : item;

  const typeByApiName = new Map<string, string>();
  for (const el of templateElements) {
    if (el?.apiName && el?.type) {
      typeByApiName.set(el.apiName, el.type);
    }
  }

  const overrides: Record<string, Record<string, any>> = {};
  for (const [key, value] of Object.entries(rawMap)) {
    if (rawMap === item && (key === 'width' || key === 'height' || key === 'sizes')) {
      continue;
    }
    if (value === undefined || value === null) continue;

    if (typeof value === 'object' && !Array.isArray(value)) {
      overrides[key] = value as Record<string, any>;
      continue;
    }

    const elType = typeByApiName.get(key);
    const stringVal = String(value);
    if (elType === 'image') {
      overrides[key] = { url: stringVal };
    } else if (elType === 'rectangle') {
      overrides[key] = { fillColor: stringVal, rectFillColor: stringVal };
    } else {
      overrides[key] = { text: stringVal };
    }
  }

  return overrides;
}

export interface BatchSizeSpec {
  width?: number;
  height?: number;
  elements?: Record<string, any>;
}

function validateOptionalSizes(
  rawSizes: unknown,
  label: string
): { valid: true; sizes: BatchSizeSpec[] | null } | { valid: false; error: string } {
  if (rawSizes === undefined || rawSizes === null) {
    return { valid: true, sizes: null };
  }
  if (!Array.isArray(rawSizes) || rawSizes.length === 0) {
    return { valid: false, error: `${label} must be a non-empty array when provided` };
  }
  if (rawSizes.length > MAX_SIZES_PER_REQUEST) {
    return {
      valid: false,
      error: `Maximum ${MAX_SIZES_PER_REQUEST} entries allowed in ${label}`,
    };
  }
  if (rawSizes.some((s) => !s || typeof s !== 'object' || Array.isArray(s))) {
    return { valid: false, error: `Each entry in ${label} must be an object` };
  }
  return { valid: true, sizes: rawSizes as BatchSizeSpec[] };
}

export function resolveBatchItemSizes(
  item: Record<string, any>,
  batchSizes: BatchSizeSpec[] | null,
  templateElements: Array<{ apiName?: string; type?: string }>,
  defaultWidth: number,
  defaultHeight: number
): Array<{ width: number; height: number; elements: Record<string, Record<string, any>> }> {
  const itemElements = normalizeBatchItemToElements(item, templateElements);
  const effectiveSizes =
    Array.isArray(item.sizes) && item.sizes.length > 0
      ? (item.sizes as BatchSizeSpec[])
      : batchSizes;

  if (effectiveSizes && effectiveSizes.length > 0) {
    return effectiveSizes.map((sizeSpec) => {
      const width = Math.max(
        1,
        Math.min(8000, Number(sizeSpec.width) || Number(item.width) || defaultWidth)
      );
      const height = Math.max(
        1,
        Math.min(8000, Number(sizeSpec.height) || Number(item.height) || defaultHeight)
      );
      const sizeElements =
        sizeSpec.elements && typeof sizeSpec.elements === 'object' && !Array.isArray(sizeSpec.elements)
          ? normalizeBatchItemToElements({ elements: sizeSpec.elements }, templateElements)
          : {};
      return {
        width,
        height,
        elements: { ...itemElements, ...sizeElements },
      };
    });
  }

  const width = Math.max(1, Math.min(8000, Number(item.width) || defaultWidth));
  const height = Math.max(1, Math.min(8000, Number(item.height) || defaultHeight));
  return [{ width, height, elements: itemElements }];
}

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
  return async ({ jobId, userId, sizes, format = 'png', frontendUrl, baseRendersDir }) => {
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
    const ext = format;

    for (let i = 0; i < sizes.length; i++) {
      const width = Math.max(1, Math.min(8000, Number(sizes[i]?.width) || 1920));
      const height = Math.max(1, Math.min(8000, Number(sizes[i]?.height) || 1080));

      const filename = `${jobId}_${width}x${height}.${ext}`;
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

        await element.screenshot({
          path: outputPath,
          type: format,
          ...(format !== 'png' ? { quality: 90 } : {}),
        });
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
  const webhookSender = opts.webhookSender ?? sendBatchWebhook;

  const router = Router();

  /*
    POST /api/render/batch — Multi-User Batch Image Creation API
    - Enforces per-user template ownership and max 50 items per batch
    - Persists batch & items to SQLite, enqueues each item into the shared concurrency queue,
      and immediately returns 202 Accepted so Cloudflare never hits 100s timeout
    - Isolates item errors so partial failures never halt the rest of the batch
    - Optionally fires a single webhook POST (10s timeout, SSRF-checked) on completion
  */
  router.post('/batch', (req: Request, res: Response) => {
    const userId = req.user!.id;
    const templateLookup =
      typeof req.body?.templateId === 'string' && req.body.templateId.trim()
        ? req.body.templateId.trim()
        : typeof req.body?.template === 'string' && req.body.template.trim()
          ? req.body.template.trim()
          : '';

    if (!templateLookup) {
      res.status(400).json({ success: false, error: 'templateId or template is required' });
      return;
    }

    const items = req.body?.items;
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ success: false, error: 'items must be a non-empty array' });
      return;
    }
    if (items.length > MAX_BATCH_ITEMS) {
      res.status(400).json({
        success: false,
        error: `Maximum ${MAX_BATCH_ITEMS} items allowed per batch`,
      });
      return;
    }
    if (items.some((item) => !item || typeof item !== 'object' || Array.isArray(item))) {
      res.status(400).json({
        success: false,
        error: 'Each batch item must be a JSON object of template variables',
      });
      return;
    }

    // Validate optional batch-level and item-level `sizes` arrays
    const batchSizesCheck = validateOptionalSizes(req.body?.sizes, 'sizes');
    if (!batchSizesCheck.valid) {
      res.status(400).json({ success: false, error: batchSizesCheck.error });
      return;
    }
    for (let i = 0; i < items.length; i++) {
      const itemSizesCheck = validateOptionalSizes(items[i]?.sizes, `items[${i}].sizes`);
      if (!itemSizesCheck.valid) {
        res.status(400).json({ success: false, error: itemSizesCheck.error });
        return;
      }
    }

    const format = parseRenderFormat(req.body?.format);
    if (!format) {
      res.status(400).json({
        success: false,
        error: 'format must be one of "png", "jpeg", or "webp"',
      });
      return;
    }

    let validatedWebhookUrl: string | null = null;
    if (req.body?.webhookUrl !== undefined && req.body?.webhookUrl !== null && req.body?.webhookUrl !== '') {
      if (typeof req.body.webhookUrl !== 'string') {
        res.status(400).json({ success: false, error: 'webhookUrl must be a string' });
        return;
      }
      const check = validateWebhookUrl(req.body.webhookUrl);
      if (!check.valid) {
        res.status(400).json({ success: false, error: check.error });
        return;
      }
      validatedWebhookUrl = check.url;
    }

    // Look up strictly within the authenticated user's own templates first (by id, api_name, or name)
    const templateRow = db
      .prepare(`
        SELECT id, user_id, settings, elements
        FROM templates
        WHERE user_id = ? AND (id = ? OR api_name = ? OR name = ?)
        ORDER BY
          CASE
            WHEN id = ? THEN 0
            WHEN api_name = ? THEN 1
            ELSE 2
          END
        LIMIT 1
      `)
      .get(
        userId,
        templateLookup,
        templateLookup,
        templateLookup,
        templateLookup,
        templateLookup
      ) as { id: string; user_id: string | null; settings: string; elements: string } | undefined;

    if (!templateRow) {
      // Preserve explicit 403 Forbidden if caller passed another user's templateId / api_name
      const foreignTemplate = db
        .prepare('SELECT id, user_id FROM templates WHERE id = ? OR api_name = ? LIMIT 1')
        .get(templateLookup, templateLookup) as { id: string; user_id: string | null } | undefined;
      if (foreignTemplate && foreignTemplate.user_id !== userId) {
        res.status(403).json({ success: false, error: 'Forbidden: you do not own this template' });
        return;
      }
      res.status(404).json({ success: false, error: `Template '${templateLookup}' not found` });
      return;
    }

    // Check queue headroom before accepting batch
    const queueStats = queue.getStats();
    if (queueStats.queued + items.length > queueStats.maxQueued) {
      res.status(503).json({
        success: false,
        error: 'Render queue is currently busy. Please retry shortly.',
      });
      return;
    }

    const templateSettings = safeParseJson<Record<string, any>>(templateRow.settings, {});
    const templateElements = safeParseJson<Array<{ apiName?: string; type?: string }>>(templateRow.elements, []);
    const defaultWidth = Number(templateSettings.canvasWidth) || 1920;
    const defaultHeight = Number(templateSettings.canvasHeight) || 1080;

    const batchId = uuidv4();
    const preparedItems = items.map((variables: Record<string, any>, index: number) => ({
      id: uuidv4(),
      index,
      variables,
    }));

    // Persist batch and all items atomically
    const insertBatchTx = db.transaction(() => {
      db.prepare(`
        INSERT INTO render_batches (id, user_id, template_id, status, total_items, completed_items, failed_items, webhook_url)
        VALUES (?, ?, ?, 'queued', ?, 0, 0, ?)
      `).run(batchId, userId, templateRow.id, preparedItems.length, validatedWebhookUrl);

      const insertItemStmt = db.prepare(`
        INSERT INTO render_batch_items (id, batch_id, item_index, variables_json, status)
        VALUES (?, ?, ?, ?, 'queued')
      `);

      for (const item of preparedItems) {
        insertItemStmt.run(item.id, batchId, item.index, JSON.stringify(item.variables));
      }
    });
    insertBatchTx();

    const localPort = req.socket?.localPort || resolveServerPort();
    const frontendUrl = process.env.FRONTEND_URL || `http://127.0.0.1:${localPort}`;

    // Atomic finalizer: ensures final status + single webhook delivery fire exactly once
    const finalizeIfDoneTx = db.transaction(() => {
      const batch = db
        .prepare(`
          SELECT id, template_id, total_items, completed_items, failed_items, webhook_url, completed_at
          FROM render_batches
          WHERE id = ? AND user_id = ?
        `)
        .get(batchId, userId) as
        | {
            id: string;
            template_id: string;
            total_items: number;
            completed_items: number;
            failed_items: number;
            webhook_url: string | null;
            completed_at: string | null;
          }
        | undefined;

      if (!batch || batch.completed_at) {
        return null;
      }

      if (batch.completed_items + batch.failed_items < batch.total_items) {
        return null;
      }

      const finalStatus: 'completed' | 'partial' | 'failed' =
        batch.failed_items === 0
          ? 'completed'
          : batch.completed_items === 0
            ? 'failed'
            : 'partial';

      const completedAt = new Date().toISOString();
      db.prepare(`
        UPDATE render_batches
        SET status = ?, completed_at = ?
        WHERE id = ? AND user_id = ? AND completed_at IS NULL
      `).run(finalStatus, completedAt, batchId, userId);

      const itemRows = db
        .prepare(`
          SELECT item_index, status, image_url, result_urls_json, error_message
          FROM render_batch_items
          WHERE batch_id = ?
          ORDER BY item_index ASC
        `)
        .all(batchId) as Array<{
        item_index: number;
        status: string;
        image_url: string | null;
        result_urls_json: string | null;
        error_message: string | null;
      }>;

      const allImageUrls: string[] = [];
      for (const r of itemRows) {
        const urls = safeParseJson<string[]>(r.result_urls_json, r.image_url ? [r.image_url] : []);
        allImageUrls.push(...urls);
      }

      const payload: BatchWebhookPayload = {
        event: 'render.batch.finished',
        batchId,
        templateId: batch.template_id,
        status: finalStatus,
        total: batch.total_items,
        completed: batch.completed_items,
        failed: batch.failed_items,
        imageUrls: allImageUrls,
        items: itemRows.map((r) => ({
          index: r.item_index,
          status: r.status,
          imageUrl: r.image_url,
          error: r.error_message,
        })),
        completedAt,
      };

      return { webhookUrl: batch.webhook_url, payload };
    });

    // Enqueue each item independently into the shared concurrency queue
    for (const item of preparedItems) {
      queue
        .enqueue(async () => {
          const itemStart = Date.now();
          db.prepare(`
            UPDATE render_batches SET status = 'processing'
            WHERE id = ? AND user_id = ? AND status = 'queued'
          `).run(batchId, userId);

          db.prepare(`
            UPDATE render_batch_items SET status = 'processing'
            WHERE id = ? AND batch_id = ?
          `).run(item.id, batchId);

          const itemJobId = uuidv4();
          const resolvedSizes = resolveBatchItemSizes(
            item.variables,
            batchSizesCheck.sizes,
            templateElements,
            defaultWidth,
            defaultHeight
          );

          const jobRequestBody = {
            templateId: templateRow.id,
            batchId,
            batchItemIndex: item.index,
            format,
            sizes: resolvedSizes,
          };

          db.prepare(`
            INSERT INTO render_jobs (id, user_id, template_id, request_body, status)
            VALUES (?, ?, ?, ?, 'processing')
          `).run(itemJobId, userId, templateRow.id, JSON.stringify(jobRequestBody));

          try {
            const results = await executeRender({
              jobId: itemJobId,
              userId,
              sizes: resolvedSizes,
              format,
              frontendUrl,
              baseRendersDir,
            });
            const renderedUrls = results.map((r) => r.url).filter(Boolean);
            const primaryUrl = renderedUrls[0] ?? null;
            if (!primaryUrl) {
              throw new Error('Render completed without producing an image URL');
            }
            const duration = Date.now() - itemStart;

            db.transaction(() => {
              db.prepare(`
                UPDATE render_jobs SET status = 'completed', result_urls = ?, duration_ms = ?
                WHERE id = ? AND user_id = ?
              `).run(JSON.stringify(renderedUrls), duration, itemJobId, userId);

              db.prepare(`
                UPDATE render_batch_items
                SET status = 'completed', image_url = ?, result_urls_json = ?, error_message = NULL
                WHERE id = ? AND batch_id = ?
              `).run(primaryUrl, JSON.stringify(renderedUrls), item.id, batchId);

              db.prepare(`
                UPDATE render_batches
                SET completed_items = completed_items + 1
                WHERE id = ? AND user_id = ?
              `).run(batchId, userId);
            })();
          } catch (err: any) {
            const errorMessage = err?.message || 'Item render failed';
            const duration = Date.now() - itemStart;

            db.transaction(() => {
              db.prepare(`
                UPDATE render_jobs SET status = 'failed', error = ?, duration_ms = ?
                WHERE id = ? AND user_id = ?
              `).run(errorMessage, duration, itemJobId, userId);

              db.prepare(`
                UPDATE render_batch_items
                SET status = 'failed', error_message = ?
                WHERE id = ? AND batch_id = ?
              `).run(errorMessage, item.id, batchId);

              db.prepare(`
                UPDATE render_batches
                SET failed_items = failed_items + 1
                WHERE id = ? AND user_id = ?
              `).run(batchId, userId);
            })();
          }

          const finalized = finalizeIfDoneTx();
          if (finalized?.webhookUrl) {
            // Fire-and-forget webhook with 10s timeout so it never holds a render queue slot
            void webhookSender(finalized.webhookUrl, finalized.payload).catch(() => {});
          }
        })
        .catch((enqueueErr: any) => {
          // Handle rare queue-full rejection mid-loop cleanly without stalling the batch
          const msg = enqueueErr?.message || 'Failed to enqueue batch item';
          db.transaction(() => {
            db.prepare(`
              UPDATE render_batch_items SET status = 'failed', error_message = ?
              WHERE id = ? AND batch_id = ? AND status = 'queued'
            `).run(msg, item.id, batchId);

            db.prepare(`
              UPDATE render_batches SET failed_items = failed_items + 1
              WHERE id = ? AND user_id = ?
            `).run(batchId, userId);
          })();

          const finalized = finalizeIfDoneTx();
          if (finalized?.webhookUrl) {
            void webhookSender(finalized.webhookUrl, finalized.payload).catch(() => {});
          }
        });
    }

    res.status(202).json({
      success: true,
      batchId,
      status: 'queued',
      total: preparedItems.length,
      statusUrl: `/api/render/batch/${batchId}`,
    });
  });

  /*
    GET /api/render/batch/:batchId — Batch Progress & Results Polling
    Strictly scoped to the authenticated owner (returns 404 if missing or owned by another user).
  */
  router.get('/batch/:batchId', (req: Request, res: Response) => {
    const userId = req.user!.id;
    const batchId = Array.isArray(req.params.batchId) ? req.params.batchId[0] : req.params.batchId;

    const batch = db
      .prepare(`
        SELECT id, template_id, status, total_items, completed_items, failed_items, created_at, completed_at
        FROM render_batches
        WHERE id = ? AND user_id = ?
      `)
      .get(batchId, userId) as
      | {
          id: string;
          template_id: string;
          status: string;
          total_items: number;
          completed_items: number;
          failed_items: number;
          created_at: string;
          completed_at: string | null;
        }
      | undefined;

    if (!batch) {
      res.status(404).json({ success: false, error: 'Batch not found' });
      return;
    }

    const itemRows = db
      .prepare(`
        SELECT item_index, status, image_url, result_urls_json, error_message, created_at
        FROM render_batch_items
        WHERE batch_id = ?
        ORDER BY item_index ASC
      `)
      .all(batch.id) as Array<{
      item_index: number;
      status: string;
      image_url: string | null;
      result_urls_json: string | null;
      error_message: string | null;
      created_at: string;
    }>;

    const allImageUrls: string[] = [];
    const formattedItems = itemRows.map((row) => {
      const urls = safeParseJson<string[]>(row.result_urls_json, row.image_url ? [row.image_url] : []);
      allImageUrls.push(...urls);
      return {
        index: row.item_index,
        status: row.status,
        imageUrl: row.image_url,
        imageUrls: urls,
        error: row.error_message,
      };
    });

    res.json({
      success: true,
      batchId: batch.id,
      templateId: batch.template_id,
      status: batch.status,
      total: batch.total_items,
      completed: batch.completed_items,
      failed: batch.failed_items,
      imageUrls: allImageUrls,
      createdAt: batch.created_at,
      completedAt: batch.completed_at,
      items: formattedItems,
    });
  });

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

    const format = parseRenderFormat(req.body?.format);
    if (!format) {
      res.status(400).json({
        success: false,
        error: 'format must be one of "png", "jpeg", or "webp"',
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
            format,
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
