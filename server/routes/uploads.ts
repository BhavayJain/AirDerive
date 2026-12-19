import crypto from 'node:crypto';
import express, { Router } from 'express';
import { z } from 'zod';
import { config, effectiveChunkBytes } from '../config';
import { addSecondsIso, getDb, nowIso } from '../db';
import { HttpError, clientIp, parse, route, userAgent } from '../lib/http';
import { consumeRateLimit } from '../lib/ratelimit';
import { assertAllowedFile, extensionOf, mimeForName, sanitizeFileName } from '../lib/security';
import { currentUser } from '../middleware/auth';
import { writeAudit } from '../services/audit';
import { assertFolderOwned, assertCleanScan, mapFile, newStorageKey, usedBytes, type FileRow } from '../services/files';
import { assertCleanScan as _unused } from '../services/scan';
import { scanStoredObject } from '../services/scan';
import { storage } from '../services/storage';

export const uploadsRouter = Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface UploadSessionRow {
  id: string;
  user_id: string;
  folder_id: string | null;
  name: string;
  extension: string;
  mime_type: string;
  size_bytes: number | string;
  chunk_size: number | string;
  parts_total: number | string;
  storage_key: string;
  upload_id: string | null;
  parts_state: string | null;
  created_at: string;
  expires_at: string;
  completed_file_id: string | null;
}

type PartsState = Record<string, { size: number; etag: string | null }>;

function parseParts(state: string | null): PartsState {
  if (!state) return {};
  try {
    const parsed = JSON.parse(state);
    return parsed && typeof parsed === 'object' ? (parsed as PartsState) : {};
  } catch {
    return {};
  }
}

function quotaError(used: number, quota: number, incoming: number): HttpError {
  return new HttpError(
    413,
    'quota_exceeded',
    'This upload would exceed your storage quota. Free up space or delete files from the trash and try again.',
    { usedBytes: used, quotaBytes: quota, incomingBytes: incoming, availableBytes: Math.max(0, quota - used) }
  );
}

