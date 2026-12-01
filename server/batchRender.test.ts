import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { initSchema } from './db/schema';
import { configureSqlitePragmas } from './db/connection';
import { createApiApp } from './app';
import { RenderQueue } from './utils/renderQueue';
import {
  normalizeBatchItemToElements,
  parseRenderFormat,
  type RenderExecutor,
} from './routes/render';
import {
  sendBatchWebhook,
  validateWebhookUrl,
  type BatchWebhookPayload,
} from './utils/webhook';

test('validateWebhookUrl blocks private, loopback, metadata, and non-HTTP URLs while allowing public URLs', () => {
  assert.equal(validateWebhookUrl('https://hooks.example.com/canvas').valid, true);
  assert.equal(validateWebhookUrl('http://api.partner.io/webhook').valid, true);

  for (const unsafe of [
    'http://localhost:3000/hook',
    'http://127.0.0.1/hook',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/internal',
    'http://172.16.0.1/internal',
    'http://192.168.1.10/admin',
    'http://[::1]/hook',
    'http://[::ffff:127.0.0.1]/hook',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:pass@example.com/hook',
    'not-a-url',
  ]) {
    const res = validateWebhookUrl(unsafe);
    assert.equal(res.valid, false, `Expected ${unsafe} to be rejected`);
  }
});

test('sendBatchWebhook enforces timeout without throwing or blocking', async () => {
  const payload: BatchWebhookPayload = {
    event: 'render.batch.finished',
    batchId: 'b-timeout',
    templateId: 't-1',
    status: 'completed',
    total: 1,
    completed: 1,
    failed: 0,
    imageUrls: ['/renders/u1/img.png'],
    items: [{ index: 0, status: 'completed', imageUrl: '/renders/u1/img.png', error: null }],
    completedAt: new Date().toISOString(),
  };

  let aborted = false;
  const hangingFetch = ((_url: any, init: any) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        aborted = true;
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    })) as unknown as typeof fetch;

  await sendBatchWebhook('https://hooks.example.com/slow', payload, {
    timeoutMs: 40,
    skipDnsCheck: true,
    fetchImpl: hangingFetch,
  });
  assert.equal(aborted, true, 'Slow webhook should be aborted when timeout elapses');
});

test('normalizeBatchItemToElements and parseRenderFormat handle shorthand and object overrides', () => {
  assert.equal(parseRenderFormat(undefined), 'png');
  assert.equal(parseRenderFormat('JPEG'), 'jpeg');
  assert.equal(parseRenderFormat('webp'), 'webp');
  assert.equal(parseRenderFormat('gif'), null);

  const templateElements = [
    { apiName: 'headline', type: 'text' },
    { apiName: 'avatar', type: 'image' },
    { apiName: 'accent', type: 'rectangle' },
  ];

  const mapped = normalizeBatchItemToElements(
    {
      headline: 'Sale Today',
      avatar: 'https://cdn.example.com/pic.jpg',
      accent: '#16A34A',
      width: 1080,
      height: 1080,
    },
    templateElements
  );

  assert.deepEqual(mapped, {
    headline: { text: 'Sale Today' },
    avatar: { url: 'https://cdn.example.com/pic.jpg' },
    accent: { fillColor: '#16A34A', rectFillColor: '#16A34A' },
  });
});

