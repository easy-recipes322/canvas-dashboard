import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { extractDataUriToUploadFile, externalizeTemplateMedia } from './utils/mediaStorage';
import { migrateEmbeddedBase64Media } from './utils/migrateBase64Templates';

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const TINY_PNG_DATA_URI = `data:image/png;base64,${TINY_PNG_BASE64}`;

test('extractDataUriToUploadFile writes verified deduplicated files to uploadsDir', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-media-test-'));
  try {
    const first = extractDataUriToUploadFile(TINY_PNG_DATA_URI, tmpDir, 'img');
    assert.ok(first);
    assert.match(first.url, /^\/uploads\/img-[a-f0-9]+\.png$/);
    assert.equal(fs.existsSync(first.filePath), true);
    assert.equal(fs.statSync(first.filePath).size, Buffer.from(TINY_PNG_BASE64, 'base64').length);

    // Identical content produces same file without duplicating
    const second = extractDataUriToUploadFile(TINY_PNG_DATA_URI, tmpDir, 'img');
    assert.ok(second);
    assert.equal(second.filename, first.filename);
    assert.equal(fs.readdirSync(tmpDir).length, 1);

    // Non-data URLs are ignored
    assert.equal(extractDataUriToUploadFile('/uploads/existing.png', tmpDir, 'img'), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('externalizeTemplateMedia extracts element/thumbnail base64 and backfills thumbnailUrl', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-ext-test-'));
  try {
    const result = externalizeTemplateMedia(
      {
        thumbnailUrl: null,
        elements: [
          { id: '1', type: 'image', src: TINY_PNG_DATA_URI },
          { id: '2', type: 'text', text: 'Hello' },
        ],
      },
      tmpDir
    );

    assert.equal(result.changed, true);
    assert.equal(result.extractedFiles.length, 1);
    const extractedSrc = result.elements?.[0]?.src;
    assert.ok(extractedSrc);
    assert.ok(extractedSrc.startsWith('/uploads/img-'));
    assert.equal(result.thumbnailUrl, extractedSrc);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('migrateEmbeddedBase64Media safely extracts base64, preserves all templates, runs VACUUM, and is idempotent', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-mig-test-'));
  const uploadsDir = path.join(tmpDir, 'uploads');
  const dbPath = path.join(tmpDir, 'test-canvas.db');
  fs.mkdirSync(uploadsDir, { recursive: true });

  const db = new Database(dbPath);
  try {
    db.exec(`
      CREATE TABLE templates (
        id TEXT PRIMARY KEY,
        api_name TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        settings TEXT NOT NULL DEFAULT '{}',
        elements TEXT NOT NULL DEFAULT '[]',
        thumbnail_url TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );
    `);

    // Create a large dummy PNG-like base64 payload (~120 KB) so VACUUM visibly reduces DB size
    const largeBuffer = Buffer.alloc(96 * 1024, 0x42);
    const largeDataUri = `data:image/png;base64,${largeBuffer.toString('base64')}`;

    db.prepare(
      'INSERT INTO templates (id, api_name, name, settings, elements, thumbnail_url) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      'tpl-1',
      'tpl-1',
      'Heavy Template',
      JSON.stringify({ canvasWidth: 1200, canvasHeight: 630, canvasPreset: 'custom' }),
      JSON.stringify([{ id: 'el-1', type: 'image', src: largeDataUri }]),
      TINY_PNG_DATA_URI
    );

    db.prepare(
      'INSERT INTO templates (id, api_name, name, settings, elements, thumbnail_url) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      'tpl-2',
      'tpl-2',
      'Already Clean Template',
      JSON.stringify({ canvasWidth: 1080, canvasHeight: 1080, canvasPreset: 'square' }),
      JSON.stringify([{ id: 'el-2', type: 'text', text: 'Keep me' }]),
      '/uploads/existing.png'
    );

    const report1 = migrateEmbeddedBase64Media(db, uploadsDir, dbPath);
    assert.equal(report1.errors.length, 0);
    assert.equal(report1.updatedTemplates, 1);
    assert.equal(report1.extractedFiles, 2);
    assert.equal(report1.vacuumed, true);
    assert.ok((report1.bytesAfter ?? 0) < (report1.bytesBefore ?? Infinity));

    // Verify zero templates were deleted
    const countRow = db.prepare('SELECT COUNT(*) as count FROM templates').get() as { count: number };
    assert.equal(countRow.count, 2);

    // Verify tpl-1 now points to /uploads/... files that exist on disk
    const row1 = db.prepare('SELECT thumbnail_url, elements FROM templates WHERE id = ?').get('tpl-1') as {
      thumbnail_url: string;
      elements: string;
    };
    assert.ok(row1.thumbnail_url.startsWith('/uploads/thumb-'));
    assert.equal(fs.existsSync(path.join(uploadsDir, path.basename(row1.thumbnail_url))), true);

    const elements1 = JSON.parse(row1.elements);
    assert.ok(elements1[0].src.startsWith('/uploads/img-'));
    assert.equal(fs.existsSync(path.join(uploadsDir, path.basename(elements1[0].src))), true);

    // Second run should be a fast no-op
    const report2 = migrateEmbeddedBase64Media(db, uploadsDir, dbPath);
    assert.equal(report2.scannedTemplates, 0);
    assert.equal(report2.updatedTemplates, 0);
    assert.equal(report2.vacuumed, false);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
