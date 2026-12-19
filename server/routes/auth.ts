import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { config, effectiveChunkBytes, mailMode } from '../config';
import { addDaysIso, addSecondsIso, getDb, nowIso } from '../db';
import { HttpError, clientIp, parse, requestOrigin, route, userAgent } from '../lib/http';
import { consumeRateLimit } from '../lib/ratelimit';
import { hashSecret, randomToken, sha256, verifySecret } from '../lib/security';
import { SESSION_COOKIE, currentUser, requireAuth, sessionCookieOptions } from '../middleware/auth';
import { writeAudit } from '../services/audit';
import { mailDeliveryLabel, passwordResetEmail, sendMail, verificationEmail } from '../services/mail';
import { TRASH_RETENTION_DAYS, usedBytes } from '../services/files';

export const authRouter = Router();

const emailSchema = z
  .string()
  .trim()
  .max(254)
  .transform((value) => value.toLowerCase())
  .refine((value) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value), 'Enter a valid email address.');

const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters.')
  .max(200, 'That password is too long.');

const nameSchema = z.string().trim().min(1, 'Enter your name.').max(80, 'That name is too long.');

interface UserRow {
  id: string;
  email: string;
  name: string;
  quota_bytes: number | string;
  email_verified_at: string | null;
  created_at: string;
}

function userDto(row: UserRow) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    quotaBytes: Number(row.quota_bytes),
    emailVerifiedAt: row.email_verified_at ?? null,
    createdAt: row.created_at
  };
}

function emailDeliveryInfo() {
  const mode = mailMode();
  return { configured: mode !== 'disabled', provider: mailDeliveryLabel() };
}

