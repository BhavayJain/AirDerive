import { Router } from 'express';
import { getDb } from '../db';
import { route } from '../lib/http';
import { currentUser } from '../middleware/auth';
import { FILE_COLUMNS, mapFile, type FileRow } from '../services/files';
import { buildStorageSummary } from './storage';

export const dashboardRouter = Router();

dashboardRouter.get(
  '/',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);

    const [summary, recent, opened, starred] = await Promise.all([
      buildStorageSummary(user.id, user.quotaBytes),
      db.all<FileRow>(
        `SELECT ${FILE_COLUMNS} FROM files f WHERE f.user_id = ? AND f.deleted_at IS NULL
         ORDER BY f.updated_at DESC LIMIT 6`,
        [user.id]
      ),
      db.all<FileRow>(
        `SELECT ${FILE_COLUMNS} FROM files f
         WHERE f.user_id = ? AND f.deleted_at IS NULL AND f.opened_at IS NOT NULL
         ORDER BY f.opened_at DESC LIMIT 6`,
        [user.id]
      ),
      db.all<FileRow>(
        `SELECT ${FILE_COLUMNS} FROM files f
         WHERE f.user_id = ? AND f.deleted_at IS NULL AND f.is_starred = 1
         ORDER BY f.updated_at DESC LIMIT 4`,
        [user.id]
      )
    ]);

    res.json({
      storage: summary,
      recentFiles: recent.map(mapFile),
      recentlyOpened: opened.map(mapFile),
      starredFiles: starred.map(mapFile)
    });
  })
);
