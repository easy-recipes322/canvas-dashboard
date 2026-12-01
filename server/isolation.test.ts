import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { initSchema } from './db/schema';
import { createApiApp } from './app';
import { signRenderJobToken } from './utils/auth';

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('multi-user workspace isolation, first-user legacy migration, and API key auth', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-isolation-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const uploadsDir = path.join(tmpDir, 'uploads');
  const rendersDir = path.join(tmpDir, 'renders');
  const db = new Database(dbPath);
  initSchema(db);

  // Seed legacy pre-multi-user records (user_id IS NULL) to verify zero data loss
  db.prepare(`
    INSERT INTO templates (id, name, api_name, settings, elements, thumbnail_url)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    'legacy-tpl-1',
    'Legacy Production Template',
    'legacy-prod',
    JSON.stringify({ apiName: 'legacy-prod', canvasWidth: 1200, canvasHeight: 630 }),
    JSON.stringify([]),
    '/uploads/legacy-thumb.png'
  );
  db.prepare(`
    INSERT INTO assets (id, type, name, filename, url, mime_type, size_bytes)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run('legacy-asset-1', 'image', 'legacy.png', 'legacy.png', '/uploads/legacy.png', 'image/png', 100);
  db.prepare(`
    INSERT INTO folders (id, name) VALUES (?, ?)
  `).run('legacy-folder-1', 'Legacy Folder');

  const app = createApiApp({ db, uploadsDir, rendersDir });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Unauthenticated access must be rejected with 401
    for (const ep of ['/api/templates', '/api/assets', '/api/folders', '/api/key', '/api/auth/me']) {
      const res = await fetch(`${baseUrl}${ep}`);
      assert.equal(res.status, 401, `${ep} must require authentication`);
    }
    const unauthRender = await fetch(`${baseUrl}/api/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ template: 'legacy-prod', sizes: [{ width: 400, height: 400 }] }),
    });
    assert.equal(unauthRender.status, 401);

    // 2. Status reports hasUsers=false before first registration
    const statusBefore = await fetch(`${baseUrl}/api/auth/status`);
    assert.equal(statusBefore.status, 200);
    const statusBeforeJson = (await statusBefore.json()) as { data: { hasUsers: boolean } };
    assert.equal(statusBeforeJson.data.hasUsers, false);

    // 3. Register User A — becomes admin and claims all legacy unowned data
    const regA = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'password1234' }),
    });
    assert.equal(regA.status, 201);
    const setCookieA = regA.headers.get('set-cookie') || '';
    assert.match(setCookieA, /HttpOnly/i);
    const regAJson = (await regA.json()) as {
      data: {
        user: { id: string; email: string; role: string; apiKey: string };
        token: string;
        claimed: { templates: number; assets: number; folders: number };
      };
    };
    const userA = regAJson.data.user;
    const tokenA = regAJson.data.token;
    assert.equal(userA.role, 'admin');
    assert.ok(userA.apiKey.startsWith('ck_'));
    assert.equal(regAJson.data.claimed.templates, 1);
    assert.equal(regAJson.data.claimed.assets, 1);
    assert.equal(regAJson.data.claimed.folders, 1);

    // 4. Register User B — becomes standard user with an empty isolated workspace
    const regB = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', password: 'password5678' }),
    });
    assert.equal(regB.status, 201);
    const regBJson = (await regB.json()) as {
      data: {
        user: { id: string; email: string; role: string; apiKey: string };
        token: string;
      };
    };
    const userB = regBJson.data.user;
    const tokenB = regBJson.data.token;
    assert.equal(userB.role, 'user');
    assert.ok(userB.apiKey.startsWith('ck_'));
    assert.notEqual(userA.apiKey, userB.apiKey);

    // 5. User A sees legacy template, asset, and folder; User B sees 0 of each
    const listA = (await (
      await fetch(`${baseUrl}/api/templates`, { headers: { Authorization: `Bearer ${tokenA}` } })
    ).json()) as { data: any[] };
    assert.equal(listA.data.length, 1);
    assert.equal(listA.data[0].id, 'legacy-tpl-1');

    const listB = (await (
      await fetch(`${baseUrl}/api/templates`, { headers: { Authorization: `Bearer ${tokenB}` } })
    ).json()) as { data: any[] };
    assert.equal(listB.data.length, 0);

    const assetsB = (await (
      await fetch(`${baseUrl}/api/assets`, { headers: { Authorization: `Bearer ${tokenB}` } })
    ).json()) as { data: any[] };
    assert.equal(assetsB.data.length, 0);

    const foldersB = (await (
      await fetch(`${baseUrl}/api/folders`, { headers: { Authorization: `Bearer ${tokenB}` } })
    ).json()) as { data: any[] };
    assert.equal(foldersB.data.length, 0);

    // 6. Cross-user access must return 403 Forbidden across all endpoints
    const getTplCross = await fetch(`${baseUrl}/api/templates/legacy-tpl-1`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(getTplCross.status, 403);

    const putTplCross = await fetch(`${baseUrl}/api/templates/legacy-tpl-1`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${tokenB}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hacked' }),
    });
    assert.equal(putTplCross.status, 403);

    const delTplCross = await fetch(`${baseUrl}/api/templates/legacy-tpl-1`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(delTplCross.status, 403);

    const byNameCross = await fetch(`${baseUrl}/api/templates/by-name/legacy-prod/elements`, {
      headers: { 'X-API-Key': userB.apiKey },
    });
    assert.equal(byNameCross.status, 403);

    const delAssetCross = await fetch(`${baseUrl}/api/assets/legacy-asset-1`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(delAssetCross.status, 403);

    const delFolderCross = await fetch(`${baseUrl}/api/folders/legacy-folder-1`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(delFolderCross.status, 403);

    // Cross-user render attempt (both X-API-Key and Authorization: Bearer <api_key>)
    const renderCross1 = await fetch(`${baseUrl}/api/render`, {
      method: 'POST',
      headers: { 'X-API-Key': userB.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ template: 'legacy-prod', sizes: [{ width: 400, height: 400 }] }),
    });
    assert.equal(renderCross1.status, 403);

    const renderCross2 = await fetch(`${baseUrl}/api/render`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${userB.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ templateId: 'legacy-tpl-1', sizes: [{ width: 400, height: 400 }] }),
    });
    assert.equal(renderCross2.status, 403);

    // 7. User A uploads a file -> stored inside uploads/<userA.id>/<uuid>.png
    const formA = new FormData();
    formA.append('file', new Blob([Buffer.from(TINY_PNG_BASE64, 'base64')], { type: 'image/png' }), 'avatar.png');
    formA.append('type', 'image');
    formA.append('folderId', 'legacy-folder-1');
    const uploadA = await fetch(`${baseUrl}/api/assets/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: formA,
    });
    assert.equal(uploadA.status, 201);
    const uploadAJson = (await uploadA.json()) as { data: { id: string; url: string; filename: string } };
    assert.ok(uploadAJson.data.url.startsWith(`/uploads/${userA.id}/`));
    assert.ok(fs.existsSync(path.join(uploadsDir, uploadAJson.data.filename)));

    // User B cannot upload into User A's folder
    const formCross = new FormData();
    formCross.append('file', new Blob([Buffer.from(TINY_PNG_BASE64, 'base64')], { type: 'image/png' }), 'x.png');
    formCross.append('type', 'image');
    formCross.append('folderId', 'legacy-folder-1');
    const uploadCross = await fetch(`${baseUrl}/api/assets/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: formCross,
    });
    assert.equal(uploadCross.status, 403);

    // 8. Render job endpoint: rejects unauth, rejects User B, accepts User A and signed renderToken
    db.prepare(`
      INSERT INTO render_jobs (id, user_id, template_id, request_body, status)
      VALUES (?, ?, ?, ?, 'processing')
    `).run('job-alice-1', userA.id, 'legacy-tpl-1', JSON.stringify({ sizes: [{ width: 400, height: 400 }] }));

    assert.equal((await fetch(`${baseUrl}/api/render-job/job-alice-1`)).status, 401);
    assert.equal(
      (await fetch(`${baseUrl}/api/render-job/job-alice-1`, { headers: { Authorization: `Bearer ${tokenB}` } })).status,
      403
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/render-job/job-alice-1`, { headers: { Authorization: `Bearer ${tokenA}` } })).status,
      200
    );
    const renderTok = signRenderJobToken('job-alice-1', userA.id);
    assert.equal(
      (await fetch(`${baseUrl}/api/render-job/job-alice-1?renderToken=${encodeURIComponent(renderTok)}`)).status,
      200
    );

    // 9. API key regeneration revokes old key and authorizes new key
    const oldKey = userA.apiKey;
    const keyCheckOld = await fetch(`${baseUrl}/api/templates`, {
      headers: { Authorization: `Bearer ${oldKey}` },
    });
    assert.equal(keyCheckOld.status, 200);

    const regenRes = await fetch(`${baseUrl}/api/auth/api-key/regenerate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(regenRes.status, 200);
    const regenJson = (await regenRes.json()) as { data: { apiKey: string } };
    const newKey = regenJson.data.apiKey;
    assert.ok(newKey.startsWith('ck_'));
    assert.notEqual(newKey, oldKey);

    assert.equal(
      (await fetch(`${baseUrl}/api/templates`, { headers: { 'X-API-Key': oldKey } })).status,
      401
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/templates`, { headers: { 'X-API-Key': newKey } })).status,
      200
    );
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
