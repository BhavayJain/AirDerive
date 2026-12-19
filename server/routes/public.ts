import { Router, type Request } from 'express';
import { z } from 'zod';
import { config } from '../config';
import { getDb, nowIso } from '../db';
import { HttpError, clientIp, parse, route, userAgent } from '../lib/http';
import { consumeRateLimit } from '../lib/ratelimit';
import {
  kindForExtension,
  previewKindForExtension,
  signToken,
  verifySecret,
  verifyToken,
  type SignedPayload
} from '../lib/security';
import { writeAudit } from '../services/audit';
import { storage } from '../services/storage';

export const publicRouter = Router();

interface PublicShareRow {
  link_id: string;
  token: string;
  password_hash: string | null;
  expires_at: string | null;
  allow_download: number | boolean;
  revoked_at: string | null;
  owner_id: string;
  file_id: string;
  file_name: string;
  file_extension: string;
  file_mime_type: string;
  file_size_bytes: number | string;
  file_updated_at: string;
  file_deleted_at: string | null;
  file_storage_key: string;
  file_checksum: string | null;
}

const ACCESS_TTL_SECONDS = 1800;

async function loadShare(token: string): Promise<PublicShareRow> {
  if (!token || token.length > 100) throw new HttpError(404, 'not_found', 'This link does not exist.');
  const db = getDb();
  const row = await db.get<PublicShareRow>(
    `SELECT sl.id AS link_id, sl.token, sl.password_hash, sl.expires_at, sl.allow_download, sl.revoked_at,
            sl.user_id AS owner_id, f.id AS file_id, f.name AS file_name, f.extension AS file_extension,
            f.mime_type AS file_mime_type, f.size_bytes AS file_size_bytes, f.updated_at AS file_updated_at,
            f.deleted_at AS file_deleted_at, f.storage_key AS file_storage_key, f.checksum_sha256 AS file_checksum
     FROM share_links sl JOIN files f ON f.id = sl.file_id WHERE sl.token = ?`,
    [token]
  );
  if (!row) throw new HttpError(404, 'not_found', 'This link does not exist or was removed.');
  if (row.revoked_at) throw new HttpError(410, 'link_revoked', 'This link was revoked by its owner.');
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
    throw new HttpError(410, 'link_expired', 'This link has expired.');
  }
  if (row.file_deleted_at) throw new HttpError(404, 'not_found', 'The shared file is no longer available.');
  return row;
}

function hasAccess(link: PublicShareRow, req: Request): boolean {
  if (!link.password_hash) return true;
  const token = typeof req.query.access === 'string' ? req.query.access : '';
  if (!token) return false;
  const payload = verifyToken<SignedPayload & { typ?: string; sid?: string; fid?: string }>(token);
  return Boolean(payload && payload.typ === 'share_access' && payload.sid === link.link_id && payload.fid === link.file_id);
}

function publicDto(link: PublicShareRow, accessToken: string | null) {
  const previewKind = previewKindForExtension(link.file_extension);
  const unlocked = !link.password_hash || Boolean(accessToken);
  const query = accessToken ? `?access=${encodeURIComponent(accessToken)}` : '';
  return {
    token: link.token,
    requiresPassword: Boolean(link.password_hash),
    unlocked,
    allowDownload: Boolean(Number(link.allow_download)),
    expiresAt: link.expires_at ?? null,
    file: {
      name: link.file_name,
      extension: link.file_extension,
      mimeType: link.file_mime_type,
      sizeBytes: Number(link.file_size_bytes),
      kind: kindForExtension(link.file_extension),
      previewKind,
      updatedAt: link.file_updated_at,
      checksumSha256: link.file_checksum
    },
    previewUrl: unlocked && previewKind !== 'none' ? `/api/public/shares/${link.token}/content${query}` : null,
    downloadUrl: unlocked && Boolean(Number(link.allow_download)) ? `/api/public/shares/${link.token}/download${query}` : null
  };
}

async function recordView(link: PublicShareRow) {
  const db = getDb();
  const now = nowIso();
  await db.run(
    'UPDATE share_links SET view_count = view_count + 1, last_accessed_at = ? WHERE id = ?',
    [now, link.link_id]
  );
}

