import { addDaysIso, getDb, nowIso } from '../db';
import { TRASH_RETENTION_DAYS } from './files';
import { storage } from './storage';

/** Removes expired upload sessions, old trash items and stale tokens/sessions. */
export async function runCleanup(): Promise<{ expiredUploads: number; purgedFiles: number; purgedFolders: number }> {
  const db = getDb();
  const driver = storage();
  const now = nowIso();
  const trashCutoff = addDaysIso(-TRASH_RETENTION_DAYS);

  const uploads = await db.all<{ id: string; storage_key: string; upload_id: string | null }>(
    `SELECT id, storage_key, upload_id FROM upload_sessions
     WHERE completed_file_id IS NULL AND expires_at <= ? LIMIT 200`,
    [now]
  );
  for (const upload of uploads) {
    if (upload.upload_id) {
      await driver.abortMultipart(upload.storage_key, upload.upload_id).catch(() => undefined);
    }
    await db.run('DELETE FROM upload_sessions WHERE id = ?', [upload.id]);
  }

  const staleFiles = await db.all<{ id: string; storage_key: string }>(
    'SELECT id, storage_key FROM files WHERE deleted_at IS NOT NULL AND deleted_at <= ? LIMIT 500',
    [trashCutoff]
  );
  for (const file of staleFiles) {
    await driver.delete(file.storage_key).catch(() => undefined);
  }
  let purgedFiles = 0;
  if (staleFiles.length > 0) {
    const placeholders = staleFiles.map(() => '?').join(',');
    purgedFiles = await db.run(`DELETE FROM files WHERE id IN (${placeholders})`, staleFiles.map((file) => file.id));
  }

  const purgedFolders = await db.run(
    'DELETE FROM folders WHERE deleted_at IS NOT NULL AND deleted_at <= ?',
    [trashCutoff]
  );
  await db.run('DELETE FROM email_tokens WHERE expires_at <= ?', [addDaysIso(-2)]);
  await db.run('DELETE FROM sessions WHERE expires_at <= ? OR (revoked_at IS NOT NULL AND revoked_at <= ?)', [
    now,
    trashCutoff
  ]);

  return { expiredUploads: uploads.length, purgedFiles, purgedFolders };
}

export function startCleanupJob(): NodeJS.Timeout {
  const timer = setInterval(() => {
    runCleanup().catch((error) => console.error('[cleanup] failed', error));
  }, 60 * 60 * 1000);
  timer.unref?.();
  return timer;
}
