import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db, mapUser } from './db.ts';
import type { User, UserRole } from '../src/shared/types.ts';

const SESSION_DURATION_MS = 1000 * 60 * 60 * 24 * 7; // 7 days (well above 60-min minimum)
const SESSION_COOKIE_NAME = 'noc_session';
const SESSION_PEPPER = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function verifyEnvPasscode(candidate: string): boolean {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (!envPass || !candidate) return false;
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(envPass).digest();
  return crypto.timingSafeEqual(a, b);
}

function hashToken(rawToken: string): string {
  return crypto.createHmac('sha256', SESSION_PEPPER).update(rawToken).digest('hex');
}

export function createSession(userId: string): string {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DURATION_MS);

  // Clean up expired sessions opportunistically
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now.toISOString());
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(
    tokenHash,
    userId,
    expires.toISOString(),
    now.toISOString()
  );
  return rawToken;
}

export function deleteSession(rawToken: string): void {
  if (!rawToken) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(rawToken));
}

export function getUserByToken(rawToken: string): User | null {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT u.*, o.name AS organization_name, o.sla_tier AS sla_tier
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN organizations o ON o.id = u.organization_id
       WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1
       LIMIT 1`
    )
    .get(tokenHash, new Date().toISOString());
  return row ? mapUser(row) : null;
}

function readCookie(cookieHeader: string | undefined, name: string): string {
  if (!cookieHeader) return '';
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      const raw = pair.slice(idx + 1).trim();
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return '';
}

function isSecureRequest(req: Request): boolean {
  return req.secure || String(req.headers['x-forwarded-proto'] || '').includes('https');
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    maxAge: SESSION_DURATION_MS,
    path: '/',
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    path: '/',
  });
}

export function extractBearerToken(req: Request): string {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieToken = readCookie(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieToken) {
    return cookieToken;
  }
  // Support SSE EventSource query param fallback for authenticated stream connections
  if (typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return '';
}

export interface AuthedRequest extends Request {
  user?: User;
  authToken?: string;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const user = getUserByToken(token);
  if (!user) {
    res.status(401).json({ error: 'نشست کاربری معتبر نیست. لطفاً دوباره وارد شوید.' });
    return;
  }
  req.user = user;
  req.authToken = token;
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    requireAuth(req, res, () => {
      if (!req.user || !roles.includes(req.user.role)) {
        res.status(403).json({ error: 'شما مجوز دسترسی به این بخش را ندارید.' });
        return;
      }
      next();
    });
  };
}

export function hasAdminAccount(): boolean {
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND active = 1 AND length(password_hash) > 10`)
    .get() as { cnt: number };
  return Number(row.cnt) > 0;
}

export function needsFirstRunSetup(): boolean {
  if (process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0) {
    return !hasAdminAccount();
  }
  return !hasAdminAccount();
}
