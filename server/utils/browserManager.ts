import puppeteer, { type Browser, type LaunchOptions } from 'puppeteer';

export type BrowserLauncher = (options?: LaunchOptions) => Promise<Browser>;

const DEFAULT_LAUNCH_OPTIONS: LaunchOptions = {
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--no-first-run',
    '--disable-background-networking',
  ],
};

/**
 * Maintains a single shared headless Chromium instance across all render jobs.
 * - Coalesces simultaneous launch calls so bursts only spawn one browser process.
 * - Automatically relaunches if Chromium crashes or disconnects.
 * - Exposes `withIsolatedPage` using per-render incognito contexts so concurrent
 *   users never share cookies, cache, or DOM state and pages are always closed.
 */
export class BrowserManager {
  private browser: Browser | null = null;
  private launchPromise: Promise<Browser> | null = null;
  private readonly launcher: BrowserLauncher;
  private readonly launchOptions: LaunchOptions;

  constructor(options: { launcher?: BrowserLauncher; launchOptions?: LaunchOptions } = {}) {
    this.launcher = options.launcher ?? ((opts) => puppeteer.launch(opts));
    this.launchOptions = { ...DEFAULT_LAUNCH_OPTIONS, ...options.launchOptions };
  }

  async getBrowser(): Promise<Browser> {
    if (this.browser && this.browser.connected) {
      return this.browser;
    }

    if (this.launchPromise) {
      return this.launchPromise;
    }

    this.launchPromise = this.launcher(this.launchOptions)
      .then((instance) => {
        this.browser = instance;
        this.launchPromise = null;

        instance.once('disconnected', () => {
          if (this.browser === instance) {
            this.browser = null;
          }
        });

        return instance;
      })
      .catch((err) => {
        this.browser = null;
        this.launchPromise = null;
        throw err;
      });

    return this.launchPromise;
  }

  async withIsolatedPage<T>(fn: (page: Awaited<ReturnType<Browser['newPage']>>) => Promise<T>): Promise<T> {
    const browser = await this.getBrowser();
    const context =
      typeof browser.createBrowserContext === 'function'
        ? await browser.createBrowserContext()
        : null;
    const page = context ? await context.newPage() : await browser.newPage();

    try {
      return await fn(page);
    } finally {
      await page.close().catch(() => {});
      if (context) {
        await context.close().catch(() => {});
      }
    }
  }

  async close(): Promise<void> {
    const pending = this.launchPromise;
    const current = this.browser;
    this.browser = null;
    this.launchPromise = null;

    if (current) {
      await current.close().catch(() => {});
      return;
    }

    if (pending) {
      const launched = await pending.catch(() => null);
      if (launched) {
        await launched.close().catch(() => {});
      }
    }
  }
}

export const sharedBrowserManager = new BrowserManager();
