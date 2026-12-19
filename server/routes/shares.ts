import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, nowIso } from '../db';
import { HttpError, clientIp, notFound, parse, requestOrigin, route, userAgent } from '../lib/http';
import { hashSecret, randomToken } from '../lib/security';
import { currentUser } from '../middleware/auth';
import { writeAudit } from '../services/audit';
import { mapFile, type FileRow, FILE_COLUMNS } from '../services/files';

export const sharesRouter = Router();

interface ShareRow {
  id: string;
  file_id: string;
  user_id: string;
  token: string;
  password_hash: string | null;
  expires_at: string | null;
  allow_download: number | boolean;
  revoked_at: string | null;
  view_count: number | string;
  download_count: number | string;
  created_at: string;
  last_accessed_at: string | null;
}

interface ShareWithFile extends ShareRow {
  file_name: string;
  file_extension: string;
  file_mime_type: string;
  file_size_bytes: number | string;
  file_deleted_at: string | null;
  file_opened_at: string | null;
  file_checksum: string | null;
  file_scan_status: string;
  file_scan_detail: string | null;
  file_updated_at: string;
  file_created_at: string;
}

const SHARE_SELECT = `
  SELECT sl.id, sl.file_id, sl.user_id, sl.token, sl.password_hash, sl.expires_at, sl.allow_download,
         sl.revoked_at, sl.view_count, sl.download_count, sl.created_at, sl.last_accessed_at,
         f.name AS file_name, f.extension AS file_extension, f.mime_type AS file_mime_type,
         f.size_bytes AS file_size_bytes, f.deleted_at AS file_deleted_at, f.opened_at AS file_opened_at,
         f.checksum_sha256 AS file_checksum, f.scan_status AS file_scan_status, f.scan_detail AS file_scan_detail,
         f.updated_at AS file_updated_at, f.created_at AS file_created_at
  FROM share_links sl JOIN files f ON f.id = sl.file_id`;

function shareState(row: Pick<ShareRow, 'revoked_at' | 'expires_at'>): 'active' | 'revoked' | 'expired' {
  if (row.revoked_at) return 'revoked';
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) return 'expired';
  return 'active';
}

function shareDto(row: ShareWithFile, baseUrl: string) {
  return {
    id: row.id,
    token: row.token,
    url: `${baseUrl}/s/${row.token}`,
    state: shareState(row),
    expiresAt: row.expires_at ?? null,
    hasPassword: Boolean(row.password_hash),
    allowDownload: Boolean(Number(row.allow_download)),
    revokedAt: row.revoked_at ?? null,
    viewCount: Number(row.view_count),
    downloadCount: Number(row.download_count),
    createdAt: row.created_at,
    lastAccessedAt: row.last_accessed_at ?? null,
    file: {
      id: row.file_id,
      name: row.file_name,
      extension: row.file_extension,
      mimeType: row.file_mime_type,
      sizeBytes: Number(row.file_size_bytes),
      kind: mapFile({
        id: row.file_id,
        user_id: row.user_id,
        folder_id: null,
        name: row.file_name,
        extension: row.file_extension,
        mime_type: row.file_mime_type,
        size_bytes: Number(row.file_size_bytes),
        storage_key: '',
        checksum_sha256: row.file_checksum,
        is_starred: 0,
        scan_status: row.file_scan_status,
        scan_detail: row.file_scan_detail,
        created_at: row.file_created_at,
        updated_at: row.file_updated_at,
        opened_at: row.file_opened_at,
        deleted_at: row.file_deleted_at,
        deleted_batch: null
      } as FileRow).kind,
      previewKind: mapFile({
        id: row.file_id,
        user_id: row.user_id,
        folder_id: null,
        name: row.file_name,
        extension: row.file_extension,
        mime_type: row.file_mime_type,
        size_bytes: Number(row.file_size_bytes),
        storage_key: '',
        checksum_sha256: null,
        is_starred: 0,
        scan_status: 'clean',
        scan_detail: null,
        created_at: row.file_created_at,
        updated_at: row.file_updated_at,
        opened_at: null,
        deleted_at: null,
        deleted_batch: null
      } as FileRow).previewKind,
      inTrash: Boolean(row.file_deleted_at)
    }
  };
}

const EXPIRY_OPTIONS: Record<string, number | null> = {
  '1h': 3600,
  '1d': 86_400,
  '7d': 7 * 86_400,
  '30d': 30 * 86_400,
  never: null
};

// ── List all links for the current user ──────────────────────────────────────
sharesRouter.get(
  '/',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const base = requestOrigin(req);
    const rows = await db.all<ShareWithFile>(
      `${SHARE_SELECT} WHERE sl.user_id = ? ORDER BY sl.created_at DESC LIMIT 200`,
      [user.id]
    );
    res.json({ links: rows.map((row) => shareDto(row, base)) });
  })
);

