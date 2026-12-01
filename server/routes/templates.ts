import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import type Database from 'better-sqlite3';
import defaultDb from '../db/connection.js';
import { UPLOADS_DIR, normalizeAssetUrl, normalizeElementsAssetUrls } from '../utils/paths.js';
import { externalizeTemplateMedia } from '../utils/mediaStorage.js';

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

export function createTemplatesRouter(
  db: Database.Database = defaultDb,
  uploadsDir: string = UPLOADS_DIR
) {
  const router = Router();

  /* GET /api/templates — Lightweight list scoped strictly to current user */
  router.get('/', (req: Request, res: Response) => {
    const userId = req.user!.id;
    const rows = db.prepare(`
      SELECT id, api_name, name, settings, thumbnail_url, created_at, updated_at
      FROM templates
      WHERE user_id = ?
      ORDER BY updated_at DESC
    `).all(userId) as any[];

    const templates = rows.map(buildTemplateSummary);
    res.json({ success: true, data: templates });
  });

  /* GET /api/templates/:id — Full single template with strict ownership check */
  router.get('/:id', (req: Request, res: Response) => {
    const userId = req.user!.id;
    const row = db.prepare('SELECT * FROM templates WHERE id = ?').get(req.params.id) as any;
    if (!row) {
      res.status(404).json({ success: false, error: 'Template not found' });
      return;
    }
    if (row.user_id !== userId) {
      res.status(403).json({ success: false, error: 'Forbidden' });
      return;
    }

    res.json({
      success: true,
      data: buildFullTemplate(row),
    });
  });

  /* POST /api/templates — Create template owned by current user */
  router.post('/', (req: Request, res: Response) => {
    const userId = req.user!.id;
    const { name, settings, elements, thumbnailUrl } = req.body;
    if (!name || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ success: false, error: 'Name is required' });
      return;
    }

    const cleanName = name.trim();
    const id = uuidv4();
    const baseSlug =
      cleanName.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') || 'template';
    const defaultSettings = {
      apiName: baseSlug,
      backgroundColor: '#1A1D27',
      backgroundOpacity: 1,
      clipElements: true,
      canvasWidth: 1920,
      canvasHeight: 1080,
      canvasPreset: 'desktop',
      ...settings,
    };

    // Ensure unique api_name across table constraint without leaking other users' info
    let apiName = (defaultSettings.apiName || baseSlug).trim() || baseSlug;
    const existing = db.prepare('SELECT id FROM templates WHERE api_name = ?').get(apiName);
    if (existing) {
      apiName = `${apiName}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      defaultSettings.apiName = apiName;
    }

    // Externalize any base64 media into user-specific upload subfolder
    const externalized = externalizeTemplateMedia(
      {
        elements: Array.isArray(elements) ? elements : [],
        thumbnailUrl: thumbnailUrl ?? null,
      },
      uploadsDir,
      userId
    );

    db.prepare(`
      INSERT INTO templates (id, user_id, api_name, name, settings, elements, thumbnail_url)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      userId,
      apiName,
      cleanName,
      JSON.stringify(defaultSettings),
      JSON.stringify(externalized.elements ?? []),
      externalized.thumbnailUrl ?? null
    );

    const row = db
      .prepare('SELECT * FROM templates WHERE id = ? AND user_id = ?')
      .get(id, userId) as any;
    res.status(201).json({ success: true, data: buildFullTemplate(row) });
  });

  /* PUT /api/templates/:id — Update with strict ownership check */
  router.put('/:id', (req: Request, res: Response) => {
    const userId = req.user!.id;
    const { name, settings, elements, thumbnailUrl } = req.body;

    const existing = db
      .prepare('SELECT id, user_id, api_name, thumbnail_url FROM templates WHERE id = ?')
      .get(req.params.id) as
      | { id: string; user_id: string | null; api_name: string; thumbnail_url: string | null }
      | undefined;

    if (!existing) {
      res.status(404).json({ success: false, error: 'Template not found' });
      return;
    }
    if (existing.user_id !== userId) {
      res.status(403).json({ success: false, error: 'Forbidden' });
      return;
    }

    const externalized = externalizeTemplateMedia(
      {
        elements: elements !== undefined ? elements : undefined,
        thumbnailUrl: thumbnailUrl !== undefined ? thumbnailUrl : undefined,
        existingThumbnailUrl: existing.thumbnail_url,
      },
      uploadsDir,
      userId
    );

    const updates: string[] = [];
    const values: any[] = [];

    if (name !== undefined) {
      updates.push('name = ?');
      values.push(name);
    }
    if (settings !== undefined) {
      let nextApiName = (settings.apiName || existing.api_name || '').trim() || existing.api_name;
      if (nextApiName !== existing.api_name) {
        const collision = db
          .prepare('SELECT id FROM templates WHERE api_name = ? AND id != ?')
          .get(nextApiName, existing.id);
        if (collision) {
          nextApiName = `${nextApiName}-${Date.now().toString(36)}`;
          settings.apiName = nextApiName;
        }
      }
      updates.push('settings = ?');
      updates.push('api_name = ?');
      values.push(JSON.stringify(settings));
      values.push(nextApiName);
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
    values.push(req.params.id, userId);

    db.prepare(`UPDATE templates SET ${updates.join(', ')} WHERE id = ? AND user_id = ?`).run(...values);

    const row = db
      .prepare('SELECT * FROM templates WHERE id = ? AND user_id = ?')
      .get(req.params.id, userId) as any;
    res.json({
      success: true,
      data: buildFullTemplate(row),
    });
  });

  /* DELETE /api/templates/:id — Delete only if owned by current user */
  router.delete('/:id', (req: Request, res: Response) => {
    const userId = req.user!.id;
    const existing = db
      .prepare('SELECT id, user_id FROM templates WHERE id = ?')
      .get(req.params.id) as { id: string; user_id: string | null } | undefined;

    if (!existing) {
      res.status(404).json({ success: false, error: 'Template not found' });
      return;
    }
    if (existing.user_id !== userId) {
      res.status(403).json({ success: false, error: 'Forbidden' });
      return;
    }

    db.prepare('DELETE FROM templates WHERE id = ? AND user_id = ?').run(req.params.id, userId);
    res.json({ success: true });
  });

  /* GET /api/template/by-name/:apiName/elements — Switchboard-compatible, user-scoped */
  router.get('/by-name/:apiName/elements', (req: Request, res: Response) => {
    const userId = req.user!.id;
    const row = db
      .prepare('SELECT user_id, elements FROM templates WHERE api_name = ?')
      .get(req.params.apiName) as { user_id: string | null; elements: string } | undefined;

    if (!row) {
      res.status(404).json({ success: false, error: 'Template not found' });
      return;
    }
    if (row.user_id !== userId) {
      res.status(403).json({ success: false, error: 'Forbidden' });
      return;
    }

    const elements = safeParseJson<any[]>(row.elements, []);
    const fields = elements.map((el: any) => ({
      name: el.apiName,
      type: el.type,
    }));

    res.json({ success: true, fields });
  });

  return router;
}

export default createTemplatesRouter();
