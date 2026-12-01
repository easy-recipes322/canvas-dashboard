import type { Request, Response, NextFunction } from 'express';
import type Database from 'better-sqlite3';
import defaultDb from '../db/connection.js';
import {
  SESSION_COOKIE_NAME,
  parseCookies,
  verifySessionToken,
} from '../utils/auth.js';

export interface AuthUser {
  id: string;
  email: string;
  role: 'admin' | 'user';
  apiKey: string;
  createdAt: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      authMethod?: 'session' | 'api_key';
    }
  }
}

function isStateChangingMethod(method: string): boolean {
  return ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase());
}

function passesCsrfCheck(req: Request): boolean {
  // Custom header set by our SPA fetch client blocks cross-site HTML form CSRF
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return true;
  }
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)
      ?.split(',')[0]
      ?.trim()
      .toLowerCase();
    const reqHost = (forwardedHost || req.headers.host || '').toLowerCase();
    return Boolean(reqHost && originHost === reqHost);
  } catch {
    return false;
  }
}

export function createRequireAuth(db: Database.Database = defaultDb) {
  return function requireAuth(req: Request, res: Response, next: NextFunction): void {
    const apiKeyHeader = (req.headers['x-api-key'] as string | undefined)?.trim();
    const authHeader = (req.headers.authorization as string | undefined)?.trim();
    const bearerToken =
      authHeader && authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';

    // 1. Check API key (either X-API-Key header or Authorization: Bearer ck_...)
    const candidateApiKey = apiKeyHeader || (bearerToken.startsWith('ck_') ? bearerToken : '');
    if (candidateApiKey) {
      const row = db
        .prepare('SELECT id, email, role, api_key, created_at FROM users WHERE api_key = ?')
        .get(candidateApiKey) as
        | { id: string; email: string; role: 'admin' | 'user'; api_key: string; created_at: string }
        | undefined;

      if (!row) {
        res.status(401).json({ success: false, error: 'Invalid API key' });
        return;
      }

      req.user = {
        id: row.id,
        email: row.email,
        role: row.role,
        apiKey: row.api_key,
        createdAt: row.created_at,
      };
      req.authMethod = 'api_key';
      next();
      return;
    }

    // 2. Check session JWT (Authorization: Bearer <jwt> OR HttpOnly cookie)
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME] || '';
    const jwtToken = bearerToken || cookieToken;
    const usedCookieOnly = !bearerToken && Boolean(cookieToken);

    if (!jwtToken) {
      res.status(401).json({ success: false, error: 'Authentication required' });
      return;
    }

    if (usedCookieOnly && isStateChangingMethod(req.method) && !passesCsrfCheck(req)) {
      res.status(403).json({ success: false, error: 'CSRF validation failed' });
      return;
    }

    const payload = verifySessionToken(jwtToken);
    if (!payload) {
      res.status(401).json({ success: false, error: 'Invalid or expired session' });
      return;
    }

    const row = db
      .prepare('SELECT id, email, role, api_key, created_at FROM users WHERE id = ?')
      .get(payload.sub) as
      | { id: string; email: string; role: 'admin' | 'user'; api_key: string; created_at: string }
      | undefined;

    if (!row) {
      res.status(401).json({ success: false, error: 'Account no longer exists' });
      return;
    }

    req.user = {
      id: row.id,
      email: row.email,
      role: row.role,
      apiKey: row.api_key,
      createdAt: row.created_at,
    };
    req.authMethod = 'session';
    next();
  };
}

export const requireAuth = createRequireAuth();
