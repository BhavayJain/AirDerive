import type { NextFunction, Request, Response } from 'express';
import { config } from '../config';
import { getDb, nowIso } from '../db';
import { unauthorized } from '../lib/http';
import { sha256 } from '../lib/security';

export const SESSION_COOKIE = 'aird_session';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  quotaBytes: number;
  emailVerifiedAt: string | null;
  createdAt: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionId?: string;
    }
  }
}

export function sessionCookieOptions(expiresAt?: string) {
  const secure = config.isProduction || config.appUrl.startsWith('https://');
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure,
    path: '/',
    ...(expiresAt ? { expires: new Date(expiresAt) } : {})
  };
}

export async function resolveSession(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = req.cookies?.[SESSION_COOKIE];
    if (!token || typeof token !== 'string') return next();

    const db = getDb();
    const row = await db.get<{
      session_id: string;
      expires_at: string;
      revoked_at: string | null;
      user_id: string;
      email: string;
      name: string;
      quota_bytes: number;
      email_verified_at: string | null;
      created_at: string;
    }>(
      `SELECT s.id AS session_id, s.expires_at, s.revoked_at,
              u.id AS user_id, u.email, u.name, u.quota_bytes, u.email_verified_at, u.created_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
      [sha256(token)]
    );

    if (!row || row.revoked_at) return next();
    const expires = new Date(row.expires_at).getTime();
    if (!Number.isFinite(expires) || expires <= Date.now()) return next();

    req.user = {
      id: row.user_id,
      email: row.email,
      name: row.name,
      quotaBytes: Number(row.quota_bytes),
      emailVerifiedAt: row.email_verified_at,
      createdAt: row.created_at
    };
    req.sessionId = row.session_id;

    // Sliding session: extend once per day when the session is past its halfway point.
    const ttlMs = config.security.sessionTtlDays * 86_400_000;
    if (expires - Date.now() < ttlMs / 2) {
      const nextExpiry = new Date(Date.now() + ttlMs).toISOString();
      await db
        .run('UPDATE sessions SET expires_at = ?, last_seen_at = ? WHERE id = ?', [
          nextExpiry,
          nowIso(),
          row.session_id
        ])
        .catch(() => undefined);
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) return next(unauthorized());
  return next();
}

export function currentUser(req: Request): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}
