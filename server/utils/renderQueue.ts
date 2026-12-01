/**
 * Bounded FIFO concurrency queue for server-side Puppeteer renders.
 * Ensures bursts of concurrent render requests execute cleanly at a fixed
 * parallelism (`RENDER_CONCURRENCY`, default 3) without exhausting VPS RAM/CPU.
 */

export function parseRenderConcurrency(rawValue: string | undefined = process.env.RENDER_CONCURRENCY): number {
  const parsed = Number.parseInt(rawValue ?? '', 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return 3;
  }
  return Math.min(32, parsed);
}

export class QueueFullError extends Error {
  constructor(message = 'Render queue is currently full. Please retry shortly.') {
    super(message);
    this.name = 'QueueFullError';
  }
}

interface QueuedTask<T> {
  fn: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

export class RenderQueue {
  private readonly concurrency: number;
  private readonly maxQueued: number;
  private activeCount = 0;
  private readonly queue: Array<QueuedTask<any>> = [];

  constructor(options: { concurrency?: number; maxQueued?: number } = {}) {
    this.concurrency = Math.max(1, Math.min(32, options.concurrency ?? parseRenderConcurrency()));
    this.maxQueued = Math.max(1, options.maxQueued ?? 500);
  }

  enqueue<T>(fn: () => Promise<T>): Promise<T> {
    if (this.queue.length >= this.maxQueued) {
      return Promise.reject(new QueueFullError());
    }

    return new Promise<T>((resolve, reject) => {
      this.queue.push({ fn, resolve, reject });
      this.drain();
    });
  }

  getStats() {
    return {
      concurrency: this.concurrency,
      active: this.activeCount,
      queued: this.queue.length,
      maxQueued: this.maxQueued,
    };
  }

  private drain() {
    while (this.activeCount < this.concurrency && this.queue.length > 0) {
      const task = this.queue.shift()!;
      this.activeCount += 1;

      Promise.resolve()
        .then(() => task.fn())
        .then(
          (result) => {
            this.activeCount -= 1;
            task.resolve(result);
            this.drain();
          },
          (err) => {
            this.activeCount -= 1;
            task.reject(err);
            this.drain();
          }
        );
    }
  }
}

export const defaultRenderQueue = new RenderQueue();
