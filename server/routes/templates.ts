import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../db/connection.js';
import { normalizeAssetUrl, normalizeElementsAssetUrls } from '../utils/paths.js';

const router = Router();

/* GET /api/templates — List all */
router.get('/', (_req: Request, res: Response) => {
  const rows = db.prepare(`
    SELECT id, api_name, name, settings, elements, thumbnail_url, created_at, updated_at
    FROM templates ORDER BY updated_at DESC
  `).all() as any[];

  const templates = rows.map(row => ({
    id: row.id,
    name: row.name,
    thumbnailUrl: row.thumbnail_url ? normalizeAssetUrl(row.thumbnail_url) : row.thumbnail_url,
    settings: JSON.parse(row.settings),
    elements: normalizeElementsAssetUrls(JSON.parse(row.elements)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  res.json({ success: true, data: templates });
});

/* GET /api/templates/:id — Get single */
router.get('/:id', (req: Request, res: Response) => {
  const row = db.prepare('SELECT * FROM templates WHERE id = ?').get(req.params.id) as any;
  if (!row) {
    res.status(404).json({ success: false, error: 'Template not found' });
    return;
  }

  res.json({
    success: true,
    data: {
      id: row.id,
      name: row.name,
      thumbnailUrl: row.thumbnail_url ? normalizeAssetUrl(row.thumbnail_url) : row.thumbnail_url,
      settings: JSON.parse(row.settings),
      elements: normalizeElementsAssetUrls(JSON.parse(row.elements)),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
  });
});

/* POST /api/templates — Create */
router.post('/', (req: Request, res: Response) => {
  const { name, settings } = req.body;
  if (!name) {
    res.status(400).json({ success: false, error: 'Name is required' });
    return;
  }

  const id = uuidv4();
  const defaultSettings = {
    apiName: name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''),
    backgroundColor: '#1A1D27',
    backgroundOpacity: 1,
    clipElements: true,
    canvasWidth: 1920,
    canvasHeight: 1080,
    canvasPreset: 'desktop',
    ...settings,
  };

  // Ensure unique api_name
  let apiName = defaultSettings.apiName;
  const existing = db.prepare('SELECT id FROM templates WHERE api_name = ?').get(apiName);
  if (existing) {
    apiName = `${apiName}-${Date.now().toString(36)}`;
    defaultSettings.apiName = apiName;
  }

  db.prepare(`
    INSERT INTO templates (id, api_name, name, settings, elements)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, apiName, name, JSON.stringify(defaultSettings), '[]');

  const template = {
    id,
    name,
    settings: defaultSettings,
    elements: [],
  };

  res.status(201).json({ success: true, data: template });
});

/* PUT /api/templates/:id — Update */
router.put('/:id', (req: Request, res: Response) => {
  const { name, settings, elements, thumbnailUrl } = req.body;

  const existing = db.prepare('SELECT id FROM templates WHERE id = ?').get(req.params.id);
  if (!existing) {
    res.status(404).json({ success: false, error: 'Template not found' });
    return;
  }

  const updates: string[] = [];
  const values: any[] = [];

  if (name !== undefined) {
    updates.push('name = ?');
    values.push(name);
  }
  if (settings !== undefined) {
    updates.push('settings = ?');
    updates.push('api_name = ?');
    values.push(JSON.stringify(settings));
    values.push(settings.apiName || '');
  }
  if (elements !== undefined) {
    updates.push('elements = ?');
    values.push(JSON.stringify(elements));
  }
  if (thumbnailUrl !== undefined) {
    updates.push('thumbnail_url = ?');
    values.push(thumbnailUrl);
  }

  updates.push("updated_at = datetime('now')");
  values.push(req.params.id);

  db.prepare(`UPDATE templates SET ${updates.join(', ')} WHERE id = ?`).run(...values);

  // Return updated template
  const row = db.prepare('SELECT * FROM templates WHERE id = ?').get(req.params.id) as any;
  res.json({
    success: true,
    data: {
      id: row.id,
      name: row.name,
      thumbnailUrl: row.thumbnail_url ? normalizeAssetUrl(row.thumbnail_url) : row.thumbnail_url,
      settings: JSON.parse(row.settings),
      elements: normalizeElementsAssetUrls(JSON.parse(row.elements)),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
  });
});

/* DELETE /api/templates/:id */
router.delete('/:id', (req: Request, res: Response) => {
  const result = db.prepare('DELETE FROM templates WHERE id = ?').run(req.params.id);
  if (result.changes === 0) {
    res.status(404).json({ success: false, error: 'Template not found' });
    return;
  }
  res.json({ success: true });
});

/* GET /api/template/:apiName/elements — Switchboard-compatible */
router.get('/by-name/:apiName/elements', (req: Request, res: Response) => {
  const row = db.prepare('SELECT elements FROM templates WHERE api_name = ?').get(req.params.apiName) as any;
  if (!row) {
    res.status(404).json({ success: false, error: 'Template not found' });
    return;
  }

  const elements = JSON.parse(row.elements);
  const fields = elements.map((el: any) => ({
    name: el.apiName,
    type: el.type,
  }));

  res.json({ success: true, fields });
});

export default router;
