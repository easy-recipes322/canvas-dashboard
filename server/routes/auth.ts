import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import type Database from 'better-sqlite3';
import defaultDb from '../db/connection.js';
import {
  clearSessionCookie,
  generateApiKey,
  hashPassword,
  isValidEmail,
  normalizeEmail,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from '../utils/auth.js';
import { createRequireAuth } from '../middleware/auth.js';

export function createAuthRouter(db: Database.Database = defaultDb) {
  const router = Router();
  const requireAuth = createRequireAuth(db);

  /* GET /api/auth/status — Tells login screen whether first-user admin bootstrap applies */
  router.get('/status', (_req: Request, res: Response) => {
    const row = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
    res.json({
      success: true,
      data: {
        hasUsers: row.count > 0,
      },
    });
  });

  /* POST /api/auth/register */
  router.post('/register', (req: Request, res: Response) => {
    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidEmail(email)) {
      res.status(400).json({ success: false, error: 'Please enter a valid email address' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ success: false, error: 'Password must be at least 8 characters long' });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ success: false, error: 'An account with this email already exists' });
      return;
    }

    const userId = uuidv4();
    const passwordHash = hashPassword(password);
    const apiKey = generateApiKey();

    // Atomic transaction: first user becomes admin and claims all unowned existing records
    const registerTx = db.transaction(() => {
      const countRow = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
      const isFirstUser = countRow.count === 0;
      const role: 'admin' | 'user' = isFirstUser ? 'admin' : 'user';

      db.prepare(`
        INSERT INTO users (id, email, password_hash, api_key, role)
        VALUES (?, ?, ?, ?, ?)
      `).run(userId, email, passwordHash, apiKey, role);

      let claimedTemplates = 0;
      let claimedAssets = 0;
      let claimedFolders = 0;

      if (isFirstUser) {
        claimedTemplates = db.prepare('UPDATE templates SET user_id = ? WHERE user_id IS NULL').run(userId).changes;
        claimedAssets = db.prepare('UPDATE assets SET user_id = ? WHERE user_id IS NULL').run(userId).changes;
        claimedFolders = db.prepare('UPDATE folders SET user_id = ? WHERE user_id IS NULL').run(userId).changes;
        db.prepare('UPDATE render_jobs SET user_id = ? WHERE user_id IS NULL').run(userId);
      }

      const created = db
        .prepare('SELECT id, email, role, api_key, created_at FROM users WHERE id = ?')
        .get(userId) as { id: string; email: string; role: 'admin' | 'user'; api_key: string; created_at: string };

      return { created, claimedTemplates, claimedAssets, claimedFolders };
    });

    try {
      const { created, claimedTemplates, claimedAssets, claimedFolders } = registerTx();
      const token = signSessionToken({ id: created.id, email: created.email, role: created.role });
      setSessionCookie(req, res, token);

      res.status(201).json({
        success: true,
        data: {
          user: {
            id: created.id,
            email: created.email,
            role: created.role,
            apiKey: created.api_key,
            createdAt: created.created_at,
          },
          token,
          claimed: {
            templates: claimedTemplates,
            assets: claimedAssets,
            folders: claimedFolders,
          },
        },
      });
    } catch (err: any) {
      if (err?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        res.status(409).json({ success: false, error: 'An account with this email already exists' });
        return;
      }
      throw err;
    }
  });

  /* POST /api/auth/login */
  router.post('/login', (req: Request, res: Response) => {
    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ success: false, error: 'Email and password are required' });
      return;
    }

    const row = db
      .prepare('SELECT id, email, password_hash, api_key, role, created_at FROM users WHERE email = ?')
      .get(email) as
      | {
          id: string;
          email: string;
          password_hash: string;
          api_key: string;
          role: 'admin' | 'user';
          created_at: string;
        }
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ success: false, error: 'Invalid email or password' });
      return;
    }

    const token = signSessionToken({ id: row.id, email: row.email, role: row.role });
    setSessionCookie(req, res, token);

    res.json({
      success: true,
      data: {
        user: {
          id: row.id,
          email: row.email,
          role: row.role,
          apiKey: row.api_key,
          createdAt: row.created_at,
        },
        token,
      },
    });
  });

  /* POST /api/auth/logout */
  router.post('/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ success: true });
  });

  /* GET /api/auth/me */
  router.get('/me', requireAuth, (req: Request, res: Response) => {
    const user = req.user!;
    const token = signSessionToken({ id: user.id, email: user.email, role: user.role });
    res.json({
      success: true,
      data: {
        user,
        token,
      },
    });
  });

  /* POST /api/auth/api-key/regenerate */
  router.post('/api-key/regenerate', requireAuth, (req: Request, res: Response) => {
    const user = req.user!;
    const newApiKey = generateApiKey();
    db.prepare('UPDATE users SET api_key = ? WHERE id = ?').run(newApiKey, user.id);

    res.json({
      success: true,
      data: {
        apiKey: newApiKey,
      },
    });
  });

  return router;
}

export default createAuthRouter();
