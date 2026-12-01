import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import type Database from 'better-sqlite3';
import defaultDb from '../db/connection.js';

export function createFoldersRouter(db: Database.Database = defaultDb) {
  const router = Router();

  /* GET /api/folders — List only current user's folders */
  router.get('/', (req: Request, res: Response) => {
    const userId = req.user!.id;
    const rows = db
      .prepare('SELECT id, name, created_at FROM folders WHERE user_id = ? ORDER BY created_at ASC')
      .all(userId) as Array<{ id: string; name: string; created_at: string }>;

    res.json({
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        name: r.name,
        createdAt: r.created_at,
      })),
    });
  });

  /* POST /api/folders — Create folder owned by current user */
  router.post('/', (req: Request, res: Response) => {
    const userId = req.user!.id;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';

    if (!name) {
      res.status(400).json({ success: false, error: 'Folder name is required' });
      return;
    }
    if (name.length > 100) {
      res.status(400).json({ success: false, error: 'Folder name is too long' });
      return;
    }

    const id = uuidv4();
    db.prepare('INSERT INTO folders (id, user_id, name) VALUES (?, ?, ?)').run(id, userId, name);
    const created = db
      .prepare('SELECT id, name, created_at FROM folders WHERE id = ? AND user_id = ?')
      .get(id, userId) as { id: string; name: string; created_at: string };

    res.status(201).json({
      success: true,
      data: {
        id: created.id,
        name: created.name,
        createdAt: created.created_at,
      },
    });
  });

  /* DELETE /api/folders/:id — Delete only if owned by current user */
  router.delete('/:id', (req: Request, res: Response) => {
    const userId = req.user!.id;
    const row = db
      .prepare('SELECT id, user_id FROM folders WHERE id = ?')
      .get(req.params.id) as { id: string; user_id: string | null } | undefined;

    if (!row) {
      res.status(404).json({ success: false, error: 'Folder not found' });
      return;
    }
    if (row.user_id !== userId) {
      res.status(403).json({ success: false, error: 'Forbidden' });
      return;
    }

    db.prepare('UPDATE assets SET folder_id = NULL WHERE folder_id = ? AND user_id = ?').run(row.id, userId);
    db.prepare('DELETE FROM folders WHERE id = ? AND user_id = ?').run(row.id, userId);
    res.json({ success: true });
  });

  return router;
}

export default createFoldersRouter();
