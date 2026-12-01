import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { AddressInfo } from 'node:net';
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Browser } from 'puppeteer';
import { initSchema } from './db/schema';
import { configureSqlitePragmas } from './db/connection';
import { createApiApp } from './app';
import { RenderQueue, QueueFullError, parseRenderConcurrency } from './utils/renderQueue';
import { BrowserManager } from './utils/browserManager';
import { cleanupOldRenders, DEFAULT_RENDER_MAX_AGE_MS } from './utils/renderCleanup';
import type { RenderExecutor } from './routes/render';

test('RenderQueue handles 100 concurrent tasks at fixed concurrency=3 and isolates errors', async () => {
  assert.equal(parseRenderConcurrency(undefined), 3);
  assert.equal(parseRenderConcurrency('0'), 3);
  assert.equal(parseRenderConcurrency('6'), 6);
  assert.equal(parseRenderConcurrency('999'), 32);

  const queue = new RenderQueue({ concurrency: 3, maxQueued: 200 });
  let active = 0;
  let maxActive = 0;
  let completed = 0;

  const promises = Array.from({ length: 100 }, (_, i) =>
    queue.enqueue(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 3));
      active -= 1;
      if (i === 17) {
        throw new Error('simulated single job error');
      }
      completed += 1;
      return i;
    })
  );

  const settled = await Promise.allSettled(promises);
  assert.equal(maxActive, 3, 'Never exceed RENDER_CONCURRENCY=3 even with 100 simultaneous jobs');
  assert.equal(completed, 99);
  assert.equal(settled[17].status, 'rejected');
  assert.equal(queue.getStats().active, 0);
  assert.equal(queue.getStats().queued, 0);

  // Queue capacity guard rejects overflow cleanly
  const tinyQueue = new RenderQueue({ concurrency: 1, maxQueued: 1 });
  let releaseFirst!: () => void;
  const p1 = tinyQueue.enqueue(() => new Promise<void>((r) => { releaseFirst = r; }));
  const p2 = tinyQueue.enqueue(async () => 'second');
  await assert.rejects(() => tinyQueue.enqueue(async () => 'overflow'), QueueFullError);
  releaseFirst();
  await Promise.all([p1, p2]);
});

test('BrowserManager shares one browser across concurrent calls, relaunches on disconnect, and closes isolated pages', async () => {
  let launchCount = 0;
  let closedPages = 0;
  let closedContexts = 0;

  class FakeBrowser extends EventEmitter {
    connected = true;
    async createBrowserContext() {
      return {
        newPage: async () => ({
          close: async () => {
            closedPages += 1;
          },
        }),
        close: async () => {
          closedContexts += 1;
        },
      };
    }
    async close() {
      this.connected = false;
      this.emit('disconnected');
    }
  }

  let latestBrowser: FakeBrowser | null = null;
  const manager = new BrowserManager({
    launcher: async () => {
      launchCount += 1;
      await new Promise((r) => setTimeout(r, 15));
      latestBrowser = new FakeBrowser();
      return latestBrowser as unknown as Browser;
    },
  });

  // 20 simultaneous callers must trigger only ONE launch
  const instances = await Promise.all(Array.from({ length: 20 }, () => manager.getBrowser()));
  assert.equal(launchCount, 1);
  assert.ok(instances.every((b) => b === instances[0]));

  // Isolated page cleans up even if render callback throws
  await assert.rejects(
    () =>
      manager.withIsolatedPage(async () => {
        throw new Error('render boom');
      }),
    /render boom/
  );
  assert.equal(closedPages, 1);
  assert.equal(closedContexts, 1);

  // Simulate Chromium crash/disconnect -> next call must auto-relaunch
  latestBrowser!.connected = false;
  latestBrowser!.emit('disconnected');

  const relaunched = await manager.getBrowser();
  assert.equal(launchCount, 2);
  assert.notEqual(relaunched, instances[0]);

  await manager.close();
});

