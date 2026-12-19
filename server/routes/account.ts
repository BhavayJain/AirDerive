import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config';
import { getDb, nowIso } from '../db';
import { HttpError, clientIp, intParam, parse, route, userAgent } from '../lib/http';
import { consumeRateLimit } from '../lib/ratelimit';
import { hashSecret, verifySecret } from '../lib/security';
import { SESSION_COOKIE, currentUser, sessionCookieOptions } from '../middleware/auth';
import { listAuditLogs, writeAudit } from '../services/audit';
import { storage } from '../services/storage';

export const accountRouter = Router();

const nameSchema = z.string().trim().min(1, 'Enter your name.').max(80, 'That name is too long.');

// ── Profile ──────────────────────────────────────────────────────────────────
accountRouter.patch(
  '/profile',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const body = parse(z.object({ name: nameSchema }), req.body ?? {});
    await db.run('UPDATE users SET name = ?, updated_at = ? WHERE id = ?', [body.name, nowIso(), user.id]);
    await writeAudit(db, {
      userId: user.id,
      action: 'account.profile_updated',
      targetType: 'user',
      targetId: user.id,
      ip: clientIp(req),
      userAgent: userAgent(req)
    });
    const row = await db.get<{ name: string }>('SELECT name FROM users WHERE id = ?', [user.id]);
    res.json({ name: row?.name ?? body.name });
  })
);

// ── Password change ──────────────────────────────────────────────────────────
accountRouter.post(
  '/password',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    consumeRateLimit({ key: `password-change:${user.id}`, limit: 10, windowMs: 900_000 });
    const body = parse(
      z.object({
        currentPassword: z.string().min(1).max(200),
        newPassword: z.string().min(10, 'Use at least 10 characters.').max(200, 'That password is too long.')
      }),
      req.body ?? {}
    );

    const row = await db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', [user.id]);
    if (!row) throw new HttpError(404, 'not_found', 'Account not found.');
    const valid = await verifySecret(row.password_hash, body.currentPassword);
    if (!valid) throw new HttpError(400, 'invalid_password', 'Your current password is incorrect.');

    const now = nowIso();
    await db.run('UPDATE users SET password_hash = ?, password_changed_at = ?, updated_at = ? WHERE id = ?', [
      await hashSecret(body.newPassword),
      now,
      now,
      user.id
    ]);
    // Sign out every other device, keep the current session active.
    await db.run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL', [
      now,
      user.id,
      req.sessionId ?? ''
    ]);
    await writeAudit(db, {
      userId: user.id,
      action: 'auth.password_changed',
      targetType: 'user',
      targetId: user.id,
      ip: clientIp(req),
      userAgent: userAgent(req)
    });
    res.json({ ok: true });
  })
);

// ── Sessions ─────────────────────────────────────────────────────────────────
accountRouter.get(
  '/sessions',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const rows = await db.all<{
      id: string;
      ip: string | null;
      user_agent: string | null;
      created_at: string;
      last_seen_at: string;
      expires_at: string;
    }>(
      `SELECT id, ip, user_agent, created_at, last_seen_at, expires_at
       FROM sessions
       WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
       ORDER BY last_seen_at DESC LIMIT 50`,
      [user.id, nowIso()]
    );
    res.json({
      sessions: rows.map((row) => ({
        id: row.id,
        current: row.id === req.sessionId,
        ip: row.ip,
        userAgent: row.user_agent,
        createdAt: row.created_at,
        lastSeenAt: row.last_seen_at,
        expiresAt: row.expires_at
      }))
    });
  })
);

accountRouter.delete(
  '/sessions/:id',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const sessionId = String(req.params.id);
    const changed = await db.run(
      'UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
      [nowIso(), sessionId, user.id]
    );
    if (!changed) throw new HttpError(404, 'not_found', 'That session is no longer active.');
    await writeAudit(db, {
      userId: user.id,
      action: 'session.revoked',
      targetType: 'session',
      targetId: sessionId,
      ip: clientIp(req),
      userAgent: userAgent(req)
    });
    if (sessionId === req.sessionId) {
      res.clearCookie(SESSION_COOKIE, sessionCookieOptions());
    }
    res.json({ ok: true, currentRevoked: sessionId === req.sessionId });
  })
);

accountRouter.delete(
  '/sessions',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    await db.run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL', [
      nowIso(),
      user.id,
      req.sessionId ?? ''
    ]);
    await writeAudit(db, {
      userId: user.id,
      action: 'session.revoked_others',
      targetType: 'user',
      targetId: user.id,
      ip: clientIp(req),
      userAgent: userAgent(req)
    });
    res.json({ ok: true });
  })
);

// ── Audit log ────────────────────────────────────────────────────────────────
accountRouter.get(
  '/audit',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const limit = intParam(req.query.limit, 60, 1, 200);
    res.json({ entries: await listAuditLogs(db, user.id, limit) });
  })
);

// ── Account deletion ─────────────────────────────────────────────────────────
accountRouter.post(
  '/delete',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    consumeRateLimit({ key: `account-delete:${user.id}`, limit: 5, windowMs: 3_600_000 });
    const body = parse(
      z.object({ password: z.string().min(1).max(200), confirmEmail: z.string().trim().max(254) }),
      req.body ?? {}
    );

    const row = await db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', [user.id]);
    if (!row) throw new HttpError(404, 'not_found', 'Account not found.');
    const valid = await verifySecret(row.password_hash, body.password);
    if (!valid) throw new HttpError(400, 'invalid_password', 'Your password is incorrect.');
    if (body.confirmEmail.toLowerCase() !== user.email.toLowerCase()) {
      throw new HttpError(400, 'email_mismatch', 'Type your account email exactly to confirm deletion.');
    }

    const driver = storage();

    // Abort pending multipart uploads.
    const pending = await db.all<{ storage_key: string; upload_id: string | null }>(
      `SELECT storage_key, upload_id FROM upload_sessions WHERE user_id = ? AND completed_file_id IS NULL`,
      [user.id]
    );
    for (const upload of pending) {
      if (upload.upload_id) {
        await driver.abortMultipart(upload.storage_key, upload.upload_id).catch(() => undefined);
      }
    }

    // Delete every stored object belonging to the account.
    const files = await db.all<{ storage_key: string }>('SELECT storage_key FROM files WHERE user_id = ?', [user.id]);
    for (const file of files) {
      await driver.delete(file.storage_key).catch(() => undefined);
    }

    await writeAudit(db, {
      userId: user.id,
      action: 'account.deleted',
      targetType: 'user',
      targetId: user.id,
      ip: clientIp(req),
      userAgent: userAgent(req),
      metadata: { filesRemoved: files.length }
    });

    await db.run('DELETE FROM users WHERE id = ?', [user.id]);
    res.clearCookie(SESSION_COOKIE, sessionCookieOptions());
    res.json({ ok: true });
  })
);

// Runtime limits exposed to the settings UI (non-sensitive).
accountRouter.get(
  '/limits',
  route((_req, res) => {
    res.json({
      maxUploadBytes: config.security.maxUploadBytes,
      sessionTtlDays: config.security.sessionTtlDays,
      signedUrlTtlSeconds: config.security.signedUrlTtlSeconds
    });
  })
);
