import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import type Database from 'better-sqlite3';
import defaultDb from '../db/connection.js';
import { UPLOADS_DIR, normalizeAssetUrl } from '../utils/paths.js';
import { sanitizeUserFolderId } from '../utils/auth.js';

export function createAssetsRouter(
  db: Database.Database = defaultDb,
  uploadsDir: string = UPLOADS_DIR
) {
  const baseUploadsDir = path.resolve(uploadsDir);
  if (!fs.existsSync(baseUploadsDir)) {
    fs.mkdirSync(baseUploadsDir, { recursive: true });
  }

  const storage = multer.diskStorage({
    destination: (req, _file, cb) => {
      try {
        const safeUserId = sanitizeUserFolderId(req.user!.id);
        const userDir = path.resolve(baseUploadsDir, safeUserId);
        if (!userDir.startsWith(baseUploadsDir + path.sep)) {
          cb(new Error('Invalid upload path'), baseUploadsDir);
          return;
        }
        if (!fs.existsSync(userDir)) {
          fs.mkdirSync(userDir, { recursive: true });
        }
        cb(null, userDir);
      } catch (err) {
        cb(err as Error, baseUploadsDir);
      }
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
      const name = `${uuidv4()}${ext}`;
      cb(null, name);
    },
  });

  const upload = multer({
    storage,
    limits: { fileSize: 20 * 1024 * 1024 }, // 20MB
  });

  const router = Router();

  /* GET /api/assets — List only current user's assets */
  router.get('/', (req: Request, res: Response) => {
    const userId = req.user!.id;
    const conditions = ['user_id = ?'];
    const params: any[] = [userId];

    if (req.query.type && (req.query.type === 'image' || req.query.type === 'font')) {
      conditions.push('type = ?');
      params.push(req.query.type);
    }
    if (req.query.folderId && typeof req.query.folderId === 'string') {
      conditions.push('folder_id = ?');
      params.push(req.query.folderId);
    }

    const query = `SELECT * FROM assets WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC`;
    const rows = db.prepare(query).all(...params) as any[];
    const assets = rows.map((row) => ({
      id: row.id,
      type: row.type,
      name: row.name,
      url: normalizeAssetUrl(row.url, row.filename),
      filename: row.filename,
      folderId: row.folder_id || null,
      mimeType: row.mime_type,
      sizeBytes: row.size_bytes,
      createdAt: row.created_at,
    }));

    res.json({ success: true, data: assets });
  });

  /* POST /api/assets/upload — Upload into server/uploads/<userId>/<uuid><ext> */
  router.post('/upload', upload.single('file'), (req: Request, res: Response) => {
    const userId = req.user!.id;
    const file = req.file;
    if (!file) {
      res.status(400).json({ success: false, error: 'No file uploaded' });
      return;
    }

    const type = req.body.type === 'font' ? 'font' : 'image';
    let folderId: string | null = null;
    if (typeof req.body.folderId === 'string' && req.body.folderId.trim()) {
      const folder = db
        .prepare('SELECT id, user_id FROM folders WHERE id = ?')
        .get(req.body.folderId.trim()) as { id: string; user_id: string | null } | undefined;
      if (!folder || folder.user_id !== userId) {
        // Remove uploaded file if folder check fails
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        res.status(403).json({ success: false, error: 'Forbidden folder reference' });
        return;
      }
      folderId = folder.id;
    }

    const safeUserId = sanitizeUserFolderId(userId);
    const relativeFilename = `${safeUserId}/${file.filename}`;
    const url = `/uploads/${relativeFilename}`;
    const id = uuidv4();

    db.prepare(`
      INSERT INTO assets (id, user_id, folder_id, type, name, filename, url, mime_type, size_bytes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, folderId, type, file.originalname, relativeFilename, url, file.mimetype, file.size);

    res.status(201).json({
      success: true,
      data: {
        id,
        type,
        name: file.originalname,
        url,
        filename: relativeFilename,
        folderId,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        createdAt: new Date().toISOString(),
      },
    });
  });

  /* DELETE /api/assets/:id — Delete only if owned by current user */
  router.delete('/:id', (req: Request, res: Response) => {
    const userId = req.user!.id;
    const row = db
      .prepare('SELECT id, user_id, filename FROM assets WHERE id = ?')
      .get(req.params.id) as { id: string; user_id: string | null; filename: string } | undefined;

    if (!row) {
      res.status(404).json({ success: false, error: 'Asset not found' });
      return;
    }
    if (row.user_id !== userId) {
      res.status(403).json({ success: false, error: 'Forbidden' });
      return;
    }

    // Safely confine file deletion inside baseUploadsDir
    const resolvedFilePath = path.resolve(baseUploadsDir, row.filename);
    if (resolvedFilePath.startsWith(baseUploadsDir + path.sep) && fs.existsSync(resolvedFilePath)) {
      fs.unlinkSync(resolvedFilePath);
    }

    db.prepare('DELETE FROM assets WHERE id = ? AND user_id = ?').run(req.params.id, userId);
    res.json({ success: true });
  });

  return router;
}

export default createAssetsRouter();
