import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.join(__dirname, '..', 'canvas.db');

const db = new Database(DB_PATH);

// Enable WAL mode for better concurrent performance
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

/* ── Schema Migration ── */
db.exec(`
  CREATE TABLE IF NOT EXISTS templates (
    id            TEXT PRIMARY KEY,
    api_name      TEXT UNIQUE NOT NULL,
    name          TEXT NOT NULL,
    settings      TEXT NOT NULL DEFAULT '{}',
    elements      TEXT NOT NULL DEFAULT '[]',
    thumbnail_url TEXT,
    created_at    TEXT DEFAULT (datetime('now')),
    updated_at    TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS assets (
    id            TEXT PRIMARY KEY,
    type          TEXT NOT NULL CHECK(type IN ('image', 'font')),
    name          TEXT NOT NULL,
    filename      TEXT NOT NULL,
    url           TEXT NOT NULL,
    mime_type     TEXT,
    size_bytes    INTEGER,
    created_at    TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS api_keys (
    id            TEXT PRIMARY KEY,
    key           TEXT UNIQUE NOT NULL,
    name          TEXT,
    created_at    TEXT DEFAULT (datetime('now')),
    last_used_at  TEXT
  );

  CREATE TABLE IF NOT EXISTS render_jobs (
    id            TEXT PRIMARY KEY,
    template_id   TEXT NOT NULL,
    request_body  TEXT NOT NULL,
    status        TEXT DEFAULT 'pending' CHECK(status IN ('pending','processing','completed','failed')),
    result_urls   TEXT,
    error         TEXT,
    duration_ms   INTEGER,
    created_at    TEXT DEFAULT (datetime('now'))
  );
`);

// Ensure a default API key exists
const existingKey = db.prepare('SELECT id FROM api_keys LIMIT 1').get();
if (!existingKey) {
  const { v4: uuidv4 } = await import('uuid');
  const defaultKey = uuidv4();
  db.prepare('INSERT INTO api_keys (id, key, name) VALUES (?, ?, ?)').run(
    uuidv4(), defaultKey, 'Default Key'
  );
  console.log(`🔑 Default API key created: ${defaultKey}`);
}

export default db;
