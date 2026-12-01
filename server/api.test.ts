import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import path from 'path';
import { createApiApp } from './app';
import {
  DB_PATH,
  UPLOADS_DIR,
  normalizeAssetUrl,
  resolveServerDir,
  resolveServerPort,
} from './utils/paths';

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

test('API health, templates CRUD, uploads static serving on /uploads and /api/uploads, and 404 routes work cleanly', async () => {
  const app = createApiApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  let createdTemplateId: string | null = null;
  let uploadedAssetId: string | null = null;

  try {
    // 1. Health endpoint
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { status: string };
    assert.equal(healthJson.status, 'ok');

    // 2. API key endpoint
    const keyRes = await fetch(`${baseUrl}/api/key`);
    assert.equal(keyRes.status, 200);
    const keyJson = (await keyRes.json()) as { success: boolean; apiKey: string };
    assert.equal(keyJson.success, true);
    assert.ok(keyJson.apiKey.length > 0);

    // 3. Create template
    const createRes = await fetch(`${baseUrl}/api/templates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Unit Test Template' }),
    });
    assert.equal(createRes.status, 201);
    const createJson = (await createRes.json()) as { success: boolean; data: { id: string; name: string } };
    assert.equal(createJson.success, true);
    createdTemplateId = createJson.data.id;

    // 4. Upload a test PNG asset and verify relative URL + serving at /uploads AND /api/uploads
    const pngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64'
    );
    const form = new FormData();
    form.append('file', new Blob([pngBytes], { type: 'image/png' }), 'test-pixel.png');
    form.append('type', 'image');

    const uploadRes = await fetch(`${baseUrl}/api/assets/upload`, {
      method: 'POST',
      body: form,
    });
    assert.equal(uploadRes.status, 201);
    const uploadJson = (await uploadRes.json()) as {
      success: boolean;
      data: { id: string; url: string; filename: string };
    };
    assert.equal(uploadJson.success, true);
    assert.ok(uploadJson.data.url.startsWith('/uploads/'));
    assert.ok(!uploadJson.data.url.includes('localhost'));
    uploadedAssetId = uploadJson.data.id;

    // Verify served from /uploads/<filename>
    const staticRes1 = await fetch(`${baseUrl}${uploadJson.data.url}`);
    assert.equal(staticRes1.status, 200);
    assert.match(staticRes1.headers.get('content-type') || '', /image\/png/);

    // Verify also served from /api/uploads/<filename>
    const staticRes2 = await fetch(`${baseUrl}/api${uploadJson.data.url}`);
    assert.equal(staticRes2.status, 200);
    assert.match(staticRes2.headers.get('content-type') || '', /image\/png/);

    // Verify listed by GET /api/assets with relative URL
    const assetsRes = await fetch(`${baseUrl}/api/assets`);
    assert.equal(assetsRes.status, 200);
    const assetsJson = (await assetsRes.json()) as { success: boolean; data: Array<{ id: string; url: string }> };
    const listed = assetsJson.data.find((a) => a.id === uploadedAssetId);
    assert.ok(listed);
    assert.equal(listed.url, uploadJson.data.url);

    // 5. Unknown API route returns JSON 404
    const notFoundRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(notFoundRes.status, 404);
    const notFoundJson = (await notFoundRes.json()) as { success: boolean };
    assert.equal(notFoundJson.success, false);
  } finally {
    if (uploadedAssetId) {
      await fetch(`${baseUrl}/api/assets/${uploadedAssetId}`, { method: 'DELETE' });
    }
    if (createdTemplateId) {
      await fetch(`${baseUrl}/api/templates/${createdTemplateId}`, { method: 'DELETE' });
    }
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});
