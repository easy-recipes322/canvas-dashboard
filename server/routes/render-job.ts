import { Router, Request, Response } from 'express';
import type Database from 'better-sqlite3';
import defaultDb from '../db/connection.js';
import { normalizeElementsAssetUrls } from '../utils/paths.js';
import { verifyRenderJobToken } from '../utils/auth.js';
import { createRequireAuth } from '../middleware/auth.js';

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function createRenderJobRouter(db: Database.Database = defaultDb) {
  const router = Router();
  const requireAuth = createRequireAuth(db);

  /*
    GET /api/render-job/:id
    Protected: accepts EITHER a short-lived signed `renderToken` scoped to this exact job
    (used by the internal headless Puppeteer renderer) OR normal user auth matching job ownership.
    Returns job status + finished image URLs for async polling AND template config for HeadlessRenderer.
  */
  router.get('/:id', (req: Request, res: Response) => {
    const jobId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const renderToken =
      (typeof req.query.renderToken === 'string' && req.query.renderToken) ||
      (req.headers['x-render-token'] as string | undefined) ||
      '';

    if (renderToken) {
      const tokenPayload = verifyRenderJobToken(renderToken, jobId);
      if (!tokenPayload) {
        res.status(401).json({ success: false, error: 'Invalid or expired render token' });
        return;
      }
      serveRenderJob(db, jobId, tokenPayload.userId, res);
      return;
    }

    requireAuth(req, res, () => {
      serveRenderJob(db, jobId, req.user!.id, res);
    });
  });

  return router;
}

function serveRenderJob(db: Database.Database, jobId: string, userId: string, res: Response): void {
  try {
    const jobRow = db
      .prepare(`
        SELECT id, user_id, template_id, request_body, status, result_urls, error, duration_ms, created_at
        FROM render_jobs
        WHERE id = ?
      `)
      .get(jobId) as
      | {
          id: string;
          user_id: string | null;
          template_id: string;
          request_body: string;
          status: 'pending' | 'processing' | 'completed' | 'failed';
          result_urls: string | null;
          error: string | null;
          duration_ms: number | null;
          created_at: string;
        }
      | undefined;

    if (!jobRow) {
      res.status(404).json({ success: false, error: 'Job not found' });
      return;
    }
    if (jobRow.user_id !== userId) {
      res.status(403).json({ success: false, error: 'Forbidden' });
      return;
    }

    const templateRow = db
      .prepare('SELECT user_id, settings, elements FROM templates WHERE id = ?')
      .get(jobRow.template_id) as
      | { user_id: string | null; settings: string; elements: string }
      | undefined;

    if (!templateRow) {
      res.status(404).json({ success: false, error: 'Template not found' });
      return;
    }
    if (templateRow.user_id !== userId) {
      res.status(403).json({ success: false, error: 'Forbidden' });
      return;
    }

    const jobData = safeParseJson<Record<string, any>>(jobRow.request_body, {});
    const resultUrls = safeParseJson<string[]>(jobRow.result_urls, []);
    const requestedSizes = Array.isArray(jobData.sizes) ? jobData.sizes : [];

    const sizes =
      jobRow.status === 'completed'
        ? resultUrls.map((url, idx) => ({
            size: {
              width: Number(requestedSizes[idx]?.width) || 1920,
              height: Number(requestedSizes[idx]?.height) || 1080,
            },
            success: true,
            url,
            warnings: [],
          }))
        : [];

    res.json({
      success: true,
      jobId: jobRow.id,
      renderJobId: jobRow.id,
      status: jobRow.status,
      url: resultUrls[0] ?? null,
      resultUrls,
      sizes,
      duration: jobRow.duration_ms ?? null,
      error: jobRow.error ?? null,
      createdAt: jobRow.created_at,
      // Preserved for HeadlessRenderer compatibility
      jobData,
      templateSettings: safeParseJson<Record<string, any>>(templateRow.settings, {}),
      templateElements: normalizeElementsAssetUrls(safeParseJson<any[]>(templateRow.elements, [])),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export default createRenderJobRouter();