async function insertFileRecord(params: {
  userId: string;
  quotaBytes: number;
  folderId: string | null;
  name: string;
  extension: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  sha256: string | null;
  scanStatus: string;
  scanDetail: string;
}): Promise<FileRow> {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = nowIso();
  await db.tx(async (tx) => {
    // Quota is re-checked inside the transaction using the database sum only.
    const used = await usedBytes(tx, params.userId);
    if (used + params.sizeBytes > params.quotaBytes) {
      throw quotaError(used, params.quotaBytes, params.sizeBytes);
    }
    await tx.run(
      `INSERT INTO files (id, user_id, folder_id, name, extension, mime_type, size_bytes, storage_key,
                          checksum_sha256, is_starred, scan_status, scan_detail, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
      [
        id,
        params.userId,
        params.folderId,
        params.name,
        params.extension,
        params.mimeType,
        params.sizeBytes,
        params.storageKey,
        params.sha256,
        params.scanStatus,
        params.scanDetail,
        now,
        now
      ]
    );
  });
  const row = await db.get<FileRow>(
    `SELECT id, user_id, folder_id, name, extension, mime_type, size_bytes, storage_key, checksum_sha256,
            is_starred, scan_status, scan_detail, created_at, updated_at, opened_at, deleted_at, deleted_batch
     FROM files WHERE id = ?`,
    [id]
  );
  if (!row) throw new Error('File row missing after insert');
  return row;
}

// ── Pending uploads (resume discovery) ───────────────────────────────────────
uploadsRouter.get(
  '/',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const rows = await db.all<UploadSessionRow>(
      `SELECT id, name, size_bytes, chunk_size, parts_total, parts_state, created_at, expires_at
       FROM upload_sessions
       WHERE user_id = ? AND completed_file_id IS NULL AND expires_at > ?
       ORDER BY created_at DESC LIMIT 50`,
      [user.id, nowIso()]
    );
    res.json({
      sessions: rows.map((row) => ({
        id: row.id,
        name: row.name,
        sizeBytes: Number(row.size_bytes),
        chunkSize: Number(row.chunk_size),
        partsTotal: Number(row.parts_total),
        uploadedParts: Object.keys(parseParts(row.parts_state)),
        createdAt: row.created_at,
        expiresAt: row.expires_at
      }))
    });
  })
);

// ── Single-shot streaming upload (small/medium files) ────────────────────────
uploadsRouter.post(
  '/single',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    consumeRateLimit({ key: `upload:${user.id}`, limit: 600, windowMs: 3_600_000 });

    const rawName = typeof req.query.name === 'string' ? req.query.name : '';
    if (!rawName.trim()) throw new HttpError(400, 'invalid_name', 'A file name is required.');
    const name = sanitizeFileName(rawName.slice(0, 255));
    const extension = extensionOf(name);

    const folderParam = typeof req.query.folderId === 'string' ? req.query.folderId : '';
    const folderId = folderParam && UUID_RE.test(folderParam) ? folderParam : null;
    if (folderId) await assertFolderOwned(db, user.id, folderId);

    const contentTypeHeader = String(req.headers['content-type'] ?? '').split(';')[0].trim();
    const mimeType = mimeForName(name, contentTypeHeader || undefined);

    const declared = Number(req.headers['content-length']);
    const knownLength = Number.isFinite(declared) && declared > 0 ? declared : undefined;
    assertAllowedFile(name, knownLength ?? 1);

    const used = await usedBytes(db, user.id);
    const remaining = user.quotaBytes - used;
    if (remaining <= 0) throw quotaError(used, user.quotaBytes, knownLength ?? 0);
    if (knownLength !== undefined && knownLength > remaining) throw quotaError(used, user.quotaBytes, knownLength);

    const key = newStorageKey();
    const maxBytes = Math.min(config.security.maxUploadBytes, remaining);

    let stored;
    try {
      stored = await storage().putStream(key, req, {
        contentType: mimeType,
        maxBytes,
        contentLength: knownLength
      });
    } catch (error) {
      if (error instanceof HttpError && error.code === 'file_too_large' && remaining < config.security.maxUploadBytes) {
        throw quotaError(used, user.quotaBytes, knownLength ?? remaining + 1);
      }
      throw error;
    }

    const scan = await scanStoredObject(key);
    if (scan.status === 'infected' || scan.status === 'error') {
      await storage()
        .delete(key)
        .catch(() => undefined);
      await writeAudit(db, {
        userId: user.id,
        action: 'file.upload_blocked',
        ip: clientIp(req),
        userAgent: userAgent(req),
        metadata: { name, sizeBytes: stored.size, scanStatus: scan.status, detail: scan.detail }
      });
      assertCleanScan(scan);
    }

    let row: FileRow;
    try {
      row = await insertFileRecord({
        userId: user.id,
        quotaBytes: user.quotaBytes,
        folderId,
        name,
        extension,
        mimeType,
        sizeBytes: stored.size,
        storageKey: key,
        sha256: stored.sha256,
        scanStatus: scan.status,
        scanDetail: scan.detail
      });
    } catch (error) {
      await storage()
        .delete(key)
        .catch(() => undefined);
      throw error;
    }

    await writeAudit(db, {
      userId: user.id,
      action: 'file.uploaded',
      targetType: 'file',
      targetId: row.id,
      ip: clientIp(req),
      userAgent: userAgent(req),
      metadata: { name, sizeBytes: stored.size, folderId, resumable: false, scanStatus: scan.status }
    });

    res.status(201).json({ file: mapFile(row) });
  })
);

// ── Multipart / resumable upload ─────────────────────────────────────────────
uploadsRouter.post(
  '/init',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    consumeRateLimit({ key: `upload-init:${user.id}`, limit: 2000, windowMs: 3_600_000 });

    const body = parse(
      z.object({
        name: z.string().trim().min(1, 'A file name is required.').max(255),
        sizeBytes: z
          .number()
          .int('File size must be a whole number of bytes.')
          .positive('The file is empty.')
          .max(config.security.maxUploadBytes, 'The file exceeds the maximum upload size.'),
        folderId: z.string().uuid().nullable().optional(),
        mimeType: z.string().max(120).optional()
      }),
      req.body ?? {}
    );

    const name = sanitizeFileName(body.name);
    assertAllowedFile(name, body.sizeBytes);
    const folderId = body.folderId ?? null;
    if (folderId) await assertFolderOwned(db, user.id, folderId);

    const used = await usedBytes(db, user.id);
    if (used + body.sizeBytes > user.quotaBytes) throw quotaError(used, user.quotaBytes, body.sizeBytes);

    const chunkSize = effectiveChunkBytes();
    const partsTotal = Math.ceil(body.sizeBytes / chunkSize);
    if (partsTotal < 1 || partsTotal > 10_000) {
      throw new HttpError(413, 'too_many_parts', 'The file is too large for resumable upload with the current chunk size.');
    }

    const mimeType = mimeForName(name, body.mimeType);
    const key = newStorageKey();
    const { uploadId } = await storage().initMultipart(key, mimeType);

    const id = crypto.randomUUID();
    const now = nowIso();
    const expiresAt = addSecondsIso(24 * 3600);
    await db.run(
      `INSERT INTO upload_sessions (id, user_id, folder_id, name, extension, mime_type, size_bytes, chunk_size,
                                    parts_total, storage_key, upload_id, parts_state, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, user.id, folderId, name, extensionOf(name), mimeType, body.sizeBytes, chunkSize, partsTotal, key, uploadId, '{}', now, expiresAt]
    );

    res.status(201).json({
      uploadId: id,
      name,
      sizeBytes: body.sizeBytes,
      chunkSize,
      partsTotal,
      mimeType,
      expiresAt
    });
  })
);

