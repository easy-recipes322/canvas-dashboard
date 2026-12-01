import type { NextFunction, Request, Response } from 'express';

export interface RateLimiterOptions {
  /** Max requests allowed per window per user (default: RENDER_RATE_LIMIT_MAX or 20) */
  maxRequests?: number;
  /** Window duration in milliseconds (default: RENDER_RATE_LIMIT_WINDOW_MS or 60000) */
  windowMs?: number;
  /** Optional clock for deterministic testing */
  now?: () => number;
}

interface Bucket {
  timestamps: number[];
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Per-user sliding-window rate limiter keyed strictly on verified server-side `req.user.id`
 * (covering both API-key and session callers). Returns 429 Too Many Requests with standard
 * Retry-After and X-RateLimit-* headers when exceeded.
 */
export function createPerUserRateLimiter(options: RateLimiterOptions = {}) {
  const maxRequests =
    options.maxRequests ?? parsePositiveInt(process.env.RENDER_RATE_LIMIT_MAX, 20);
  const windowMs =
    options.windowMs ?? parsePositiveInt(process.env.RENDER_RATE_LIMIT_WINDOW_MS, 60_000);
  const now = options.now ?? (() => Date.now());

  const buckets = new Map<string, Bucket>();
  let requestsSincePrune = 0;

  function pruneStaleBuckets(currentTime: number) {
    const cutoff = currentTime - windowMs;
    for (const [key, bucket] of buckets.entries()) {
      const active = bucket.timestamps.filter((t) => t > cutoff);
      if (active.length === 0) {
        buckets.delete(key);
      } else {
        bucket.timestamps = active;
      }
    }
  }

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction) {
    const userKey = req.user?.id || req.user?.apiKey;
    if (!userKey) {
      res.status(401).json({ success: false, error: 'Authentication required' });
      return;
    }

    const currentTime = now();
    const cutoff = currentTime - windowMs;

    requestsSincePrune += 1;
    if (requestsSincePrune >= 200) {
      requestsSincePrune = 0;
      pruneStaleBuckets(currentTime);
    }

    let bucket = buckets.get(userKey);
    if (!bucket) {
      bucket = { timestamps: [] };
      buckets.set(userKey, bucket);
    }

    // Evict expired timestamps from this user's sliding window
    bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

    if (bucket.timestamps.length >= maxRequests) {
      const oldest = bucket.timestamps[0];
      const retryAfterMs = Math.max(1000, oldest + windowMs - currentTime);
      const retryAfterSec = Math.ceil(retryAfterMs / 1000);

      res.setHeader('Retry-After', String(retryAfterSec));
      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.setHeader('X-RateLimit-Reset', String(Math.ceil((oldest + windowMs) / 1000)));
      res.status(429).json({
        success: false,
        error: `Rate limit exceeded: maximum ${maxRequests} render requests per ${Math.round(windowMs / 1000)}s.`,
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }

    bucket.timestamps.push(currentTime);
    const remaining = Math.max(0, maxRequests - bucket.timestamps.length);
    const resetAt = Math.ceil((bucket.timestamps[0] + windowMs) / 1000);

    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(resetAt));
    next();
  };
}