async function createSession(userId: string, req: Parameters<typeof clientIp>[0], res: any) {
  const db = getDb();
  const token = randomToken(32);
  const id = crypto.randomUUID();
  const now = nowIso();
  const expiresAt = addDaysIso(config.security.sessionTtlDays);
  await db.run(
    `INSERT INTO sessions (id, user_id, token_hash, ip, user_agent, created_at, last_seen_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, userId, sha256(token), clientIp(req), userAgent(req), now, now, expiresAt]
  );
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));
  return { id, expiresAt };
}

async function issueEmailToken(userId: string, type: 'verify_email' | 'reset_password', ttlSeconds: number) {
  const db = getDb();
  const token = randomToken(32);
  await db.run(
    `INSERT INTO email_tokens (id, user_id, type, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    [crypto.randomUUID(), userId, type, sha256(token), addSecondsIso(ttlSeconds), nowIso()]
  );
  return token;
}

async function consumeEmailToken(rawToken: string, type: 'verify_email' | 'reset_password'): Promise<string | null> {
  const db = getDb();
  const row = await db.get<{ id: string; user_id: string; expires_at: string; used_at: string | null }>(
    'SELECT id, user_id, expires_at, used_at FROM email_tokens WHERE token_hash = ? AND type = ?',
    [sha256(rawToken), type]
  );
  if (!row || row.used_at) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;
  await db.run('UPDATE email_tokens SET used_at = ? WHERE id = ?', [nowIso(), row.id]);
  return row.user_id;
}

async function sendVerification(user: { id: string; email: string; name: string }, baseUrl: string) {
  const token = await issueEmailToken(user.id, 'verify_email', 24 * 3600);
  const url = `${baseUrl}/verify-email?token=${token}`;
  const mail = await sendMail(user.email, verificationEmail(user.name, url).subject, verificationEmail(user.name, url));
  return { mail, url };
}

// ── Public runtime configuration ─────────────────────────────────────────────
authRouter.get(
  '/config',
  route((_req, res) => {
    res.json({
      emailDelivery: emailDeliveryInfo(),
      maxUploadBytes: config.security.maxUploadBytes,
      chunkBytes: effectiveChunkBytes(),
      defaultQuotaBytes: config.security.quotaDefaultBytes,
      trashRetentionDays: TRASH_RETENTION_DAYS,
      storageDriver: config.storage.driver,
      malwareScanning: config.clamav.host ? 'clamav' : 'heuristic'
    });
  })
);

// ── Register ─────────────────────────────────────────────────────────────────
authRouter.post(
  '/register',
  route(async (req, res) => {
    const db = getDb();
    consumeRateLimit({ key: `register:${clientIp(req)}`, limit: 10, windowMs: 3_600_000 });

    const body = parse(
      z.object({ name: nameSchema, email: emailSchema, password: passwordSchema }),
      req.body ?? {}
    );

    const existing = await db.get<{ id: string }>('SELECT id FROM users WHERE email = ?', [body.email]);
    if (existing) {
      throw new HttpError(409, 'email_taken', 'An account with this email already exists. Try signing in instead.');
    }

    const id = crypto.randomUUID();
    const now = nowIso();
    const passwordHash = await hashSecret(body.password);
    await db.run(
      `INSERT INTO users (id, email, name, password_hash, quota_bytes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, body.email, body.name, passwordHash, config.security.quotaDefaultBytes, now, now]
    );

    const session = await createSession(id, req, res);
    const { mail, url } = await sendVerification({ id, email: body.email, name: body.name }, requestOrigin(req));

    await writeAudit(db, {
      userId: id,
      action: 'auth.register',
      targetType: 'user',
      targetId: id,
      ip: clientIp(req),
      userAgent: userAgent(req),
      metadata: { emailDelivery: mail.mode }
    });

    res.status(201).json({
      user: {
        id,
        email: body.email,
        name: body.name,
        quotaBytes: config.security.quotaDefaultBytes,
        emailVerifiedAt: null,
        createdAt: now
      },
      session: { expiresAt: session.expiresAt },
      emailDelivery: emailDeliveryInfo(),
      emailVerification: {
        sent: mail.delivered,
        provider: emailDeliveryInfo().provider,
        error: mail.error ?? null,
        // Without a configured provider the verification link is shown in the
        // app UI so self-hosted installs stay usable. It is never returned when
        // a provider is configured.
        verificationUrl: !mail.delivered && mailMode() === 'disabled' ? url : null
      }
    });
  })
);

// ── Login ────────────────────────────────────────────────────────────────────
authRouter.post(
  '/login',
  route(async (req, res) => {
    const db = getDb();
    const body = parse(z.object({ email: emailSchema, password: z.string().min(1).max(200) }), req.body ?? {});

    consumeRateLimit({ key: `login-ip:${clientIp(req)}`, limit: 25, windowMs: 900_000 });
    consumeRateLimit({ key: `login-email:${body.email}`, limit: 10, windowMs: 900_000 });

    const row = await db.get<UserRow & { password_hash: string }>(
      'SELECT id, email, name, password_hash, quota_bytes, email_verified_at, created_at FROM users WHERE email = ?',
      [body.email]
    );

    const valid = row ? await verifySecret(row.password_hash, body.password) : false;
    if (!row || !valid) {
      await writeAudit(db, {
        userId: row?.id ?? null,
        action: 'auth.login_failed',
        ip: clientIp(req),
        userAgent: userAgent(req),
        metadata: { email: body.email }
      });
      throw new HttpError(401, 'invalid_credentials', 'Incorrect email or password.');
    }

    const session = await createSession(row.id, req, res);
    await writeAudit(db, {
      userId: row.id,
      action: 'auth.login',
      targetType: 'session',
      targetId: session.id,
      ip: clientIp(req),
      userAgent: userAgent(req)
    });

    res.json({ user: userDto(row), session: { expiresAt: session.expiresAt } });
  })
);

// ── Logout ───────────────────────────────────────────────────────────────────
authRouter.post(
  '/logout',
  route(async (req, res) => {
    const db = getDb();
    if (req.sessionId) {
      await db.run('UPDATE sessions SET revoked_at = ? WHERE id = ?', [nowIso(), req.sessionId]);
      if (req.user) {
        await writeAudit(db, {
          userId: req.user.id,
          action: 'auth.logout',
          targetType: 'session',
          targetId: req.sessionId,
          ip: clientIp(req),
          userAgent: userAgent(req)
        });
      }
    }
    res.clearCookie(SESSION_COOKIE, sessionCookieOptions());
    res.json({ ok: true });
  })
);

// ── Current session ──────────────────────────────────────────────────────────
authRouter.get(
  '/me',
  requireAuth,
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const session = await db.get<{ expires_at: string }>('SELECT expires_at FROM sessions WHERE id = ?', [
      req.sessionId ?? ''
    ]);
    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        quotaBytes: user.quotaBytes,
        emailVerifiedAt: user.emailVerifiedAt,
        createdAt: user.createdAt
      },
      session: { expiresAt: session?.expires_at ?? null },
      usedBytes: await usedBytes(db, user.id),
      emailDelivery: emailDeliveryInfo()
    });
  })
);

// ── Email verification ───────────────────────────────────────────────────────
authRouter.post(
  '/verify-email',
  route(async (req, res) => {
    const db = getDb();
    consumeRateLimit({ key: `verify-email:${clientIp(req)}`, limit: 20, windowMs: 900_000 });
    const body = parse(z.object({ token: z.string().min(10).max(200) }), req.body ?? {});

    const userId = await consumeEmailToken(body.token, 'verify_email');
    if (!userId) {
      throw new HttpError(400, 'invalid_token', 'This verification link is invalid or has expired.');
    }

    const now = nowIso();
    await db.run('UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?), updated_at = ? WHERE id = ?', [
      now,
      now,
      userId
    ]);
    await writeAudit(db, {
      userId,
      action: 'auth.email_verified',
      targetType: 'user',
      targetId: userId,
      ip: clientIp(req),
      userAgent: userAgent(req)
    });
    res.json({ verified: true });
  })
);

authRouter.post(
  '/resend-verification',
  requireAuth,
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    consumeRateLimit({ key: `resend-verify:${user.id}`, limit: 5, windowMs: 3_600_000 });

    if (user.emailVerifiedAt) {
      res.json({ alreadyVerified: true, sent: false, emailDelivery: emailDeliveryInfo(), verificationUrl: null });
      return;
    }

    const { mail, url } = await sendVerification(user, requestOrigin(req));
    res.json({
      alreadyVerified: false,
      sent: mail.delivered,
      error: mail.error ?? null,
      emailDelivery: emailDeliveryInfo(),
      verificationUrl: !mail.delivered && mailMode() === 'disabled' ? url : null
    });
  })
);

// ── Password reset ───────────────────────────────────────────────────────────
authRouter.post(
  '/forgot-password',
  route(async (req, res) => {
    const db = getDb();
    const body = parse(z.object({ email: emailSchema }), req.body ?? {});
    consumeRateLimit({ key: `forgot-ip:${clientIp(req)}`, limit: 10, windowMs: 900_000 });
    consumeRateLimit({ key: `forgot-email:${body.email}`, limit: 5, windowMs: 3_600_000 });

    const delivery = emailDeliveryInfo();
    if (!delivery.configured) {
      // Never expose a reset token in the API response: that would allow account takeover.
      res.json({ ok: true, emailDelivery: delivery, deliveryAvailable: false });
      return;
    }

    const user = await db.get<{ id: string; email: string; name: string }>(
      'SELECT id, email, name FROM users WHERE email = ?',
      [body.email]
    );
    if (user) {
      const token = await issueEmailToken(user.id, 'reset_password', 3600);
      const url = `${requestOrigin(req)}/reset-password?token=${token}`;
      const content = passwordResetEmail(user.name, url);
      const mail = await sendMail(user.email, content.subject, content);
      await writeAudit(db, {
        userId: user.id,
        action: 'auth.password_reset_requested',
        ip: clientIp(req),
        userAgent: userAgent(req),
        metadata: { delivered: mail.delivered }
      });
    }

    res.json({ ok: true, emailDelivery: delivery, deliveryAvailable: true });
  })
);

authRouter.post(
  '/reset-password',
  route(async (req, res) => {
    const db = getDb();
    consumeRateLimit({ key: `reset-password:${clientIp(req)}`, limit: 20, windowMs: 900_000 });
    const body = parse(
      z.object({ token: z.string().min(10).max(200), password: passwordSchema }),
      req.body ?? {}
    );

    const userId = await consumeEmailToken(body.token, 'reset_password');
    if (!userId) {
      throw new HttpError(400, 'invalid_token', 'This reset link is invalid or has expired.');
    }

    const now = nowIso();
    const passwordHash = await hashSecret(body.password);
    await db.run('UPDATE users SET password_hash = ?, password_changed_at = ?, updated_at = ? WHERE id = ?', [
      passwordHash,
      now,
      now,
      userId
    ]);
    // Revoke every existing session after a password reset.
    await db.run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [now, userId]);
    await writeAudit(db, {
      userId,
      action: 'auth.password_reset',
      targetType: 'user',
      targetId: userId,
      ip: clientIp(req),
      userAgent: userAgent(req)
    });
    res.json({ ok: true });
  })
);
