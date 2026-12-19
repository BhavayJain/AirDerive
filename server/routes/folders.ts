import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, nowIso } from '../db';
import { HttpError, conflict, notFound, parse, route } from '../lib/http';
import { clientIp, userAgent } from '../lib/http';
import { currentUser } from '../middleware/auth';
import { writeAudit } from '../services/audit';
import { FOLDER_COLUMNS, assertFolderOwned, mapFolder, newBatchId, type FolderRow } from '../services/files';
import { storage } from '../services/storage';

export const foldersRouter = Router();

const folderNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a folder name.')
  .max(120, 'Folder names are limited to 120 characters.')
  .transform((value) => value.replace(/[\\/\u0000-\u001f]/g, '').trim())
  .refine((value) => value.length > 0, 'Enter a folder name.');

async function assertUniqueSibling(userId: string, parentId: string | null, name: string, ignoreId?: string) {
  const db = getDb();
  const result = parentId
    ? await db.get<{ id: string }>(
        `SELECT id FROM folders WHERE user_id = ? AND parent_id = ? AND deleted_at IS NULL AND lower(name) = lower(?)`,
        [userId, parentId, name]
      )
    : await db.get<{ id: string }>(
        `SELECT id FROM folders WHERE user_id = ? AND parent_id IS NULL AND deleted_at IS NULL AND lower(name) = lower(?)`,
        [userId, name]
      );
  if (result && result.id !== ignoreId) {
    throw conflict('A folder with that name already exists here.');
  }
}

async function descendantIds(userId: string, folderId: string): Promise<string[]> {
  const db = getDb();
  const rows = await db.all<{ id: string }>(
    `WITH RECURSIVE sub(id) AS (
       SELECT id FROM folders WHERE id = ? AND user_id = ?
       UNION ALL
       SELECT f.id FROM folders f JOIN sub ON f.parent_id = sub.id
     ) SELECT id FROM sub`,
    [folderId, userId]
  );
  return rows.map((row) => row.id);
}

async function depthOf(userId: string, folderId: string | null): Promise<number> {
  const db = getDb();
  let depth = 0;
  let current = folderId;
  const seen = new Set<string>();
  while (current && depth < 100) {
    if (seen.has(current)) break;
    seen.add(current);
    const row = await db.get<{ parent_id: string | null }>(
      'SELECT parent_id FROM folders WHERE id = ? AND user_id = ?',
      [current, userId]
    );
    if (!row) break;
    current = row.parent_id ?? null;
    depth += 1;
  }
  return depth;
}

