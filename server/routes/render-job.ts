import { Router, Request, Response } from 'express';
import db from '../db/connection.js';
import { normalizeElementsAssetUrls } from '../utils/paths.js';

const router = Router();

/*
  GET /api/render-job/:id
  Used purely by the internal Headless Renderer to fetch the job configuration.
*/
router.get('/:id', (req: Request, res: Response) => {
  const jobId = req.params.id;

  try {
    const jobRow = db.prepare('SELECT request_body, template_id FROM render_jobs WHERE id = ?').get(jobId) as any;
    
    if (!jobRow) {
      res.status(404).json({ success: false, error: 'Job not found' });
      return;
    }

    const templateRow = db.prepare('SELECT settings, elements FROM templates WHERE id = ?').get(jobRow.template_id) as any;
    
    if (!templateRow) {
      res.status(404).json({ success: false, error: 'Template not found' });
      return;
    }

    res.json({
      success: true,
      jobData: JSON.parse(jobRow.request_body), // The original Switchboard-style API request payload
      templateSettings: JSON.parse(templateRow.settings),
      templateElements: normalizeElementsAssetUrls(JSON.parse(templateRow.elements)) // The base elements of the template
    });

  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