// ── Create link ──────────────────────────────────────────────────────────────
sharesRouter.post(
  '/',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const body = parse(
      z.object({
        fileId: z.string().uuid(),
        expiresIn: z.enum(['1h', '1d', '7d', '30d', 'never']).optional(),
        expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
        password: z.string().min(4, 'Use at least 4 characters.').max(200).nullable().optional(),
        allowDownload: z.boolean().optional()
      }),
      req.body ?? {}
    );

    const file = await db.get<FileRow>(
      `SELECT ${FILE_COLUMNS} FROM files f WHERE f.id = ? AND f.user_id = ? AND f.deleted_at IS NULL`,
      [body.fileId, user.id]
    );
    if (!file) throw notFound('File not found.');

    const existing = await db.get<{ count: number | string }>(
      'SELECT COUNT(*) AS count FROM share_links WHERE file_id = ? AND user_id = ? AND revoked_at IS NULL',
      [file.id, user.id]
    );
    if (Number(existing?.count ?? 0) >= 25) {
      throw new HttpError(400, 'too_many_links', 'This file already has 25 active share links. Revoke one before creating another.');
    }

    let expiresAt: string | null = null;
    if (body.expiresAt !== undefined && body.expiresAt !== null) {
      const when = new Date(body.expiresAt);
      if (when.getTime() <= Date.now()) throw new HttpError(400, 'invalid_expiry', 'The expiration must be in the future.');
      if (when.getTime() > Date.now() + 365 * 86_400_000) {
        throw new HttpError(400, 'invalid_expiry', 'Links can expire at most one year from now.');
      }
      expiresAt = when.toISOString();
    } else if (body.expiresIn && EXPIRY_OPTIONS[body.expiresIn] !== null) {
      expiresAt = new Date(Date.now() + (EXPIRY_OPTIONS[body.expiresIn] as number) * 1000).toISOString();
    }

    const id = crypto.randomUUID();
    const token = randomToken(18);
    const passwordHash = body.password ? await hashSecret(body.password) : null;
    const allowDownload = body.allowDownload ?? true;
    const now = nowIso();

    await db.run(
      `INSERT INTO share_links (id, file_id, user_id, token, password_hash, expires_at, allow_download, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, file.id, user.id, token, passwordHash, expiresAt, allowDownload ? 1 : 0, now]
    );

    await writeAudit(db, {
      userId: user.id,
      action: 'share.created',
      targetType: 'share',
      targetId: id,
      ip: clientIp(req),
      userAgent: userAgent(req),
      metadata: { fileId: file.id, fileName: file.name, expiresAt, hasPassword: Boolean(passwordHash), allowDownload }
    });

    const row = await db.get<ShareWithFile>(`${SHARE_SELECT} WHERE sl.id = ?`, [id]);
    res.status(201).json({ link: shareDto(row as ShareWithFile, requestOrigin(req)) });
  })
);

async function ownedShare(userId: string, id: string): Promise<ShareRow> {
  const db = getDb();
  const row = await db.get<ShareRow>('SELECT * FROM share_links WHERE id = ? AND user_id = ?', [id, userId]);
  if (!row) throw notFound('Share link not found.');
  return row;
}

// ── Update link settings ─────────────────────────────────────────────────────
sharesRouter.patch(
  '/:id',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const row = await ownedShare(user.id, String(req.params.id));
    const body = parse(
      z.object({
        expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
        expiresIn: z.enum(['1h', '1d', '7d', '30d', 'never']).optional(),
        password: z.string().min(4, 'Use at least 4 characters.').max(200).nullable().optional(),
        allowDownload: z.boolean().optional()
      }),
      req.body ?? {}
    );

    let nextExpires = row.expires_at ?? null;
    if (body.expiresAt === null) {
      nextExpires = null;
    } else if (typeof body.expiresAt === 'string') {
      const when = new Date(body.expiresAt);
      if (when.getTime() <= Date.now()) throw new HttpError(400, 'invalid_expiry', 'The expiration must be in the future.');
      nextExpires = when.toISOString();
    } else if (body.expiresIn) {
      const seconds = EXPIRY_OPTIONS[body.expiresIn];
      nextExpires = seconds === null ? null : new Date(Date.now() + seconds * 1000).toISOString();
    }

    let nextPasswordHash = row.password_hash ?? null;
    if (body.password === null) nextPasswordHash = null;
    else if (typeof body.password === 'string') nextPasswordHash = await hashSecret(body.password);

    const nextAllowDownload = body.allowDownload === undefined ? Boolean(Number(row.allow_download)) : body.allowDownload;

    await db.run(
      'UPDATE share_links SET expires_at = ?, password_hash = ?, allow_download = ? WHERE id = ? AND user_id = ?',
      [nextExpires, nextPasswordHash, nextAllowDownload ? 1 : 0, row.id, user.id]
    );

    await writeAudit(db, {
      userId: user.id,
      action: 'share.updated',
      targetType: 'share',
      targetId: row.id,
      ip: clientIp(req),
      userAgent: userAgent(req),
      metadata: { expiresAt: nextExpires, hasPassword: Boolean(nextPasswordHash), allowDownload: nextAllowDownload }
    });

    const updated = await db.get<ShareWithFile>(`${SHARE_SELECT} WHERE sl.id = ?`, [row.id]);
    res.json({ link: shareDto(updated as ShareWithFile, requestOrigin(req)) });
  })
);

// ── Revoke ───────────────────────────────────────────────────────────────────
sharesRouter.post(
  '/:id/revoke',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const row = await ownedShare(user.id, String(req.params.id));
    const now = row.revoked_at ?? nowIso();
    await db.run('UPDATE share_links SET revoked_at = ? WHERE id = ? AND user_id = ?', [now, row.id, user.id]);
    await writeAudit(db, {
      userId: user.id,
      action: 'share.revoked',
      targetType: 'share',
      targetId: row.id,
      ip: clientIp(req),
      userAgent: userAgent(req)
    });
    const updated = await db.get<ShareWithFile>(`${SHARE_SELECT} WHERE sl.id = ?`, [row.id]);
    res.json({ link: shareDto(updated as ShareWithFile, requestOrigin(req)) });
  })
);

// ── Delete link record ───────────────────────────────────────────────────────
sharesRouter.delete(
  '/:id',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const row = await ownedShare(user.id, String(req.params.id));
    await db.run('DELETE FROM share_links WHERE id = ? AND user_id = ?', [row.id, user.id]);
    await writeAudit(db, {
      userId: user.id,
      action: 'share.deleted',
      targetType: 'share',
      targetId: row.id,
      ip: clientIp(req),
      userAgent: userAgent(req)
    });
    res.json({ ok: true });
  })
);
