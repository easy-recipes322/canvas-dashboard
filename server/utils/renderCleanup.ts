import fs from 'fs';
import path from 'path';

export const DEFAULT_RENDER_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours
export const DEFAULT_CLEANUP_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

export interface CleanupResult {
  deletedFiles: number;
  deletedDirs: number;
  freedBytes: number;
  errors: string[];
}

/**
 * Deletes rendered files inside `rendersDir` (including per-user subdirectories)
 * whose modification time is older than `maxAgeMs`.
 * Confines every deletion strictly inside `rendersDir` and skips symlinks.
 */
export function cleanupOldRenders(
  rendersDir: string,
  maxAgeMs: number = DEFAULT_RENDER_MAX_AGE_MS,
  nowMs: number = Date.now()
): CleanupResult {
  const result: CleanupResult = {
    deletedFiles: 0,
    deletedDirs: 0,
    freedBytes: 0,
    errors: [],
  };

  const baseDir = path.resolve(rendersDir);
  if (!fs.existsSync(baseDir)) {
    return result;
  }

  const cutoffMs = nowMs - maxAgeMs;

  function walk(dirPath: string, isRoot: boolean) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch (err: any) {
      result.errors.push(`Failed to read ${dirPath}: ${err.message}`);
      return;
    }

    for (const entry of entries) {
      const fullPath = path.resolve(dirPath, entry.name);
      // Strict confinement inside baseDir
      if (!fullPath.startsWith(baseDir + path.sep)) {
        continue;
      }

      let stat: fs.Stats;
      try {
        stat = fs.lstatSync(fullPath);
      } catch (err: any) {
        result.errors.push(`Failed to stat ${fullPath}: ${err.message}`);
        continue;
      }

      // Never traverse or delete symlinks
      if (stat.isSymbolicLink()) {
        continue;
      }

      if (stat.isDirectory()) {
        walk(fullPath, false);
        try {
          const remaining = fs.readdirSync(fullPath);
          if (remaining.length === 0) {
            fs.rmdirSync(fullPath);
            result.deletedDirs += 1;
          }
        } catch {
          // Ignore races if a new render was just created inside the folder
        }
      } else if (stat.isFile()) {
        if (stat.mtimeMs < cutoffMs) {
          try {
            fs.unlinkSync(fullPath);
            result.deletedFiles += 1;
            result.freedBytes += stat.size;
          } catch (err: any) {
            result.errors.push(`Failed to delete ${fullPath}: ${err.message}`);
          }
        }
      }
    }

    if (isRoot) {
      return;
    }
  }

  walk(baseDir, true);
  return result;
}

/**
 * Starts the hourly background cleanup scheduler for old render outputs.
 * Uses `timer.unref()` so it never prevents clean Node shutdown.
 */
export function startRenderCleanupScheduler(
  rendersDir: string,
  intervalMs: number = DEFAULT_CLEANUP_INTERVAL_MS,
  maxAgeMs: number = DEFAULT_RENDER_MAX_AGE_MS
): { stop: () => void; runNow: () => CleanupResult } {
  const runNow = () => {
    const summary = cleanupOldRenders(rendersDir, maxAgeMs);
    if (summary.deletedFiles > 0 || summary.errors.length > 0) {
      const mb = (summary.freedBytes / (1024 * 1024)).toFixed(2);
      console.log(
        `  ✓ Render cleanup: removed ${summary.deletedFiles} file(s) (${mb} MB freed)`
      );
      if (summary.errors.length > 0) {
        console.warn('  ⚠ Render cleanup warnings:', summary.errors);
      }
    }
    return summary;
  };

  // Run an initial sweep on startup, then every hour
  runNow();

  const timer = setInterval(runNow, intervalMs);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  return {
    stop: () => clearInterval(timer),
    runNow,
  };
}
