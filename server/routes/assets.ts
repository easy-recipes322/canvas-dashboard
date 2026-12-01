import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import db from '../db/connection.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');

// Ensure upload directory exists
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    const name = `${uuidv4()}${ext}`;
    cb(null, name);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB
});

const router = Router();

/* GET /api/assets — List all */
router.get('/', (req: Request, res: Response) => {
  let query = 'SELECT * FROM assets ORDER BY created_at DESC';
  const params: any[] = [];

  if (req.query.type) {
    query = 'SELECT * FROM assets WHERE type = ? ORDER BY created_at DESC';
    params.push(req.query.type);
  }

  const rows = db.prepare(query).all(...params) as any[];
  const assets = rows.map(row => ({
    id: row.id,
    type: row.type,
    name: row.name,
    url: row.url,
    filename: row.filename,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    createdAt: row.created_at,
  }));

  res.json({ success: true, data: assets });
});

/* POST /api/assets/upload — Upload file */
router.post('/upload', upload.single('file'), (req: Request, res: Response) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ success: false, error: 'No file uploaded' });
    return;
  }

  const type = req.body.type || 'image';
  const id = uuidv4();
  const url = `/uploads/${file.filename}`;

  db.prepare(`
    INSERT INTO assets (id, type, name, filename, url, mime_type, size_bytes)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, type, file.originalname, file.filename, url, file.mimetype, file.size);

  res.status(201).json({
    success: true,
    data: {
      id,
      type,
      name: file.originalname,
      url,
      filename: file.filename,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      createdAt: new Date().toISOString(),
    },
  });
});

/* DELETE /api/assets/:id */
router.delete('/:id', (req: Request, res: Response) => {
  const row = db.prepare('SELECT filename FROM assets WHERE id = ?').get(req.params.id) as any;
  if (!row) {
    res.status(404).json({ success: false, error: 'Asset not found' });
    return;
  }

  // Delete file from disk
  const filePath = path.join(UPLOAD_DIR, row.filename);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }

  db.prepare('DELETE FROM assets WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

export default router;
