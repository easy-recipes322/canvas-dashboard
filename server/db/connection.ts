import Database from 'better-sqlite3';
import { DB_PATH } from '../utils/paths.js';
import { initSchema } from './schema.js';

const db = new Database(DB_PATH);

// Enable WAL mode for better concurrent performance
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Safe, non-destructive schema initialization & additive column migrations
initSchema(db);

export default db;
