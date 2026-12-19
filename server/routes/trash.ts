import { Router } from 'express';
import { getDb, nowIso } from '../db';
import { notFound, route, clientIp, userAgent } from '../lib/http';
import { currentUser } from '../middleware/auth';
import { writeAudit } from '../services/audit';
import { FILE_COLUMNS, mapFile, mapFolder, type FileRow, type FolderRow } from '../services/files';
import { storage } from '../services/storage';

export const trashRouter = Router();

interface TrashBatch {
  batchId: string;
  deletedAt: string;
  items: (
    | { type: 'file'; file: ReturnType<typeof mapFile> }
    | { type: 'folder'; folder: ReturnType<typeof mapFolder>; fileCount: number }
  )[];
  fileCount: number;
  folderCount: number;
  totalBytes: number;
}

trashRouter.get(
  '/',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);

    const files = await db.all<FileRow>(
      `SELECT ${FILE_COLUMNS} FROM files f WHERE f.user_id = ? AND f.deleted_at IS NOT NULL
       ORDER BY f.deleted_at DESC LIMIT 500`,
      [user.id]
    );
    const folders = await db.all<FolderRow>(
      `SELECT id, user_id, name, parent_id, created_at, updated_at, deleted_at, deleted_batch
       FROM folders WHERE user_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 500`,
      [user.id]
    );

    const batches = new Map<string, TrashBatch>();
    const ensure = (batchId: string, deletedAt: string): TrashBatch => {
      let batch = batches.get(batchId);
      if (!batch) {
        batch = { batchId, deletedAt, items: [], fileCount: 0, folderCount: 0, totalBytes: 0 };
        batches.set(batchId, batch);
      }
      return batch;
    };

    const filesByBatch = new Map<string, FileRow[]>();
    for (const file of files) {
      if (!file.deleted_batch) continue;
      const list = filesByBatch.get(file.deleted_batch) ?? [];
      list.push(file);
      filesByBatch.set(file.deleted_batch, list);
    }

    const foldersByBatch = new Map<string, FolderRow[]>();
    for (const folder of folders) {
      if (!folder.deleted_batch) continue;
      const list = foldersByBatch.get(folder.deleted_batch) ?? [];
      list.push(folder);
      foldersByBatch.set(folder.deleted_batch, list);
    }

    const batchIds = new Set<string>([...filesByBatch.keys(), ...foldersByBatch.keys()]);
    for (const batchId of batchIds) {
      const batchFiles = filesByBatch.get(batchId) ?? [];
      const batchFolders = foldersByBatch.get(batchId) ?? [];
      const deletedAt =
        [...batchFiles.map((f) => f.deleted_at), ...batchFolders.map((f) => f.deleted_at)]
          .filter((value): value is string => Boolean(value))
          .sort()
          .pop() ?? nowIso();
      const batch = ensure(batchId, deletedAt);
      const folderIds = new Set(batchFolders.map((folder) => folder.id));

      for (const folder of batchFolders) {
        const parentInsideBatch = folder.parent_id ? folderIds.has(folder.parent_id) : false;
        if (parentInsideBatch) continue;
        const fileCount = batchFiles.filter((file) => file.folder_id && isInside(file.folder_id, folder, batchFolders)).length;
        batch.items.push({ type: 'folder', folder: mapFolder(folder), fileCount });
        batch.folderCount += 1;
      }
      for (const file of batchFiles) {
        if (file.folder_id && folderIds.has(file.folder_id)) continue;
        batch.items.push({ type: 'file', file: mapFile(file) });
        batch.fileCount += 1;
        batch.totalBytes += Number(file.size_bytes);
      }
      // Files nested in trashed folders are still counted for size/restore.
      for (const file of batchFiles) {
        if (file.folder_id && folderIds.has(file.folder_id)) {
          batch.totalBytes += Number(file.size_bytes);
        }
      }
    }

    const ordered = [...batches.values()].sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : -1));
    res.json({
      batches: ordered,
      totalFiles: files.length,
      totalFolders: folders.length,
      retentionDays: 30
    });
  })
);

