import Database from 'better-sqlite3';
import { DB_PATH } from '../utils/paths.js';
import { initSchema } from './schema.js';

/**
 * Configures SQLite for high-concurrency multi-user workloads:
 * - WAL mode allows concurrent readers alongside writers
 * - busy_timeout = 10000ms prevents transient SQLITE_BUSY errors under load
 * - synchronous = NORMAL gives optimal WAL write throughput safely
 */
export function configureSqlitePragmas(database: Database.Database): void {
  database.pragma('journal_mode = WAL');
  database.pragma('busy_timeout = 10000');
  database.pragma('synchronous = NORMAL');
  database.pragma('foreign_keys = ON');
}

const db = new Database(DB_PATH);

configureSqlitePragmas(db);

// Safe, non-destructive schema initialization & additive column migrations
initSchema(db);

export default db;