// ── List ─────────────────────────────────────────────────────────────────────
foldersRouter.get(
  '/',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const scope = String(req.query.scope ?? 'children');

    if (scope === 'tree') {
      const rows = await db.all<{ id: string; name: string; parent_id: string | null }>(
        `SELECT id, name, parent_id FROM folders WHERE user_id = ? AND deleted_at IS NULL
         ORDER BY lower(name) ASC`,
        [user.id]
      );
      res.json({
        folders: rows.map((row) => ({ id: row.id, name: row.name, parentId: row.parent_id ?? null }))
      });
      return;
    }

    const parentParam = req.query.parentId;
    const parentId =
      parentParam === undefined || parentParam === 'root' || parentParam === ''
        ? null
        : String(parentParam);
    if (parentId) await assertFolderOwned(db, user.id, parentId);

    const rows = parentId
      ? await db.all<FolderRow & { file_count: number; folder_count: number }>(
          `SELECT ${FOLDER_COLUMNS.split(',')
            .map((column) => `fo.${column.trim()}`)
            .join(', ')},
            (SELECT COUNT(*) FROM files fi WHERE fi.folder_id = fo.id AND fi.deleted_at IS NULL) AS file_count,
            (SELECT COUNT(*) FROM folders ch WHERE ch.parent_id = fo.id AND ch.deleted_at IS NULL) AS folder_count
           FROM folders fo
           WHERE fo.user_id = ? AND fo.parent_id = ? AND fo.deleted_at IS NULL
           ORDER BY lower(fo.name) ASC`,
          [user.id, parentId]
        )
      : await db.all<FolderRow & { file_count: number; folder_count: number }>(
          `SELECT ${FOLDER_COLUMNS.split(',')
            .map((column) => `fo.${column.trim()}`)
            .join(', ')},
            (SELECT COUNT(*) FROM files fi WHERE fi.folder_id = fo.id AND fi.deleted_at IS NULL) AS file_count,
            (SELECT COUNT(*) FROM folders ch WHERE ch.parent_id = fo.id AND ch.deleted_at IS NULL) AS folder_count
           FROM folders fo
           WHERE fo.user_id = ? AND fo.parent_id IS NULL AND fo.deleted_at IS NULL
           ORDER BY lower(fo.name) ASC`,
          [user.id]
        );

    let breadcrumbs: { id: string; name: string }[] = [];
    if (parentId) {
      const chain: { id: string; name: string }[] = [];
      let cursor: string | null = parentId;
      let guard = 0;
      while (cursor && guard < 100) {
        guard += 1;
        const row = await db.get<{ id: string; name: string; parent_id: string | null }>(
          'SELECT id, name, parent_id FROM folders WHERE id = ? AND user_id = ?',
          [cursor, user.id]
        );
        if (!row) break;
        chain.unshift({ id: row.id, name: row.name });
        cursor = row.parent_id ?? null;
      }
      breadcrumbs = chain;
    }

    res.json({ folders: rows.map(mapFolder), breadcrumbs });
  })
);