function isInside(folderId: string, folder: FolderRow, folders: FolderRow[]): boolean {
  let cursor: string | null = folderId;
  let guard = 0;
  while (cursor && guard < 100) {
    guard += 1;
    if (cursor === folder.id) return true;
    const parent = folders.find((candidate) => candidate.id === cursor);
    cursor = parent?.parent_id ?? null;
  }
  return false;
}

// Restore an entire deletion batch.
trashRouter.post(
  '/:batch/restore',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const batch = String(req.params.batch);
    const now = nowIso();

    const files = await db.all<{ id: string; folder_id: string | null }>(
      'SELECT id, folder_id FROM files WHERE user_id = ? AND deleted_batch = ? AND deleted_at IS NOT NULL',
      [user.id, batch]
    );
    const folders = await db.all<{ id: string; parent_id: string | null }>(
      'SELECT id, parent_id FROM folders WHERE user_id = ? AND deleted_batch = ? AND deleted_at IS NOT NULL',
      [user.id, batch]
    );
    if (files.length === 0 && folders.length === 0) {
      throw notFound('Nothing to restore for that deletion.');
    }

    let restoredFiles = 0;
    let restoredFolders = 0;
    await db.tx(async (tx) => {
      await tx.run(
        'UPDATE folders SET deleted_at = NULL, deleted_batch = NULL, updated_at = ? WHERE user_id = ? AND deleted_batch = ?',
        [now, user.id, batch]
      );
      restoredFolders = folders.length;
      // Detach restored folders whose parent is still deleted or gone.
      for (const folder of folders) {
        if (!folder.parent_id) continue;
        const parent = await tx.get<{ deleted_at: string | null }>(
          'SELECT deleted_at FROM folders WHERE id = ? AND user_id = ?',
          [folder.parent_id, user.id]
        );
        if (!parent || parent.deleted_at) {
          await tx.run('UPDATE folders SET parent_id = NULL WHERE id = ? AND user_id = ?', [folder.id, user.id]);
        }
      }
      await tx.run(
        'UPDATE files SET deleted_at = NULL, deleted_batch = NULL, updated_at = ? WHERE user_id = ? AND deleted_batch = ?',
        [now, user.id, batch]
      );
      restoredFiles = files.length;
      for (const file of files) {
        if (!file.folder_id) continue;
        const folder = await tx.get<{ deleted_at: string | null }>(
          'SELECT deleted_at FROM folders WHERE id = ? AND user_id = ?',
          [file.folder_id, user.id]
        );
        if (!folder || folder.deleted_at) {
          await tx.run('UPDATE files SET folder_id = NULL WHERE id = ? AND user_id = ?', [file.id, user.id]);
        }
      }
    });

    await writeAudit(db, {
      userId: user.id,
      action: 'trash.restored',
      targetType: 'batch',
      targetId: batch,
      ip: clientIp(req),
      userAgent: userAgent(req),
      metadata: { files: restoredFiles, folders: restoredFolders }
    });

    res.json({ ok: true, restoredFiles, restoredFolders });
  })
);

// Permanently delete an entire deletion batch.
trashRouter.delete(
  '/:batch',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const batch = String(req.params.batch);

    const files = await db.all<{ id: string; storage_key: string }>(
      'SELECT id, storage_key FROM files WHERE user_id = ? AND deleted_batch = ?',
      [user.id, batch]
    );
    const folders = await db.all<{ id: string }>(
      'SELECT id FROM folders WHERE user_id = ? AND deleted_batch = ?',
      [user.id, batch]
    );
    if (files.length === 0 && folders.length === 0) {
      throw notFound('Nothing to delete for that deletion.');
    }

    const driver = storage();
    for (const file of files) {
      await driver.delete(file.storage_key).catch(() => undefined);
    }
    await db.run('DELETE FROM files WHERE user_id = ? AND deleted_batch = ?', [user.id, batch]);
    await db.run('DELETE FROM folders WHERE user_id = ? AND deleted_batch = ?', [user.id, batch]);

    await writeAudit(db, {
      userId: user.id,
      action: 'trash.purged',
      targetType: 'batch',
      targetId: batch,
      ip: clientIp(req),
      userAgent: userAgent(req),
      metadata: { files: files.length, folders: folders.length }
    });

    res.json({ ok: true, deletedFiles: files.length, deletedFolders: folders.length });
  })
);