// ── Public metadata ──────────────────────────────────────────────────────────
publicRouter.get(
  '/shares/:token',
  route(async (req, res) => {
    consumeRateLimit({ key: `public-view:${clientIp(req)}`, limit: 600, windowMs: 60_000 });
    const link = await loadShare(String(req.params.token));
    const accessToken = typeof req.query.access === 'string' ? req.query.access : null;
    const allowed = hasAccess(link, req);
    if (allowed) await recordView(link);
    res.setHeader('Cache-Control', 'no-store');
    res.json(publicDto(link, allowed ? accessToken : null));
  })
);

// ── Unlock password-protected link ───────────────────────────────────────────
publicRouter.post(
  '/shares/:token/unlock',
  route(async (req, res) => {
    const token = String(req.params.token);
    const ip = clientIp(req);
    consumeRateLimit({ key: `public-unlock:${ip}:${token}`, limit: 10, windowMs: 900_000 });
    const body = parse(z.object({ password: z.string().min(1).max(200) }), req.body ?? {});

    const link = await loadShare(token);
    const db = getDb();

    if (!link.password_hash) {
      res.json({ ...publicDto(link, null), accessToken: null });
      return;
    }

    const ok = await verifySecret(link.password_hash, body.password);
    if (!ok) {
      await writeAudit(db, {
        userId: link.owner_id,
        action: 'share.unlock_failed',
        targetType: 'share',
        targetId: link.link_id,
        ip,
        userAgent: userAgent(req)
      });
      throw new HttpError(401, 'wrong_password', 'That password is not correct. Check it with the person who shared this file.');
    }

    const { token: accessToken, expiresAt } = signToken(
      { typ: 'share_access', sid: link.link_id, fid: link.file_id },
      ACCESS_TTL_SECONDS
    );
    await recordView(link);
    await writeAudit(db, {
      userId: link.owner_id,
      action: 'share.unlocked',
      targetType: 'share',
      targetId: link.link_id,
      ip,
      userAgent: userAgent(req)
    });

    res.setHeader('Cache-Control', 'no-store');
    res.json({ ...publicDto(link, accessToken), accessToken, accessExpiresAt: expiresAt });
  })
);

// ── Inline preview redirect ──────────────────────────────────────────────────
publicRouter.get(
  '/shares/:token/content',
  route(async (req, res) => {
    consumeRateLimit({ key: `public-content:${clientIp(req)}`, limit: 600, windowMs: 60_000 });
    const link = await loadShare(String(req.params.token));
    if (!hasAccess(link, req)) throw new HttpError(401, 'password_required', 'Enter the link password to view this file.');
    const previewKind = previewKindForExtension(link.file_extension);
    if (previewKind === 'none') {
      throw new HttpError(400, 'preview_unavailable', 'This file type cannot be previewed in a browser.');
    }

    const signed = await storage().signedUrl(link.file_storage_key, {
      filename: link.file_name,
      contentType: link.file_mime_type,
      disposition: 'inline',
      ttlSeconds: config.security.signedUrlTtlSeconds
    });

    await writeAudit(getDb(), {
      userId: link.owner_id,
      action: 'share.viewed',
      targetType: 'share',
      targetId: link.link_id,
      ip: clientIp(req),
      userAgent: userAgent(req)
    });

    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, signed.url);
  })
);

// ── Authorised download redirect ─────────────────────────────────────────────
publicRouter.get(
  '/shares/:token/download',
  route(async (req, res) => {
    consumeRateLimit({ key: `public-download:${clientIp(req)}`, limit: 120, windowMs: 60_000 });
    const link = await loadShare(String(req.params.token));
    if (!hasAccess(link, req)) throw new HttpError(401, 'password_required', 'Enter the link password to download this file.');
    if (!Number(link.allow_download)) {
      throw new HttpError(403, 'download_disabled', 'The owner disabled downloads for this link.');
    }

    const signed = await storage().signedUrl(link.file_storage_key, {
      filename: link.file_name,
      contentType: link.file_mime_type,
      disposition: 'attachment',
      ttlSeconds: config.security.signedUrlTtlSeconds
    });

    const db = getDb();
    await db.run('UPDATE share_links SET download_count = download_count + 1, last_accessed_at = ? WHERE id = ?', [
      nowIso(),
      link.link_id
    ]);
    await writeAudit(db, {
      userId: link.owner_id,
      action: 'share.downloaded',
      targetType: 'share',
      targetId: link.link_id,
      ip: clientIp(req),
      userAgent: userAgent(req)
    });

    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, signed.url);
  })
);
