import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import fs from 'fs';
import path from 'path';
import { createApiApp } from './app';
import {
  DB_PATH,
  UPLOADS_DIR,
  normalizeAssetUrl,
  resolveServerDir,
  resolveServerPort,
} from './utils/paths';

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('server path, port, and asset URL helpers resolve production VPS and dev layouts', () => {
  assert.equal(resolveServerDir('/var/www/app/server/utils'), '/var/www/app/server');
  assert.equal(resolveServerDir('/var/www/app/server/dist/utils'), '/var/www/app/server');
  assert.equal(path.basename(DB_PATH), 'canvas.db');
  assert.equal(path.basename(UPLOADS_DIR), 'uploads');

  assert.equal(resolveServerPort(['node', 'server/index.ts', '--port', '3000'], { PORT: '8080' }), 3000);
  assert.equal(resolveServerPort(['node', 'server/index.ts'], { NODE_ENV: 'production', PORT: '3001' }), 3001);
  assert.equal(resolveServerPort(['node', 'server/index.ts'], { PORT: '3001' }), 3001);
  assert.equal(resolveServerPort(['node', 'server/index.ts'], { PORT: '8080', DISABLE_HMR: 'true' }), 3000);

  assert.equal(normalizeAssetUrl('http://localhost:3001/uploads/a.png'), '/uploads/a.png');
  assert.equal(normalizeAssetUrl('http://localhost:3000/uploads/f.ttf'), '/uploads/f.ttf');
  assert.equal(normalizeAssetUrl('uploads/b.png'), '/uploads/b.png');
  assert.equal(normalizeAssetUrl('', 'fallback.woff2'), '/uploads/fallback.woff2');
  assert.equal(normalizeAssetUrl('/uploads/existing.png'), '/uploads/existing.png');
});

test('lightweight template list, base64 extraction on save, and Cache-Control on /uploads work cleanly', async () => {
  const app = createApiApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  let createdTemplateId: string | null = null;
  let uploadedAssetId: string | null = null;
  const extractedUploadPaths: string[] = [];

  try {
    // 1. Health & key endpoints
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);

    const keyRes = await fetch(`${baseUrl}/api/key`);
    assert.equal(keyRes.status, 200);
    const keyJson = (await keyRes.json()) as { success: boolean; apiKey: string };
    assert.equal(keyJson.success, true);
    assert.ok(keyJson.apiKey.length > 0);

    // 2. Create template
    const createRes = await fetch(`${baseUrl}/api/templates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Unit Test Lightweight Template' }),
    });
    assert.equal(createRes.status, 201);
    const createJson = (await createRes.json()) as { success: boolean; data: { id: string } };
    createdTemplateId = createJson.data.id;

    // 3. Save template with a base64 image element — must extract to /uploads/... and never keep data: URI
    const updateRes = await fetch(`${baseUrl}/api/templates/${createdTemplateId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        elements: [
          {
            id: 'img-1',
            apiName: 'image1',
            type: 'image',
            name: 'Image 1',
            src: `data:image/png;base64,${TINY_PNG_BASE64}`,
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            rotation: 0,
            opacity: 1,
            locked: false,
            visible: true,
          },
        ],
      }),
    });
    assert.equal(updateRes.status, 200);
    const updateJson = (await updateRes.json()) as {
      success: boolean;
      data: { thumbnailUrl: string; elements: Array<{ src: string }> };
    };
    assert.ok(updateJson.data.elements[0].src.startsWith('/uploads/img-'));
    assert.equal(updateJson.data.thumbnailUrl, updateJson.data.elements[0].src);
    extractedUploadPaths.push(path.join(UPLOADS_DIR, path.basename(updateJson.data.elements[0].src)));

    // 4. GET /api/templates must exclude heavy `elements` while providing summary fields & thumbnail
    const listRes = await fetch(`${baseUrl}/api/templates`);
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as { success: boolean; data: Array<Record<string, any>> };
    const summary = listJson.data.find((t) => t.id === createdTemplateId);
    assert.ok(summary);
    assert.equal('elements' in summary, false, 'GET /api/templates must not include elements');
    assert.equal(summary.width, 1920);
    assert.equal(summary.height, 1080);
    assert.equal(summary.thumbnail, updateJson.data.thumbnailUrl);
    assert.equal(summary.thumbnailUrl, updateJson.data.thumbnailUrl);

    // 5. GET /api/templates/:id returns full elements
    const detailRes = await fetch(`${baseUrl}/api/templates/${createdTemplateId}`);
    assert.equal(detailRes.status, 200);
    const detailJson = (await detailRes.json()) as { success: boolean; data: { elements: any[] } };
    assert.equal(detailJson.data.elements.length, 1);
    assert.equal(detailJson.data.elements[0].src, updateJson.data.thumbnailUrl);

    // 6. Verify extracted file is served on /uploads AND /api/uploads with immutable Cache-Control
    const staticRes1 = await fetch(`${baseUrl}${updateJson.data.thumbnailUrl}`);
    assert.equal(staticRes1.status, 200);
    assert.match(staticRes1.headers.get('content-type') || '', /image\/png/);
    assert.match(staticRes1.headers.get('cache-control') || '', /public.*max-age=2592000.*immutable/);

    const staticRes2 = await fetch(`${baseUrl}/api${updateJson.data.thumbnailUrl}`);
    assert.equal(staticRes2.status, 200);
    assert.match(staticRes2.headers.get('cache-control') || '', /public.*max-age=2592000.*immutable/);

    // 7. Multipart asset upload also returns relative /uploads URL
    const form = new FormData();
    form.append('file', new Blob([Buffer.from(TINY_PNG_BASE64, 'base64')], { type: 'image/png' }), 'test-pixel.png');
    form.append('type', 'image');
    const uploadRes = await fetch(`${baseUrl}/api/assets/upload`, { method: 'POST', body: form });
    assert.equal(uploadRes.status, 201);
    const uploadJson = (await uploadRes.json()) as { success: boolean; data: { id: string; url: string } };
    assert.ok(uploadJson.data.url.startsWith('/uploads/'));
    uploadedAssetId = uploadJson.data.id;

    // 8. Unknown API route returns JSON 404
    const notFoundRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(notFoundRes.status, 404);
  } finally {
    if (uploadedAssetId) {
      await fetch(`${baseUrl}/api/assets/${uploadedAssetId}`, { method: 'DELETE' });
    }
    if (createdTemplateId) {
      await fetch(`${baseUrl}/api/templates/${createdTemplateId}`, { method: 'DELETE' });
    }
    for (const filePath of extractedUploadPaths) {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});