// ── Create ───────────────────────────────────────────────────────────────────
foldersRouter.post(
  '/',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const body = parse(
      z.object({ name: folderNameSchema, parentId: z.string().uuid().nullable().optional() }),
      req.body ?? {}
    );
    const parentId = body.parentId ?? null;
    if (parentId) await assertFolderOwned(db, user.id, parentId);
    await assertUniqueSibling(user.id, parentId, body.name);

    const id = crypto.randomUUID();
    const now = nowIso();
    await db.run(
      `INSERT INTO folders (id, user_id, name, parent_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
      [id, user.id, body.name, parentId, now, now]
    );
    await writeAudit(db, {
      userId: user.id,
      action: 'folder.created',
      targetType: 'folder',
      targetId: id,
      ip: clientIp(req),
      userAgent: userAgent(req),
      metadata: { name: body.name, parentId }
    });
    const row = await db.get<FolderRow>('SELECT * FROM folders WHERE id = ?', [id]);
    res.status(201).json({ folder: mapFolder(row as FolderRow) });
  })
);

// ── Update (rename / move) ───────────────────────────────────────────────────
foldersRouter.patch(
  '/:id',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const folderId = String(req.params.id);
    const body = parse(
      z.object({ name: folderNameSchema.optional(), parentId: z.string().uuid().nullable().optional() }),
      req.body ?? {}
    );

    const row = await db.get<FolderRow>(
      'SELECT * FROM folders WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
      [folderId, user.id]
    );
    if (!row) throw notFound('Folder not found.');

    const nextName = body.name ?? row.name;
    const nextParent = body.parentId === undefined ? row.parent_id ?? null : body.parentId;

    if (nextParent) {
      if (nextParent === folderId) throw HttpError as any;
    }

    if (nextParent !== null) {
      if (nextParent === folderId) {
        throw new HttpError(400, 'invalid_move', 'A folder cannot be moved into itself.');
      }
      await assertFolderOwned(db, user.id, nextParent);
      // Prevent cycles: the destination must not be a descendant of this folder.
      const descendants = await descendantIds(user.id, folderId);
      if (descendants.includes(nextParent)) {
        throw new HttpError(400, 'invalid_move', 'A folder cannot be moved into one of its own subfolders.');
      }
      if ((await depthOf(user.id, nextParent)) >= 48) {
        throw new HttpError(400, 'too_deep', 'Folders can be nested at most 48 levels deep.');
      }
    }

    if (nextParent !== (row.parent_id ?? null) || nextName.toLowerCase() !== row.name.toLowerCase()) {
      await assertUniqueSibling(user.id, nextParent, nextName, folderId);
    }

    const now = nowIso();
    await db.run('UPDATE folders SET name = ?, parent_id = ?, updated_at = ? WHERE id = ? AND user_id = ?', [
      nextName,
      nextParent,
      now,
      folderId,
      user.id
    ]);

    const moved = nextParent !== (row.parent_id ?? null);
    await writeAudit(db, {
      userId: user.id,
      action: moved ? 'folder.moved' : 'folder.renamed',
      targetType: 'folder',
      targetId: folderId,
      ip: clientIp(req),
      userAgent: userAgent(req),
      metadata: { name: nextName, parentId: nextParent }
    });

    const updated = await db.get<FolderRow>('SELECT * FROM folders WHERE id = ?', [folderId]);
    res.json({ folder: mapFolder(updated as FolderRow) });
  })
);

// ── Trash (recursive) ────────────────────────────────────────────────────────
foldersRouter.delete(
  '/:id',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const folderId = String(req.params.id);
    const row = await db.get<FolderRow>(
      'SELECT * FROM folders WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
      [folderId, user.id]
    );
    if (!row) throw notFound('Folder not found.');

    const ids = await descendantIds(user.id, folderId);
    const batch = newBatchId();
    const now = nowIso();
    const placeholders = ids.map(() => '?').join(',');

    let trashedFiles = 0;
    await db.tx(async (tx) => {
      await tx.run(
        `UPDATE folders SET deleted_at = ?, deleted_batch = ?, updated_at = ? WHERE user_id = ? AND id IN (${placeholders}) AND deleted_at IS NULL`,
        [now, batch, now, user.id, ...ids]
      );
      trashedFiles = await tx.run(
        `UPDATE files SET deleted_at = ?, deleted_batch = ?, updated_at = ? WHERE user_id = ? AND folder_id IN (${placeholders}) AND deleted_at IS NULL`,
        [now, batch, now, user.id, ...ids]
      );
    });

    await writeAudit(db, {
      userId: user.id,
      action: 'folder.trashed',
      targetType: 'folder',
      targetId: folderId,
      ip: clientIp(req),
      userAgent: userAgent(req),
      metadata: { folders: ids.length, files: trashedFiles }
    });

    res.json({ ok: true, batchId: batch, folders: ids.length, files: trashedFiles });
  })
);

// ── Purge (permanent) ────────────────────────────────────────────────────────
foldersRouter.delete(
  '/:id/permanent',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const folderId = String(req.params.id);
    const row = await db.get<FolderRow>('SELECT * FROM folders WHERE id = ? AND user_id = ?', [folderId, user.id]);
    if (!row) throw notFound('Folder not found.');

    const ids = await descendantIds(user.id, folderId);
    const placeholders = ids.map(() => '?').join(',');
    const files = await db.all<{ id: string; storage_key: string }>(
      `SELECT id, storage_key FROM files WHERE user_id = ? AND folder_id IN (${placeholders})`,
      [user.id, ...ids]
    );

    for (const file of files) {
      await storage()
        .delete(file.storage_key)
        .catch(() => undefined);
    }
    await db.run(`DELETE FROM files WHERE user_id = ? AND folder_id IN (${placeholders})`, [user.id, ...ids]);
    await db.run(`DELETE FROM folders WHERE user_id = ? AND id IN (${placeholders})`, [user.id, ...ids]);

    await writeAudit(db, {
      userId: user.id,
      action: 'folder.purged',
      targetType: 'folder',
      targetId: folderId,
      ip: clientIp(req),
      userAgent: userAgent(req),
      metadata: { folders: ids.length, files: files.length }
    });

    res.json({ ok: true, folders: ids.length, files: files.length });
  })
);
