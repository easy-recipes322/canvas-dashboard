import type Database from 'better-sqlite3';

function hasColumn(db: Database.Database, table: string, column: string): boolean {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return columns.some((c) => c.name === column);
}

/**
 * Safely initializes and migrates the SQLite schema without ever dropping,
 * wiping, or resetting existing tables or rows.
 */
export function initSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            TEXT PRIMARY KEY,
      email         TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      api_key       TEXT UNIQUE NOT NULL,
      role          TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('admin', 'user')),
      created_at    TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS folders (
      id            TEXT PRIMARY KEY,
      user_id       TEXT,
      name          TEXT NOT NULL,
      created_at    TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS templates (
      id            TEXT PRIMARY KEY,
      user_id       TEXT,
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
      user_id       TEXT,
      folder_id     TEXT,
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
      user_id       TEXT,
      template_id   TEXT NOT NULL,
      request_body  TEXT NOT NULL,
      status        TEXT DEFAULT 'pending' CHECK(status IN ('pending','processing','completed','failed')),
      result_urls   TEXT,
      error         TEXT,
      duration_ms   INTEGER,
      created_at    TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS render_batches (
      id              TEXT PRIMARY KEY,
      user_id         TEXT NOT NULL,
      template_id     TEXT NOT NULL,
      status          TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','completed','partial','failed')),
      total_items     INTEGER NOT NULL,
      completed_items INTEGER NOT NULL DEFAULT 0,
      failed_items    INTEGER NOT NULL DEFAULT 0,
      webhook_url     TEXT,
      created_at      TEXT DEFAULT (datetime('now')),
      completed_at    TEXT
    );

    CREATE TABLE IF NOT EXISTS render_batch_items (
      id               TEXT PRIMARY KEY,
      batch_id         TEXT NOT NULL,
      item_index       INTEGER NOT NULL,
      variables_json   TEXT NOT NULL DEFAULT '{}',
      status           TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','completed','failed')),
      image_url        TEXT,
      result_urls_json TEXT,
      error_message    TEXT,
      created_at       TEXT DEFAULT (datetime('now'))
    );
  `);

  // Safe additive migrations for existing databases (never drops or clears data)
  if (!hasColumn(db, 'templates', 'user_id')) {
    db.exec('ALTER TABLE templates ADD COLUMN user_id TEXT');
  }
  if (!hasColumn(db, 'assets', 'user_id')) {
    db.exec('ALTER TABLE assets ADD COLUMN user_id TEXT');
  }
  if (!hasColumn(db, 'assets', 'folder_id')) {
    db.exec('ALTER TABLE assets ADD COLUMN folder_id TEXT');
  }
  if (!hasColumn(db, 'folders', 'user_id')) {
    db.exec('ALTER TABLE folders ADD COLUMN user_id TEXT');
  }
  if (!hasColumn(db, 'render_jobs', 'user_id')) {
    db.exec('ALTER TABLE render_jobs ADD COLUMN user_id TEXT');
  }
  if (!hasColumn(db, 'render_batch_items', 'result_urls_json')) {
    db.exec('ALTER TABLE render_batch_items ADD COLUMN result_urls_json TEXT');
  }

  // Indexes for fast per-user workspace and batch queries
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_templates_user_id ON templates(user_id);
    CREATE INDEX IF NOT EXISTS idx_assets_user_id ON assets(user_id);
    CREATE INDEX IF NOT EXISTS idx_folders_user_id ON folders(user_id);
    CREATE INDEX IF NOT EXISTS idx_render_jobs_user_id ON render_jobs(user_id);
    CREATE INDEX IF NOT EXISTS idx_render_batches_user_id ON render_batches(user_id);
    CREATE INDEX IF NOT EXISTS idx_render_batch_items_batch_id ON render_batch_items(batch_id, item_index);
  `);
}
