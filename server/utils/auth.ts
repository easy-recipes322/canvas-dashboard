import crypto from 'crypto';
import type { Request, Response } from 'express';

export const SESSION_COOKIE_NAME = 'canvas_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const RENDER_TOKEN_TTL_SECONDS = 60 * 5; // 5 minutes

// Ephemeral fallback secret per process when JWT_SECRET is not set in env
const FALLBACK_JWT_SECRET = crypto.randomBytes(32).toString('hex');

export function getJwtSecret(): string {
  const envSecret = process.env.JWT_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  return FALLBACK_JWT_SECRET;
}

export function generateApiKey(): string {
  return `ck_${crypto.randomBytes(32).toString('hex')}`;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const stored = Buffer.from(keyHex, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

export interface SessionJwtPayload {
  sub: string;
  email: string;
  role: 'admin' | 'user';
  typ: 'session';
  iat: number;
  exp: number;
}

export interface RenderJobTokenPayload {
  jobId: string;
  userId: string;
  typ: 'render_job';
  iat: number;
  exp: number;
}

function signJwt(payload: Record<string, any>, secret: string = getJwtSecret()): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const sig = crypto.createHmac('sha256', secret).update(data).digest();
  return `${data}.${base64UrlEncode(sig)}`;
}

function verifyJwt<T extends Record<string, any>>(token: string, secret: string = getJwtSecret()): T | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const data = `${header}.${body}`;
  const expectedSig = crypto.createHmac('sha256', secret).update(data).digest();
  let actualSig: Buffer;
  try {
    actualSig = base64UrlDecode(sig);
  } catch {
    return null;
  }
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }
  try {
    const parsed = JSON.parse(base64UrlDecode(body).toString('utf8')) as T;
    const now = Math.floor(Date.now() / 1000);
    if (typeof parsed.exp !== 'number' || parsed.exp < now) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function signSessionToken(
  user: { id: string; email: string; role: 'admin' | 'user' },
  secret?: string
): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionJwtPayload = {
    sub: user.id,
    email: user.email,
    role: user.role,
    typ: 'session',
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  };
  return signJwt(payload, secret);
}

export function verifySessionToken(token: string, secret?: string): SessionJwtPayload | null {
  const payload = verifyJwt<SessionJwtPayload>(token, secret);
  if (!payload || payload.typ !== 'session' || !payload.sub) return null;
  return payload;
}

export function signRenderJobToken(jobId: string, userId: string, secret?: string): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: RenderJobTokenPayload = {
    jobId,
    userId,
    typ: 'render_job',
    iat: now,
    exp: now + RENDER_TOKEN_TTL_SECONDS,
  };
  return signJwt(payload, secret);
}

export function verifyRenderJobToken(
  token: string,
  expectedJobId: string,
  secret?: string
): RenderJobTokenPayload | null {
  const payload = verifyJwt<RenderJobTokenPayload>(token, secret);
  if (!payload || payload.typ !== 'render_job') return null;
  if (payload.jobId !== expectedJobId || !payload.userId) return null;
  return payload;
}

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
  return req.secure || forwardedProto === 'https';
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function sanitizeUserFolderId(userId: string): string {
  const cleaned = userId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleaned) {
    throw new Error('Invalid user ID for upload folder');
  }
  return cleaned;
}

export function normalizeEmail(email: unknown): string {
  if (typeof email !== 'string') return '';
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}