async function findSession(userId: string, uploadId: string): Promise<UploadSessionRow> {
  if (!UUID_RE.test(uploadId)) throw new HttpError(404, 'not_found', 'Upload not found.');
  const db = getDb();
  const row = await db.get<UploadSessionRow>(
    `SELECT id, user_id, folder_id, name, extension, mime_type, size_bytes, chunk_size, parts_total,
            storage_key, upload_id, parts_state, created_at, expires_at, completed_file_id
     FROM upload_sessions WHERE id = ? AND user_id = ?`,
    [uploadId, userId]
  );
  if (!row) throw new HttpError(404, 'not_found', 'Upload not found.');
  return row;
}

uploadsRouter.get(
  '/:id',
  route(async (req, res) => {
    const user = currentUser(req);
    const session = await findSession(user.id, String(req.params.id));
    const state = parseParts(session.parts_state);
    res.json({
      uploadId: session.id,
      name: session.name,
      sizeBytes: Number(session.size_bytes),
      chunkSize: Number(session.chunk_size),
      partsTotal: Number(session.parts_total),
      uploadedParts: Object.entries(state)
        .map(([partNumber, info]) => ({ partNumber: Number(partNumber), size: info.size }))
        .sort((a, b) => a.partNumber - b.partNumber),
      completedFileId: session.completed_file_id,
      expiresAt: session.expires_at,
      expired: new Date(session.expires_at).getTime() <= Date.now()
    });
  })
);

const partBody = express.raw({ type: () => true, limit: effectiveChunkBytes() + 64 * 1024 });

uploadsRouter.put(
  '/:id/parts/:partNumber',
  partBody,
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const session = await findSession(user.id, String(req.params.id));
    if (session.completed_file_id) throw new HttpError(409, 'upload_completed', 'This upload was already completed.');
    if (new Date(session.expires_at).getTime() <= Date.now()) {
      throw new HttpError(410, 'upload_expired', 'This upload session has expired. Start the upload again.');
    }
    if (!session.upload_id) throw new HttpError(409, 'upload_invalid', 'This upload session is missing parts state.');

    const totalBytes = Number(session.size_bytes);
    const chunkSize = Number(session.chunk_size);
    const partsTotal = Number(session.parts_total);
    const partNumber = Number(req.params.partNumber);
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > partsTotal) {
      throw new HttpError(400, 'invalid_part', 'Invalid part number.');
    }

    const expectedSize = partNumber < partsTotal ? chunkSize : totalBytes - chunkSize * (partsTotal - 1);
    const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (data.length !== expectedSize) {
      throw new HttpError(400, 'part_size_mismatch', 'The uploaded part does not match the expected chunk size.', {
        expectedSize,
        receivedSize: data.length
      });
    }

    const state = parseParts(session.parts_state);
    const existing = state[String(partNumber)];
    if (existing && existing.size === data.length) {
      // Idempotent retry of an already stored part.
      res.json({
        partNumber,
        size: existing.size,
        uploadedParts: Object.keys(state).length,
        partsTotal,
        reused: true
      });
      return;
    }

    const uploadedBytes = Object.values(state).reduce((sum, part) => sum + part.size, 0);
    if (uploadedBytes + data.length > totalBytes) {
      throw new HttpError(400, 'size_mismatch', 'Uploaded parts exceed the declared file size.');
    }

    const { etag } = await storage().uploadPart(session.storage_key, session.upload_id, partNumber, data);
    state[String(partNumber)] = { size: data.length, etag };
    await db.run('UPDATE upload_sessions SET parts_state = ? WHERE id = ? AND user_id = ?', [
      JSON.stringify(state),
      session.id,
      user.id
    ]);

    res.json({
      partNumber,
      size: data.length,
      uploadedParts: Object.keys(state).length,
      partsTotal,
      reused: false
    });
  })
);

