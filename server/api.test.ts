import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApiApp } from './index';

test('API health, templates CRUD, and 404 routes work cleanly', async () => {
  const app = createApiApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  let createdId: string | null = null;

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
    assert.equal(createJson.data.name, 'Unit Test Template');
    createdId = createJson.data.id;

    // 4. List templates includes created template
    const listRes = await fetch(`${baseUrl}/api/templates`);
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as { success: boolean; data: Array<{ id: string }> };
    assert.equal(listJson.success, true);
    assert.ok(listJson.data.some((t) => t.id === createdId));

    // 5. Update template
    const updateRes = await fetch(`${baseUrl}/api/templates/${createdId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Unit Test Template Updated' }),
    });
    assert.equal(updateRes.status, 200);
    const updateJson = (await updateRes.json()) as { success: boolean; data: { name: string } };
    assert.equal(updateJson.data.name, 'Unit Test Template Updated');

    // 6. Unknown API route returns JSON 404
    const notFoundRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(notFoundRes.status, 404);
    const notFoundJson = (await notFoundRes.json()) as { success: boolean };
    assert.equal(notFoundJson.success, false);
  } finally {
    if (createdId) {
      await fetch(`${baseUrl}/api/templates/${createdId}`, { method: 'DELETE' });
    }
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});