test('POST /api/render/batch and GET /api/render/batch/:batchId handle multi-user isolation, partial failures, concurrency, and webhook delivery', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-batch-test-'));
  const db = new Database(path.join(tmpDir, 'test.db'));
  configureSqlitePragmas(db);
  initSchema(db);
  const uploadsDir = path.join(tmpDir, 'uploads');
  const rendersDir = path.join(tmpDir, 'renders');

  let active = 0;
  let peakActive = 0;
  const mockExecutor: RenderExecutor = async ({ jobId, userId, sizes, format = 'png' }) => {
    active += 1;
    peakActive = Math.max(peakActive, active);
    await new Promise((r) => setTimeout(r, 20));
    active -= 1;

    const headlineText = sizes[0]?.elements?.headline?.text;
    if (headlineText === 'FAIL_ME') {
      throw new Error('Simulated item render failure');
    }

    const w = Number(sizes[0]?.width) || 1920;
    const h = Number(sizes[0]?.height) || 1080;
    return [
      {
        size: { width: w, height: h },
        success: true,
        url: `/renders/${userId}/${jobId}_${w}x${h}.${format}`,
        warnings: [],
      },
    ];
  };

  const deliveredWebhooks: Array<{ url: string; payload: BatchWebhookPayload }> = [];
  const app = createApiApp({
    db,
    uploadsDir,
    rendersDir,
    renderQueue: new RenderQueue({ concurrency: 2, maxQueued: 200 }),
    renderExecutor: mockExecutor,
    renderRateLimit: { maxRequests: 10, windowMs: 60_000 },
    webhookSender: async (url, payload) => {
      deliveredWebhooks.push({ url, payload });
    },
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Register User A & User B
    const regA = (await (
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'batch-a@example.com', password: 'password1234' }),
      })
    ).json()) as { data: { user: { id: string; apiKey: string } } };

    const regB = (await (
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'batch-b@example.com', password: 'password5678' }),
      })
    ).json()) as { data: { user: { id: string; apiKey: string } } };

    const keyA = regA.data.user.apiKey;
    const keyB = regB.data.user.apiKey;

    // Create template for User A with a text element
    const tplA = (await (
      await fetch(`${baseUrl}/api/templates`, {
        method: 'POST',
        headers: { 'X-API-Key': keyA, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Promo Card',
          elements: [
            {
              id: 'el-1',
              apiName: 'headline',
              type: 'text',
              name: 'Headline',
              text: 'Default',
            },
          ],
        }),
      })
    ).json()) as { data: { id: string } };

    // 1. Validation checks
    // > 50 items -> 400 Bad Request
    const tooManyRes = await fetch(`${baseUrl}/api/render/batch`, {
      method: 'POST',
      headers: { 'X-API-Key': keyA, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateId: tplA.data.id,
        items: Array.from({ length: 51 }, (_, i) => ({ headline: `Item ${i}` })),
      }),
    });
    assert.equal(tooManyRes.status, 400);

    // Invalid format -> 400
    const badFormatRes = await fetch(`${baseUrl}/api/render/batch`, {
      method: 'POST',
      headers: { 'X-API-Key': keyA, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateId: tplA.data.id,
        format: 'bmp',
        items: [{ headline: 'One' }],
      }),
    });
    assert.equal(badFormatRes.status, 400);

    // Private/loopback webhookUrl -> 400
    const unsafeHookRes = await fetch(`${baseUrl}/api/render/batch`, {
      method: 'POST',
      headers: { 'X-API-Key': keyA, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateId: tplA.data.id,
        webhookUrl: 'http://127.0.0.1:8080/secret',
        items: [{ headline: 'One' }],
      }),
    });
    assert.equal(unsafeHookRes.status, 400);

    // Cross-user submission on User A's template -> 403
    const crossSubmitRes = await fetch(`${baseUrl}/api/render/batch`, {
      method: 'POST',
      headers: { 'X-API-Key': keyB, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateId: tplA.data.id,
        items: [{ headline: 'Unauthorized' }],
      }),
    });
    assert.equal(crossSubmitRes.status, 403);

    // 2. Partial failure batch with webhook + webp format + concurrency cap
    const batchRes = await fetch(`${baseUrl}/api/render/batch`, {
      method: 'POST',
      headers: { 'X-API-Key': keyA, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateId: tplA.data.id,
        format: 'webp',
        webhookUrl: 'https://hooks.example.com/batch-done',
        items: [
          { headline: 'First OK' },
          { headline: 'FAIL_ME' },
          { headline: 'Third OK' },
          { headline: 'Fourth OK' },
          { headline: 'Fifth OK' },
        ],
      }),
    });
    assert.equal(batchRes.status, 202);
    const batchJson = (await batchRes.json()) as {
      batchId: string;
      status: string;
      total: number;
      statusUrl: string;
    };
    assert.equal(batchJson.status, 'queued');
    assert.equal(batchJson.total, 5);
    assert.equal(batchJson.statusUrl, `/api/render/batch/${batchJson.batchId}`);

    // User B polling User A's batch MUST return 404 Not Found
    const crossPoll = await fetch(`${baseUrl}${batchJson.statusUrl}`, {
      headers: { 'X-API-Key': keyB },
    });
    assert.equal(crossPoll.status, 404);

    // Poll repeatedly (more than the 10-req POST rate limit) to verify GET polling isn't throttled
    let statusBody: any = null;
    for (let attempt = 0; attempt < 30; attempt++) {
      const pollRes = await fetch(`${baseUrl}${batchJson.statusUrl}`, {
        headers: { 'X-API-Key': keyA },
      });
      assert.equal(pollRes.status, 200);
      statusBody = await pollRes.json();
      if (['completed', 'partial', 'failed'].includes(statusBody.status)) {
        break;
      }
      await new Promise((r) => setTimeout(r, 20));
    }

    assert.equal(statusBody.status, 'partial');
    assert.equal(statusBody.total, 5);
    assert.equal(statusBody.completed, 4);
    assert.equal(statusBody.failed, 1);
    assert.equal(statusBody.imageUrls.length, 4);
    assert.equal(statusBody.items.length, 5);
    assert.equal(statusBody.items[0].status, 'completed');
    assert.ok(statusBody.items[0].imageUrl.endsWith('.webp'));
    assert.equal(statusBody.items[1].status, 'failed');
    assert.equal(statusBody.items[1].imageUrl, null);
    assert.match(statusBody.items[1].error, /Simulated item render failure/);
    assert.ok(peakActive <= 2, `Peak concurrent renders (${peakActive}) must respect concurrency=2`);

    // Webhook must fire strictly once with final summary and imageUrls
    assert.equal(deliveredWebhooks.length, 1);
    assert.equal(deliveredWebhooks[0].url, 'https://hooks.example.com/batch-done');
    assert.equal(deliveredWebhooks[0].payload.status, 'partial');
    assert.equal(deliveredWebhooks[0].payload.completed, 4);
    assert.equal(deliveredWebhooks[0].payload.failed, 1);
    assert.equal(deliveredWebhooks[0].payload.imageUrls.length, 4);

    // 3. All-failed batch -> status = 'failed'
    const allFailRes = await fetch(`${baseUrl}/api/render/batch`, {
      method: 'POST',
      headers: { 'X-API-Key': keyA, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateId: tplA.data.id,
        items: [{ headline: 'FAIL_ME' }, { headline: 'FAIL_ME' }],
      }),
    });
    assert.equal(allFailRes.status, 202);
    const allFailJson = (await allFailRes.json()) as { statusUrl: string };
    let failStatus: any = null;
    for (let i = 0; i < 20; i++) {
      const r = await fetch(`${baseUrl}${allFailJson.statusUrl}`, { headers: { 'X-API-Key': keyA } });
      failStatus = await r.json();
      if (failStatus.status === 'failed') break;
      await new Promise((res) => setTimeout(res, 20));
    }
    assert.equal(failStatus.status, 'failed');
    assert.equal(failStatus.completed, 0);
    assert.equal(failStatus.failed, 2);

    // 4. All-succeeded batch -> status = 'completed'
    const allOkRes = await fetch(`${baseUrl}/api/render/batch`, {
      method: 'POST',
      headers: { 'X-API-Key': keyA, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        templateId: tplA.data.id,
        format: 'jpeg',
        items: [{ headline: 'A' }, { headline: 'B' }],
      }),
    });
    assert.equal(allOkRes.status, 202);
    const allOkJson = (await allOkRes.json()) as { statusUrl: string };
    let okStatus: any = null;
    for (let i = 0; i < 20; i++) {
      const r = await fetch(`${baseUrl}${allOkJson.statusUrl}`, { headers: { 'X-API-Key': keyA } });
      okStatus = await r.json();
      if (okStatus.status === 'completed') break;
      await new Promise((res) => setTimeout(res, 20));
    }
    assert.equal(okStatus.status, 'completed');
    assert.equal(okStatus.completed, 2);
    assert.equal(okStatus.failed, 0);
    assert.ok(okStatus.items[0].imageUrl.endsWith('.jpeg'));
  } finally {
    await new Promise((r) => setTimeout(r, 80));
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('POST /api/render/batch supports template name scoped to user, batch/item sizes arrays, and nested elements items', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-batch-compat-'));
  const db = new Database(path.join(tmpDir, 'test.db'));
  configureSqlitePragmas(db);
  initSchema(db);
  const uploadsDir = path.join(tmpDir, 'uploads');
  const rendersDir = path.join(tmpDir, 'renders');

  const capturedCalls: Array<{
    userId: string;
    sizes: Array<{ width?: number; height?: number; elements?: Record<string, any> }>;
  }> = [];

  const mockExecutor: RenderExecutor = async ({ jobId, userId, sizes, format = 'png' }) => {
    capturedCalls.push({ userId, sizes });
    return sizes.map((s) => {
      const w = Number(s.width) || 1920;
      const h = Number(s.height) || 1080;
      return {
        size: { width: w, height: h },
        success: true,
        url: `/renders/${userId}/${jobId}_${w}x${h}.${format}`,
        warnings: [],
      };
    });
  };

  const app = createApiApp({
    db,
    uploadsDir,
    rendersDir,
    renderQueue: new RenderQueue({ concurrency: 3, maxQueued: 200 }),
    renderExecutor: mockExecutor,
    renderRateLimit: { maxRequests: 20, windowMs: 60_000 },
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const regA = (await (
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'compat-a@example.com', password: 'password1234' }),
      })
    ).json()) as { data: { user: { id: string; apiKey: string } } };

    const regB = (await (
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'compat-b@example.com', password: 'password5678' }),
      })
    ).json()) as { data: { user: { id: string; apiKey: string } } };

    const keyA = regA.data.user.apiKey;
    const keyB = regB.data.user.apiKey;

    // Both User A and User B create a template with the exact same display name "Story Card"
    const tplA = (await (
      await fetch(`${baseUrl}/api/templates`, {
        method: 'POST',
        headers: { 'X-API-Key': keyA, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Story Card',
          elements: [
            { id: 'e1', apiName: 'title', type: 'text', name: 'Title', text: 'Default' },
            { id: 'e2', apiName: 'image1', type: 'image', name: 'Image 1', src: '' },
          ],
        }),
      })
    ).json()) as { data: { id: string } };

    const tplB = (await (
      await fetch(`${baseUrl}/api/templates`, {
        method: 'POST',
        headers: { 'X-API-Key': keyB, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Story Card',
          elements: [
            { id: 'e1', apiName: 'title', type: 'text', name: 'Title', text: 'B Default' },
            { id: 'e2', apiName: 'image1', type: 'image', name: 'Image 1', src: '' },
          ],
        }),
      })
    ).json()) as { data: { id: string } };

    // 1. User B passes `template: "Story Card"` -> resolves strictly to User B's template, NOT User A's
    const batchBRes = await fetch(`${baseUrl}/api/render/batch`, {
      method: 'POST',
      headers: { 'X-API-Key': keyB, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        template: 'Story Card',
        sizes: [{ width: 800, height: 1920 }],
        items: [
          {
            elements: {
              image1: { url: 'https://cdn.example.com/1.jpg' },
              title: { text: 'Nested Style' },
            },
          },
          {
            image1: 'https://cdn.example.com/2.jpg',
            title: 'Flat Style',
            sizes: [
              { width: 1080, height: 1080 },
              { width: 1200, height: 630 },
            ],
          },
        ],
      }),
    });
    assert.equal(batchBRes.status, 202);
    const batchBJson = (await batchBRes.json()) as { batchId: string; statusUrl: string };

    let statusB: any = null;
    for (let i = 0; i < 20; i++) {
      const r = await fetch(`${baseUrl}${batchBJson.statusUrl}`, { headers: { 'X-API-Key': keyB } });
      statusB = await r.json();
      if (statusB.status === 'completed') break;
      await new Promise((res) => setTimeout(res, 20));
    }

    assert.equal(statusB.status, 'completed');
    assert.equal(statusB.templateId, tplB.data.id, 'Must resolve to User B own template');
    assert.notEqual(statusB.templateId, tplA.data.id);
    // Item 0 used batch-level 800x1920; Item 1 overrode with 2 item-level sizes (1080x1080 + 1200x630)
    assert.equal(statusB.items[0].imageUrl.includes('_800x1920.png'), true);
    assert.equal(statusB.items[0].imageUrls.length, 1);
    assert.equal(statusB.items[1].imageUrls.length, 2);
    assert.equal(statusB.items[1].imageUrls[0].includes('_1080x1080.png'), true);
    assert.equal(statusB.items[1].imageUrls[1].includes('_1200x630.png'), true);
    assert.equal(statusB.imageUrls.length, 3);

    // Verify elements were properly parsed for both nested and flat items
    const nestedCall = capturedCalls.find((c) => c.sizes[0]?.width === 800);
    const flatCall = capturedCalls.find((c) => c.sizes[0]?.width === 1080);
    assert.deepEqual(nestedCall?.sizes[0]?.elements, {
      image1: { url: 'https://cdn.example.com/1.jpg' },
      title: { text: 'Nested Style' },
    });
    assert.deepEqual(flatCall?.sizes[0]?.elements, {
      image1: { url: 'https://cdn.example.com/2.jpg' },
      title: { text: 'Flat Style' },
    });

    // 2. Empty sizes array -> 400 Bad Request
    const badSizes = await fetch(`${baseUrl}/api/render/batch`, {
      method: 'POST',
      headers: { 'X-API-Key': keyA, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        template: 'Story Card',
        sizes: [],
        items: [{ title: 'Oops' }],
      }),
    });
    assert.equal(badSizes.status, 400);
  } finally {
    await new Promise((r) => setTimeout(r, 60));
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