uploadsRouter.post(
  '/:id/complete',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const session = await findSession(user.id, String(req.params.id));

    if (session.completed_file_id) {
      const existing = await db.get<FileRow>(
        `SELECT id, user_id, folder_id, name, extension, mime_type, size_bytes, storage_key, checksum_sha256,
                is_starred, scan_status, scan_detail, created_at, updated_at, opened_at, deleted_at, deleted_batch
         FROM files WHERE id = ? AND user_id = ?`,
        [session.completed_file_id, user.id]
      );
      if (existing) {
        res.json({ file: mapFile(existing), alreadyCompleted: true });
        return;
      }
    }
    if (new Date(session.expires_at).getTime() <= Date.now()) {
      throw new HttpError(410, 'upload_expired', 'This upload session has expired. Start the upload again.');
    }
    if (!session.upload_id) throw new HttpError(409, 'upload_invalid', 'This upload session is missing parts state.');

    const totalBytes = Number(session.size_bytes);
    const chunkSize = Number(session.chunk_size);
    const partsTotal = Number(session.parts_total);
    const state = parseParts(session.parts_state);
    const missing: number[] = [];
    const parts: { partNumber: number; etag: string | null }[] = [];
    let sum = 0;
    for (let partNumber = 1; partNumber <= partsTotal; partNumber += 1) {
      const entry = state[String(partNumber)];
      const expectedSize = partNumber < partsTotal ? chunkSize : totalBytes - chunkSize * (partsTotal - 1);
      if (!entry || entry.size !== expectedSize) {
        missing.push(partNumber);
        continue;
      }
      sum += entry.size;
      parts.push({ partNumber, etag: entry.etag });
    }
    if (missing.length > 0 || sum !== totalBytes) {
      throw new HttpError(409, 'incomplete_upload', 'Some parts are still missing. Resume the upload and retry.', {
        missingParts: missing,
        uploadedBytes: sum,
        sizeBytes: totalBytes
      });
    }

    const driver = storage();
    const stored = await driver.completeMultipart(session.storage_key, session.upload_id, parts, {
      contentType: session.mime_type,
      maxBytes: Math.min(config.security.maxUploadBytes, user.quotaBytes),
      expectedSize: totalBytes
    });

    const scan = await scanStoredObject(session.storage_key);
    if (scan.status === 'infected' || scan.status === 'error') {
      await driver.delete(session.storage_key).catch(() => undefined);
      await db.run('DELETE FROM upload_sessions WHERE id = ? AND user_id = ?', [session.id, user.id]);
      await writeAudit(db, {
        userId: user.id,
        action: 'file.upload_blocked',
        ip: clientIp(req),
        userAgent: userAgent(req),
        metadata: { name: session.name, sizeBytes: totalBytes, scanStatus: scan.status, detail: scan.detail }
      });
      assertCleanScan(scan);
    }

    let row: FileRow;
    try {
      row = await insertFileRecord({
        userId: user.id,
        quotaBytes: user.quotaBytes,
        folderId: session.folder_id ?? null,
        name: session.name,
        extension: session.extension,
        mimeType: session.mime_type,
        sizeBytes: stored.size,
        storageKey: session.storage_key,
        sha256: stored.sha256,
        scanStatus: scan.status,
        scanDetail: scan.detail
      });
    } catch (error) {
      await driver.delete(session.storage_key).catch(() => undefined);
      await db.run('DELETE FROM upload_sessions WHERE id = ? AND user_id = ?', [session.id, user.id]);
      throw error;
    }

    await db.run('UPDATE upload_sessions SET completed_file_id = ? WHERE id = ? AND user_id = ?', [
      row.id,
      session.id,
      user.id
    ]);

    await writeAudit(db, {
      userId: user.id,
      action: 'file.uploaded',
      targetType: 'file',
      targetId: row.id,
      ip: clientIp(req),
      userAgent: userAgent(req),
      metadata: { name: session.name, sizeBytes: totalBytes, resumable: true, parts: partsTotal, scanStatus: scan.status }
    });

    res.status(201).json({ file: mapFile(row) });
  })
);

uploadsRouter.delete(
  '/:id',
  route(async (req, res) => {
    const db = getDb();
    const user = currentUser(req);
    const session = await findSession(user.id, String(req.params.id));
    if (!session.completed_file_id && session.upload_id) {
      await storage()
        .abortMultipart(session.storage_key, session.upload_id)
        .catch(() => undefined);
    }
    await db.run('DELETE FROM upload_sessions WHERE id = ? AND user_id = ?', [session.id, user.id]);
    res.json({ ok: true });
  })
);
