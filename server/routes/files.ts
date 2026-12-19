import { Router } from 'express';

import { z } from 'zod';
import { config } from '../config';
import { getDb, nowIso } from '../db';
import { HttpError, clientIp, intParam, notFound, parse, route, userAgent } from '../lib/http';
import {
  EXTENSIONS_BY_KIND,
  assertAllowedFile,
  escapeLike,
  extensionOf,
  mimeForName,
  sanitizeFileName,
  type FileKind
} from '../lib/security';
import { currentUser } from '../middleware/auth';
import { writeAudit } from '../services/audit';
import {
  FILE_COLUMNS,
  assertFolderOwned,
  getOwnedFile,
  mapFile,
  newBatchId,
  type FileRow
} from '../services/files';
import { storage } from '../services/storage';

export const filesRouter = Router();

const SORT_COLUMNS: Record<string, string> = {
  name: 'lower(f.name)',
  size: 'f.size_bytes',
  updated: 'f.updated_at',
  created: 'f.created_at',
  opened: 'COALESCE(f.opened_at, f.updated_at)'
};

async function breadcrumbsFor(userId: string, folderId: string): Promise<{ id: string; name: string }[]> {
  const db = getDb();
  const chain: { id: string; name: string }[] = [];
  let cursor: string | null = folderId;
  let guard = 0;
  while (cursor && guard < 100) {
    guard += 1;
    const row: { id: string; name: string; parent_id: string | null } | undefined = await db.get<{
      id: string;
      name: string;
      parent_id: string | null;
    }>('SELECT id, name, parent_id FROM folders WHERE id = ? AND user_id = ?', [cursor, userId]);
    if (!row) break;
    chain.unshift({ id: row.id, name: row.name });
    cursor = row.parent_id ?? null;
  }
  return chain;
}

// ── List / search / filter / sort ────────────────────────────────────────────
filesRouter.get(
  '/',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);

    const view = ['all', 'recent', 'starred'].includes(String(req.query.view)) ? String(req.query.view) : 'all';
    const folderParam = req.query.folderId;
    const folderId =
      folderParam === undefined
        ? undefined
        : folderParam === '' || folderParam === 'root'
          ? null
          : String(folderParam);
    const kindParam = req.query.kind ? String(req.query.kind) : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    const sort = String(req.query.sort ?? (view === 'recent' ? 'opened' : 'updated'));
    const defaultOrder = sort === 'name' ? 'asc' : 'desc';
    const order = String(req.query.order ?? defaultOrder) === 'asc' ? 'asc' : 'desc';
    const page = intParam(req.query.page, 1, 1, 100000);
    const pageSize = intParam(req.query.pageSize, 50, 1, 100);

    const where: string[] = ['f.user_id = ?', 'f.deleted_at IS NULL'];
    const params: unknown[] = [user.id];

    if (view === 'starred') where.push('f.is_starred = 1');

    if (folderId !== undefined) {
      if (folderId) {
        await assertFolderOwned(db, user.id, folderId);
        where.push('f.folder_id = ?');
        params.push(folderId);
      } else {
        where.push('f.folder_id IS NULL');
      }
    }

    if (kindParam && EXTENSIONS_BY_KIND[kindParam as FileKind]) {
      const extensions = EXTENSIONS_BY_KIND[kindParam as FileKind];
      if (extensions.length === 0) {
        where.push('1 = 0');
      } else {
        where.push(`f.extension IN (${extensions.map(() => '?').join(',')})`);
        params.push(...extensions);
      }
    }

    if (q) {
      where.push(`lower(f.name) LIKE ? ESCAPE '\\'`);
      params.push(`%${escapeLike(q.toLowerCase())}%`);
    }

    const whereSql = where.join(' AND ');
    const column = SORT_COLUMNS[sort] ?? SORT_COLUMNS.updated;
    const direction = order === 'asc' ? 'ASC' : 'DESC';
    const orderSql =
      view === 'recent' && sort === 'opened'
        ? `ORDER BY (f.opened_at IS NULL) ASC, f.opened_at DESC, f.updated_at DESC`
        : `ORDER BY ${column} ${direction}, f.name ASC`;

    const countRow = await db.get<{ total: number | string; total_bytes: number | string | null }>(
      `SELECT COUNT(*) AS total, COALESCE(SUM(f.size_bytes), 0) AS total_bytes FROM files f WHERE ${whereSql}`,
      params
    );
    const total = Number(countRow?.total ?? 0);
    const rows = await db.all<FileRow>(
      `SELECT ${FILE_COLUMNS},
              (SELECT COUNT(*) FROM share_links sl
                WHERE sl.file_id = f.id AND sl.revoked_at IS NULL
                  AND (sl.expires_at IS NULL OR sl.expires_at > ?)) AS share_count
       FROM files f WHERE ${whereSql}
       ${orderSql}
       LIMIT ? OFFSET ?`,
      [nowIso(), ...params, pageSize, (page - 1) * pageSize]
    );

    res.json({
      items: rows.map(mapFile),
      view,
      folderId: folderId ?? null,
      breadcrumbs: folderId ? await breadcrumbsFor(user.id, folderId) : [],
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      totalBytes: Number(countRow?.total_bytes ?? 0)
    });
  })
);

