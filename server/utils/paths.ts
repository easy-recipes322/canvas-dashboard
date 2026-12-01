import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Resolves the absolute `<repo>/server` directory whether running from
 * TypeScript source (`server/utils/paths.ts`) or compiled JS (`server/dist/utils/paths.js`).
 */
export function resolveServerDir(fromDir: string = __dirname): string {
  const parentDir = path.resolve(fromDir, '..');
  if (path.basename(parentDir) === 'dist') {
    return path.resolve(parentDir, '..');
  }
  return parentDir;
}

export const SERVER_DIR = resolveServerDir();
export const ROOT_DIR = path.resolve(SERVER_DIR, '..');
export const DB_PATH = path.resolve(SERVER_DIR, 'canvas.db');
export const UPLOADS_DIR = path.resolve(SERVER_DIR, 'uploads');
export const RENDERS_DIR = path.resolve(ROOT_DIR, 'renders');

/**
 * Resolves the port Express should bind to across local dev, AI Studio container,
 * Cloud Run, and production VPS (PM2 / systemd behind Nginx).
 */
export function resolveServerPort(
  argv: string[] = process.argv,
  env: NodeJS.ProcessEnv = process.env
): number {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--port' && argv[i + 1]) {
      const parsed = Number(argv[i + 1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    } else if (argv[i].startsWith('--port=')) {
      const parsed = Number(argv[i].slice('--port='.length));
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }

  if (env.APP_PORT) {
    const parsed = Number(env.APP_PORT);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  if (env.NODE_ENV === 'production' && env.PORT) {
    const parsed = Number(env.PORT);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  // In non-production VPS runs, respect PORT unless it is the AI Studio container's nginx port 8080
  if (env.PORT && !env.DISABLE_HMR && env.PORT !== '8080') {
    const parsed = Number(env.PORT);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  return 3000;
}

/**
 * Normalizes stored asset/image/font URLs to clean relative paths so they work
 * reliably behind Nginx and Cloudflare regardless of host or protocol.
 *
 * - Strips hardcoded localhost / 127.0.0.1 / 0.0.0.0 origins for /uploads and /renders paths
 * - Normalizes missing leading slashes (e.g. `uploads/abc.png` -> `/uploads/abc.png`)
 * - Falls back to `/uploads/<filename>` when url is empty and filename is provided
 * - Preserves external https:// URLs and data:/blob: URLs untouched
 */
export function normalizeAssetUrl(
  url: string | null | undefined,
  filename?: string | null
): string {
  const raw = typeof url === 'string' ? url.trim() : '';

  if (!raw) {
    if (filename && filename.trim()) {
      const cleanName = filename.trim().replace(/^\/+/, '');
      return `/uploads/${cleanName}`;
    }
    return '';
  }

  if (raw.startsWith('data:') || raw.startsWith('blob:')) {
    return raw;
  }

  // Strip hardcoded local origins (http://localhost:3001/uploads/..., http://localhost:3000/uploads/..., etc.)
  const localOriginMatch = raw.match(
    /^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?(\/.*)$/i
  );
  if (localOriginMatch) {
    const localPath = localOriginMatch[1];
    if (localPath.startsWith('/api/uploads/')) {
      return localPath.replace(/^\/api/, '');
    }
    return localPath;
  }

  // Relative paths missing a leading slash
  if (raw.startsWith('uploads/') || raw.startsWith('renders/')) {
    return `/${raw}`;
  }
  if (raw.startsWith('api/uploads/')) {
    return `/${raw.slice(4)}`;
  }

  return raw;
}

/**
 * Normalizes image `src` and `fontUrl` fields on template element objects on read
 * without mutating the database.
 */
export function normalizeElementsAssetUrls<T extends Record<string, any>>(elements: T[]): T[] {
  if (!Array.isArray(elements)) return [];
  return elements.map((el) => {
    if (!el || typeof el !== 'object') return el;
    const next = { ...el } as Record<string, any>;
    if (typeof next.src === 'string' && next.src) {
      next.src = normalizeAssetUrl(next.src);
    }
    if (typeof next.fontUrl === 'string' && next.fontUrl) {
      next.fontUrl = normalizeAssetUrl(next.fontUrl);
    }
    return next as T;
  });
}
