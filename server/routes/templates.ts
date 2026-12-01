import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../db/connection.js';
import { normalizeAssetUrl, normalizeElementsAssetUrls } from '../utils/paths.js';
import { externalizeTemplateMedia } from '../utils/mediaStorage.js';

const router = Router();

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function buildTemplateSummary(row: any) {
  const settings = safeParseJson<Record<string, any>>(row.settings, {});
  const rawThumb =
    typeof row.thumbnail_url === 'string' && row.thumbnail_url.trim()
      ? normalizeAssetUrl(row.thumbnail_url)
      : null;

  const width = Number(settings.canvasWidth) || 1920;
  const height = Number(settings.canvasHeight) || 1080;

  return {
    id: row.id,
    apiName: row.api_name || settings.apiName || '',
    name: row.name,
    width,
    height,
    thumbnail: rawThumb,
    thumbnailUrl: rawThumb,
    settings: {
      apiName: settings.apiName || row.api_name || '',
      backgroundColor: settings.backgroundColor || '#1A1D27',
      backgroundOpacity: settings.backgroundOpacity ?? 1,
      clipElements: settings.clipElements ?? true,
      canvasWidth: width,
      canvasHeight: height,
      canvasPreset: settings.canvasPreset || 'desktop',
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function buildFullTemplate(row: any) {
  const summary = buildTemplateSummary(row);
  return {
    ...summary,
    elements: normalizeElementsAssetUrls(safeParseJson<any[]>(row.elements, [])),
  };
}

/* GET /api/templates — Lightweight list (excludes heavy `elements` JSON) */
router.get('/', (_req: Request, res: Response) => {
  const rows = db.prepare(`
    SELECT id, api_name, name, settings, thumbnail_url, created_at, updated_at
    FROM templates
    ORDER BY updated_at DESC
  `).all() as any[];

  const templates = rows.map(buildTemplateSummary);
  res.json({ success: true, data: templates });
});

/* GET /api/templates/:id — Full single template including elements */
router.get('/:id', (req: Request, res: Response) => {
  const row = db.prepare('SELECT * FROM templates WHERE id = ?').get(req.params.id) as any;
  if (!row) {
    res.status(404).json({ success: false, error: 'Template not found' });
    return;
  }

  res.json({
    success: true,
    data: buildFullTemplate(row),
  });
});

/* POST /api/templates — Create */
router.post('/', (req: Request, res: Response) => {
  const { name, settings, elements, thumbnailUrl } = req.body;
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

  // Externalize any base64 media if provided during creation
  const externalized = externalizeTemplateMedia({
    elements: Array.isArray(elements) ? elements : [],
    thumbnailUrl: thumbnailUrl ?? null,
  });

  db.prepare(`
    INSERT INTO templates (id, api_name, name, settings, elements, thumbnail_url)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    id,
    apiName,
    name,
    JSON.stringify(defaultSettings),
    JSON.stringify(externalized.elements ?? []),
    externalized.thumbnailUrl ?? null
  );

  const row = db.prepare('SELECT * FROM templates WHERE id = ?').get(id) as any;
  res.status(201).json({ success: true, data: buildFullTemplate(row) });
});

/* PUT /api/templates/:id — Update (externalizes base64 images/thumbnails to server/uploads) */
router.put('/:id', (req: Request, res: Response) => {
  const { name, settings, elements, thumbnailUrl } = req.body;

  const existing = db
    .prepare('SELECT id, thumbnail_url FROM templates WHERE id = ?')
    .get(req.params.id) as { id: string; thumbnail_url: string | null } | undefined;
  if (!existing) {
    res.status(404).json({ success: false, error: 'Template not found' });
    return;
  }

  const externalized = externalizeTemplateMedia({
    elements: elements !== undefined ? elements : undefined,
    thumbnailUrl: thumbnailUrl !== undefined ? thumbnailUrl : undefined,
    existingThumbnailUrl: existing.thumbnail_url,
  });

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
    values.push(JSON.stringify(externalized.elements ?? []));
  }
  if (thumbnailUrl !== undefined || externalized.thumbnailUrl !== undefined) {
    updates.push('thumbnail_url = ?');
    values.push(externalized.thumbnailUrl ?? null);
  }

  updates.push("updated_at = datetime('now')");
  values.push(req.params.id);

  db.prepare(`UPDATE templates SET ${updates.join(', ')} WHERE id = ?`).run(...values);

  // Return updated full template (with normalized /uploads/... URLs)
  const row = db.prepare('SELECT * FROM templates WHERE id = ?').get(req.params.id) as any;
  res.json({
    success: true,
    data: buildFullTemplate(row),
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

  const elements = safeParseJson<any[]>(row.elements, []);
  const fields = elements.map((el: any) => ({
    name: el.apiName,
    type: el.type,
  }));

  res.json({ success: true, fields });
});

export default router;
