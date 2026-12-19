import { Router } from 'express';
import { getDb } from '../db';
import { route } from '../lib/http';
import { kindForExtension } from '../lib/security';
import { currentUser } from '../middleware/auth';
import { CATEGORY_META, mapFile, type FileRow } from '../services/files';

export const storageRouter = Router();

interface CategoryBucket {
  kind: string;
  label: string;
  bytes: number;
  count: number;
  percentOfUsed: number;
  percentOfQuota: number;
}

export async function buildStorageSummary(userId: string, quotaBytes: number) {
  const db = getDb();

  const totals = await db.get<{ used: number | string | null; count: number | string }>(
    `SELECT COALESCE(SUM(size_bytes), 0) AS used, COUNT(*) AS count
     FROM files WHERE user_id = ? AND deleted_at IS NULL`,
    [userId]
  );
  const trash = await db.get<{ bytes: number | string | null; count: number | string }>(
    `SELECT COALESCE(SUM(size_bytes), 0) AS bytes, COUNT(*) AS count
     FROM files WHERE user_id = ? AND deleted_at IS NOT NULL`,
    [userId]
  );
  const folderRow = await db.get<{ count: number | string }>(
    'SELECT COUNT(*) AS count FROM folders WHERE user_id = ? AND deleted_at IS NULL',
    [userId]
  );
  const shareRow = await db.get<{ count: number | string }>(
    `SELECT COUNT(*) AS count FROM share_links sl
     JOIN files f ON f.id = sl.file_id
     WHERE sl.user_id = ? AND sl.revoked_at IS NULL AND f.deleted_at IS NULL
       AND (sl.expires_at IS NULL OR sl.expires_at > ?)`,
    [userId, new Date().toISOString()]
  );

  const usedBytes = Number(totals?.used ?? 0);
  const buckets = new Map<string, { bytes: number; count: number }>();
  for (const meta of CATEGORY_META) buckets.set(meta.kind, { bytes: 0, count: 0 });

  const rows = await db.all<{ extension: string; bytes: number | string | null; count: number | string }>(
    `SELECT extension, COALESCE(SUM(size_bytes), 0) AS bytes, COUNT(*) AS count
     FROM files WHERE user_id = ? AND deleted_at IS NULL GROUP BY extension`,
    [userId]
  );
  for (const row of rows) {
    const kind = kindForExtension(row.extension);
    const bucket = buckets.get(kind) ?? { bytes: 0, count: 0 };
    bucket.bytes += Number(row.bytes ?? 0);
    bucket.count += Number(row.count ?? 0);
    buckets.set(kind, bucket);
  }

  const categories: CategoryBucket[] = CATEGORY_META.map((meta) => {
    const bucket = buckets.get(meta.kind) ?? { bytes: 0, count: 0 };
    return {
      kind: meta.kind,
      label: meta.label,
      bytes: bucket.bytes,
      count: bucket.count,
      percentOfUsed: usedBytes > 0 ? (bucket.bytes / usedBytes) * 100 : 0,
      percentOfQuota: quotaBytes > 0 ? (bucket.bytes / quotaBytes) * 100 : 0
    };
  }).sort((a, b) => b.bytes - a.bytes);

  const largestRows = await db.all<FileRow>(
    `SELECT id, user_id, folder_id, name, extension, mime_type, size_bytes, storage_key, checksum_sha256,
            is_starred, scan_status, scan_detail, created_at, updated_at, opened_at, deleted_at, deleted_batch
     FROM files WHERE user_id = ? AND deleted_at IS NULL ORDER BY size_bytes DESC LIMIT 5`,
    [userId]
  );

  const availableBytes = Math.max(0, quotaBytes - usedBytes);
  return {
    usedBytes,
    quotaBytes,
    availableBytes,
    percentUsed: quotaBytes > 0 ? Math.min(100, (usedBytes / quotaBytes) * 100) : 0,
    fileCount: Number(totals?.count ?? 0),
    folderCount: Number(folderRow?.count ?? 0),
    activeShareCount: Number(shareRow?.count ?? 0),
    trashBytes: Number(trash?.bytes ?? 0),
    trashCount: Number(trash?.count ?? 0),
    categories,
    largestFiles: largestRows.map(mapFile)
  };
}

storageRouter.get(
  '/',
  route(async (req, res) => {
    const user = currentUser(req);
    res.json(await buildStorageSummary(user.id, user.quotaBytes));
  })
);
