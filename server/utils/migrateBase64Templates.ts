import fs from 'fs';
import type Database from 'better-sqlite3';
import { DB_PATH, UPLOADS_DIR } from './paths.js';
import { externalizeTemplateMedia } from './mediaStorage.js';

export interface MigrationReport {
  scannedTemplates: number;
  updatedTemplates: number;
  extractedFiles: number;
  vacuumed: boolean;
  bytesBefore?: number;
  bytesAfter?: number;
  errors: string[];
}

/**
 * Safe, idempotent migration that scans existing templates in `server/canvas.db`
 * one row at a time for embedded `data:image/...` (or `data:font/...`) base64 strings
 * in `thumbnail_url` or `elements`, writes them to `server/uploads/`, verifies each
 * written file on disk before updating the row, and runs `VACUUM` once verified.
 *
 * Never deletes any templates or existing upload files.
 */
export function migrateEmbeddedBase64Media(
  db: Database.Database,
  uploadsDir: string = UPLOADS_DIR,
  dbPath: string = DB_PATH
): MigrationReport {
  const report: MigrationReport = {
    scannedTemplates: 0,
    updatedTemplates: 0,
    extractedFiles: 0,
    vacuumed: false,
    errors: [],
  };

  // Cheap SQL pre-check: only fetch IDs of templates that contain base64 data URIs
  // or need a lightweight thumbnail_url backfilled from an image element.
  const candidateRows = db
    .prepare(`
      SELECT id FROM templates
      WHERE thumbnail_url LIKE 'data:%'
         OR elements LIKE '%data:image/%'
         OR elements LIKE '%data:font/%'
         OR elements LIKE '%data:application/%font%'
         OR ((thumbnail_url IS NULL OR thumbnail_url = '') AND elements LIKE '%"type":"image"%')
    `)
    .all() as Array<{ id: string }>;

  if (candidateRows.length === 0) {
    return report;
  }

  if (fs.existsSync(dbPath)) {
    try {
      report.bytesBefore = fs.statSync(dbPath).size;
    } catch {
      // ignore stat errors
    }
  }

  const selectOne = db.prepare(
    'SELECT id, thumbnail_url, elements FROM templates WHERE id = ?'
  );
  const updateOne = db.prepare(
    'UPDATE templates SET thumbnail_url = ?, elements = ? WHERE id = ?'
  );

  for (const { id } of candidateRows) {
    report.scannedTemplates += 1;

    try {
      const row = selectOne.get(id) as
        | { id: string; thumbnail_url: string | null; elements: string }
        | undefined;
      if (!row) continue;

      let parsedElements: Record<string, any>[];
      try {
        const raw = JSON.parse(row.elements || '[]');
        parsedElements = Array.isArray(raw) ? raw : [];
      } catch (parseErr) {
        report.errors.push(`Template ${id}: skipped due to invalid elements JSON (${(parseErr as Error).message})`);
        continue;
      }

      const result = externalizeTemplateMedia(
        {
          elements: parsedElements,
          thumbnailUrl: row.thumbnail_url,
          existingThumbnailUrl: row.thumbnail_url,
        },
        uploadsDir
      );

      if (!result.changed) continue;

      // Double-check every extracted file exists and is non-empty on disk BEFORE updating SQLite
      for (const file of result.extractedFiles) {
        const stat = fs.statSync(file.filePath);
        if (!stat.isFile() || stat.size <= 0) {
          throw new Error(`Verification failed for extracted file: ${file.filePath}`);
        }
      }

      const nextThumb = result.thumbnailUrl ?? row.thumbnail_url ?? null;
      const nextElementsJson = JSON.stringify(result.elements ?? parsedElements);

      updateOne.run(nextThumb, nextElementsJson, id);
      report.updatedTemplates += 1;
      report.extractedFiles += result.extractedFiles.length;
    } catch (err) {
      report.errors.push(`Template ${id}: ${(err as Error).message}`);
    }
  }

  // Only run VACUUM if we actually extracted base64 files cleanly with zero errors
  if (report.extractedFiles > 0 && report.errors.length === 0) {
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
      db.exec('VACUUM');
      report.vacuumed = true;
    } catch (err) {
      report.errors.push(`VACUUM skipped: ${(err as Error).message}`);
    }
  }

  if (fs.existsSync(dbPath)) {
    try {
      report.bytesAfter = fs.statSync(dbPath).size;
    } catch {
      // ignore stat errors
    }
  }

  return report;
}