// ── Single file metadata ─────────────────────────────────────────────────────
filesRouter.get(
  '/:id',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const row = await getOwnedFile(db, user.id, String(req.params.id));
    const shareRow = await db.get<{ count: number | string }>(
      `SELECT COUNT(*) AS count FROM share_links
       WHERE file_id = ? AND user_id = ? AND revoked_at IS NULL
         AND (expires_at IS NULL OR expires_at > ?)`,
      [row.id, user.id, nowIso()]
    );
    res.json({ file: mapFile({ ...row, share_count: shareRow?.count ?? 0 }) });
  })
);

// ── Mark opened (recently opened documents) ──────────────────────────────────
filesRouter.post(
  '/:id/open',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const row = await getOwnedFile(db, user.id, String(req.params.id));
    if (row.deleted_at) throw notFound('File not found.');
    const now = nowIso();
    await db.run('UPDATE files SET opened_at = ? WHERE id = ? AND user_id = ?', [now, row.id, user.id]);
    res.json({ ok: true, openedAt: now });
  })
);

// ── Rename / move / star ─────────────────────────────────────────────────────
filesRouter.patch(
  '/:id',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const row = await getOwnedFile(db, user.id, String(req.params.id));
    if (row.deleted_at) throw notFound('File not found.');

    const body = parse(
      z.object({
        name: z.string().trim().min(1, 'Enter a file name.').max(255, 'That file name is too long.').optional(),
        folderId: z.string().uuid().nullable().optional(),
        isStarred: z.boolean().optional()
      }),
      req.body ?? {}
    );

    let nextName = row.name;
    let nextExtension = row.extension;
    let nextMime = row.mime_type;
    const now = nowIso();
    const changed: string[] = [];

    if (body.name !== undefined) {
      let cleaned = sanitizeFileName(body.name);
      if (!extensionOf(cleaned) && row.extension) cleaned = `${cleaned}.${row.extension}`;
      assertAllowedFile(cleaned, 1);
      nextName = cleaned;
      nextExtension = extensionOf(cleaned);
      nextMime = mimeForName(cleaned);
      if (nextName !== row.name) changed.push('name');
    }

    let nextFolder = row.folder_id ?? null;
    if (body.folderId !== undefined) {
      nextFolder = body.folderId ?? null;
      if (nextFolder) await assertFolderOwned(db, user.id, nextFolder);
      if (nextFolder !== (row.folder_id ?? null)) changed.push('folder');
    }

    let nextStarred = Boolean(Number(row.is_starred));
    if (body.isStarred !== undefined && body.isStarred !== nextStarred) {
      nextStarred = body.isStarred;
      changed.push('star');
    }

    await db.run(
      `UPDATE files SET name = ?, extension = ?, mime_type = ?, folder_id = ?, is_starred = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [nextName, nextExtension, nextMime, nextFolder, nextStarred ? 1 : 0, now, row.id, user.id]
    );

    if (changed.includes('star')) {
      await writeAudit(db, {
        userId: user.id,
        action: nextStarred ? 'file.starred' : 'file.unstarred',
        targetType: 'file',
        targetId: row.id,
        ip: clientIp(req),
        userAgent: userAgent(req)
      });
    }
    if (changed.includes('name')) {
      await writeAudit(db, {
        userId: user.id,
        action: 'file.renamed',
        targetType: 'file',
        targetId: row.id,
        ip: clientIp(req),
        userAgent: userAgent(req),
        metadata: { from: row.name, to: nextName }
      });
    }
    if (changed.includes('folder')) {
      await writeAudit(db, {
        userId: user.id,
        action: 'file.moved',
        targetType: 'file',
        targetId: row.id,
        ip: clientIp(req),
        userAgent: userAgent(req),
        metadata: { fromFolder: row.folder_id ?? null, toFolder: nextFolder }
      });
    }

    const updated = await getOwnedFile(db, user.id, row.id);
    res.json({ file: mapFile(updated) });
  })
);

// ── Trash ────────────────────────────────────────────────────────────────────
filesRouter.delete(
  '/:id',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const row = await getOwnedFile(db, user.id, String(req.params.id));
    if (row.deleted_at) {
      res.json({ ok: true, alreadyTrashed: true });
      return;
    }
    const batch = newBatchId();
    const now = nowIso();
    await db.run(
      'UPDATE files SET deleted_at = ?, deleted_batch = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      [now, batch, now, row.id, user.id]
    );
    await writeAudit(db, {
      userId: user.id,
      action: 'file.trashed',
      targetType: 'file',
      targetId: row.id,
      ip: clientIp(req),
      userAgent: userAgent(req),
      metadata: { name: row.name, sizeBytes: Number(row.size_bytes) }
    });
    res.json({ ok: true, batchId: batch });
  })
);

filesRouter.post(
  '/:id/restore',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const row = await getOwnedFile(db, user.id, String(req.params.id));
    if (!row.deleted_at) {
      res.json({ ok: true, file: mapFile(row) });
      return;
    }

    let folderId = row.folder_id ?? null;
    if (folderId) {
      const folder = await db.get<{ deleted_at: string | null }>(
        'SELECT deleted_at FROM folders WHERE id = ? AND user_id = ?',
        [folderId, user.id]
      );
      if (!folder || folder.deleted_at) folderId = null;
    }
    const now = nowIso();
    await db.run(
      'UPDATE files SET deleted_at = NULL, deleted_batch = NULL, folder_id = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      [folderId, now, row.id, user.id]
    );
    await writeAudit(db, {
      userId: user.id,
      action: 'file.restored',
      targetType: 'file',
      targetId: row.id,
      ip: clientIp(req),
      userAgent: userAgent(req)
    });
    const updated = await getOwnedFile(db, user.id, row.id);
    res.json({ ok: true, file: mapFile(updated) });
  })
);

// ── Permanent delete (only files already in trash) ───────────────────────────
filesRouter.delete(
  '/:id/permanent',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const row = await getOwnedFile(db, user.id, String(req.params.id));
    if (!row.deleted_at) {
      throw new HttpError(400, 'not_trashed', 'Move this file to the trash before deleting it permanently.');
    }
    await storage()
      .delete(row.storage_key)
      .catch(() => undefined);
    await db.run('DELETE FROM files WHERE id = ? AND user_id = ?', [row.id, user.id]);
    await writeAudit(db, {
      userId: user.id,
      action: 'file.purged',
      targetType: 'file',
      targetId: row.id,
      ip: clientIp(req),
      userAgent: userAgent(req),
      metadata: { name: row.name }
    });
    res.json({ ok: true });
  })
);

// ── Signed access URLs ───────────────────────────────────────────────────────
filesRouter.get(
  '/:id/url',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const row = await getOwnedFile(db, user.id, String(req.params.id));
    if (row.deleted_at) throw notFound('File not found.');
    const disposition = String(req.query.disposition ?? 'inline') === 'attachment' ? 'attachment' : 'inline';
    const signed = await storage().signedUrl(row.storage_key, {
      filename: row.name,
      contentType: row.mime_type,
      disposition,
      ttlSeconds: config.security.signedUrlTtlSeconds
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ url: signed.url, expiresAt: signed.expiresAt, provider: signed.provider, file: mapFile(row) });
  })
);

filesRouter.get(
  '/:id/download',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const row = await getOwnedFile(db, user.id, String(req.params.id));
    if (row.deleted_at) throw notFound('File not found.');
    const signed = await storage().signedUrl(row.storage_key, {
      filename: row.name,
      contentType: row.mime_type,
      disposition: 'attachment',
      ttlSeconds: config.security.signedUrlTtlSeconds
    });
    await writeAudit(db, {
      userId: user.id,
      action: 'file.downloaded',
      targetType: 'file',
      targetId: row.id,
      ip: clientIp(req),
      userAgent: userAgent(req),
      metadata: { name: row.name }
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ url: signed.url, expiresAt: signed.expiresAt, provider: signed.provider });
  })
);