test('SQLite connection configures WAL journal mode and 10000ms busy_timeout', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-sqlite-pragma-'));
  const dbPath = path.join(tmpDir, 'pragma-test.db');
  const db = new Database(dbPath);
  try {
    configureSqlitePragmas(db);
    const journalMode = db.pragma('journal_mode', { simple: true });
    const busyTimeout = db.pragma('busy_timeout', { simple: true });
    assert.equal(String(journalMode).toLowerCase(), 'wal');
    assert.equal(Number(busyTimeout), 10000);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('cleanupOldRenders deletes files older than 24h, preserves fresh renders, and prunes empty user dirs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-cleanup-'));
  try {
    const userADir = path.join(tmpDir, 'user-a');
    const userBDir = path.join(tmpDir, 'user-b');
    fs.mkdirSync(userADir, { recursive: true });
    fs.mkdirSync(userBDir, { recursive: true });

    const oldA = path.join(userADir, 'old-25h.png');
    const freshA = path.join(userADir, 'fresh-2h.png');
    const oldB = path.join(userBDir, 'ancient-48h.png');
    const oldRoot = path.join(tmpDir, 'root-30h.png');

    fs.writeFileSync(oldA, Buffer.alloc(1024));
    fs.writeFileSync(freshA, Buffer.alloc(512));
    fs.writeFileSync(oldB, Buffer.alloc(2048));
    fs.writeFileSync(oldRoot, Buffer.alloc(256));

    const nowMs = Date.now();
    const setAgeHours = (filePath: string, hours: number) => {
      const t = new Date(nowMs - hours * 60 * 60 * 1000);
      fs.utimesSync(filePath, t, t);
    };

    setAgeHours(oldA, 25);
    setAgeHours(freshA, 2);
    setAgeHours(oldB, 48);
    setAgeHours(oldRoot, 30);

    const summary = cleanupOldRenders(tmpDir, DEFAULT_RENDER_MAX_AGE_MS, nowMs);
    assert.equal(summary.deletedFiles, 3);
    assert.equal(summary.deletedDirs, 1);
    assert.equal(summary.freedBytes, 1024 + 2048 + 256);
    assert.equal(summary.errors.length, 0);

    assert.equal(fs.existsSync(oldA), false);
    assert.equal(fs.existsSync(oldB), false);
    assert.equal(fs.existsSync(oldRoot), false);
    assert.equal(fs.existsSync(freshA), true, 'Fresh render must be preserved');
    assert.equal(fs.existsSync(userBDir), false, 'Empty user subdir should be removed');
    assert.equal(fs.existsSync(tmpDir), true, 'Root renders dir must remain');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('POST /api/render supports async job polling, backward-compatible sync mode, concurrency cap, and per-user 429 rate limiting', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-render-hardening-'));
  const db = new Database(path.join(tmpDir, 'test.db'));
  configureSqlitePragmas(db);
  initSchema(db);
  const uploadsDir = path.join(tmpDir, 'uploads');
  const rendersDir = path.join(tmpDir, 'renders');

  let activeRenders = 0;
  let peakRenders = 0;
  const mockExecutor: RenderExecutor = async ({ jobId, userId, sizes }) => {
    activeRenders += 1;
    peakRenders = Math.max(peakRenders, activeRenders);
    await new Promise((r) => setTimeout(r, 25));
    activeRenders -= 1;
    return sizes.map((s) => {
      const w = Number(s.width) || 1920;
      const h = Number(s.height) || 1080;
      return {
        size: { width: w, height: h },
        success: true,
        url: `/renders/${userId}/${jobId}_${w}x${h}.png`,
        warnings: [],
      };
    });
  };

  let fakeNow = 1_700_000_000_000;
  const app = createApiApp({
    db,
    uploadsDir,
    rendersDir,
    renderQueue: new RenderQueue({ concurrency: 3, maxQueued: 200 }),
    renderExecutor: mockExecutor,
    renderRateLimit: { maxRequests: 20, windowMs: 60_000, now: () => fakeNow },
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
        body: JSON.stringify({ email: 'render-a@example.com', password: 'password1234' }),
      })
    ).json()) as { data: { user: { id: string; apiKey: string } } };
    const regB = (await (
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'render-b@example.com', password: 'password5678' }),
      })
    ).json()) as { data: { user: { id: string; apiKey: string } } };

    const keyA = regA.data.user.apiKey;
    const keyB = regB.data.user.apiKey;

    // Create templates for User A and User B
    const tplA = (await (
      await fetch(`${baseUrl}/api/templates`, {
        method: 'POST',
        headers: { 'X-API-Key': keyA, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Banner A' }),
      })
    ).json()) as { data: { id: string; apiName: string } };

    const tplB = (await (
      await fetch(`${baseUrl}/api/templates`, {
        method: 'POST',
        headers: { 'X-API-Key': keyB, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Banner B' }),
      })
    ).json()) as { data: { id: string; apiName: string } };

    // 1. Async mode: returns 202 immediately with jobId, then completes in background
    const asyncRes = await fetch(`${baseUrl}/api/render`, {
      method: 'POST',
      headers: { 'X-API-Key': keyA, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        template: tplA.data.apiName,
        async: true,
        sizes: [{ width: 1200, height: 630 }],
      }),
    });
    assert.equal(asyncRes.status, 202);
    const asyncJson = (await asyncRes.json()) as {
      success: boolean;
      status: string;
      jobId: string;
      pollUrl: string;
    };
    assert.equal(asyncJson.success, true);
    assert.equal(asyncJson.status, 'pending');
    assert.ok(asyncJson.jobId);
    assert.equal(asyncJson.pollUrl, `/api/render-job/${asyncJson.jobId}`);

    // User B cannot poll User A's job
    const crossPoll = await fetch(`${baseUrl}${asyncJson.pollUrl}`, {
      headers: { 'X-API-Key': keyB },
    });
    assert.equal(crossPoll.status, 403);

    // Poll until completed
    let pollJson: any = null;
    for (let attempt = 0; attempt < 20; attempt++) {
      const r = await fetch(`${baseUrl}${asyncJson.pollUrl}`, {
        headers: { 'X-API-Key': keyA },
      });
      assert.equal(r.status, 200);
      pollJson = await r.json();
      if (pollJson.status === 'completed') break;
      await new Promise((res) => setTimeout(res, 20));
    }
    assert.equal(pollJson.status, 'completed');
    assert.equal(pollJson.url, `/renders/${regA.data.user.id}/${asyncJson.jobId}_1200x630.png`);
    assert.equal(pollJson.sizes.length, 1);

    // 2. Sync mode (backward-compatible) + concurrency cap check across 10 simultaneous calls
    const syncResponses = await Promise.all(
      Array.from({ length: 10 }, () =>
        fetch(`${baseUrl}/api/render`, {
          method: 'POST',
          headers: { 'X-API-Key': keyA, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            template: tplA.data.apiName,
            sizes: [{ width: 800, height: 600 }],
          }),
        })
      )
    );
    for (const r of syncResponses) {
      assert.equal(r.status, 200);
      const body = (await r.json()) as { success: boolean; sizes: Array<{ url: string }> };
      assert.equal(body.success, true);
      assert.ok(body.sizes[0].url.includes('_800x600.png'));
    }
    assert.ok(peakRenders <= 3, `Peak concurrent renders (${peakRenders}) must not exceed 3`);

    // 3. Per-user rate limit: User A has used 11 requests (1 async + 10 sync); send 9 more -> 20 total
    for (let i = 0; i < 9; i++) {
      const r = await fetch(`${baseUrl}/api/render`, {
        method: 'POST',
        headers: { 'X-API-Key': keyA, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          template: tplA.data.apiName,
          async: true,
          sizes: [{ width: 400, height: 400 }],
        }),
      });
      assert.equal(r.status, 202);
    }

    // 21st request for User A within 1 minute must return 429 Too Many Requests
    const rateLimited = await fetch(`${baseUrl}/api/render`, {
      method: 'POST',
      headers: { 'X-API-Key': keyA, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        template: tplA.data.apiName,
        async: true,
        sizes: [{ width: 400, height: 400 }],
      }),
    });
    assert.equal(rateLimited.status, 429);
    assert.ok(Number(rateLimited.headers.get('retry-after')) >= 1);
    assert.equal(rateLimited.headers.get('x-ratelimit-remaining'), '0');

    // User B is unaffected by User A's rate limit!
    const userBOk = await fetch(`${baseUrl}/api/render`, {
      method: 'POST',
      headers: { 'X-API-Key': keyB, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        template: tplB.data.apiName,
        async: true,
        sizes: [{ width: 400, height: 400 }],
      }),
    });
    assert.equal(userBOk.status, 202);

    // Advance clock past 60s window -> User A quota resets
    fakeNow += 61_000;
    const afterReset = await fetch(`${baseUrl}/api/render`, {
      method: 'POST',
      headers: { 'X-API-Key': keyA, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        template: tplA.data.apiName,
        async: true,
        sizes: [{ width: 400, height: 400 }],
      }),
    });
    assert.equal(afterReset.status, 202);
  } finally {
    // Allow background mock tasks to finish before closing DB
    await new Promise((r) => setTimeout(r, 150));
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
