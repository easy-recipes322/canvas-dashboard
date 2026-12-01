import { Router, Request, Response } from 'express';
import type Database from 'better-sqlite3';
import defaultDb from '../db/connection.js';
import { normalizeElementsAssetUrls } from '../utils/paths.js';
import { verifyRenderJobToken } from '../utils/auth.js';
import { createRequireAuth } from '../middleware/auth.js';

export function createRenderJobRouter(db: Database.Database = defaultDb) {
  const router = Router();
  const requireAuth = createRequireAuth(db);

  /*
    GET /api/render-job/:id
    Protected: accepts EITHER a short-lived signed `renderToken` scoped to this exact job
    (used by the internal headless Puppeteer renderer) OR normal user auth matching job ownership.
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
      .prepare('SELECT user_id, request_body, template_id FROM render_jobs WHERE id = ?')
      .get(jobId) as { user_id: string | null; request_body: string; template_id: string } | undefined;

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

    res.json({
      success: true,
      jobData: JSON.parse(jobRow.request_body),
      templateSettings: JSON.parse(templateRow.settings),
      templateElements: normalizeElementsAssetUrls(JSON.parse(templateRow.elements)),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export default createRenderJobRouter();
