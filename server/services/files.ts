import crypto from 'node:crypto';
import type { Database } from '../db';
import { notFound } from '../lib/http';
import { kindForExtension, previewKindForExtension, type FileKind, type PreviewKind } from '../lib/security';

export const TRASH_RETENTION_DAYS = 30;

export interface FileRow {
  id: string;
  user_id: string;
  folder_id: string | null;
  name: string;
  extension: string;
  mime_type: string;
  size_bytes: number;
  storage_key: string;
  checksum_sha256: string | null;
  is_starred: number | boolean;
  scan_status: string;
  scan_detail: string | null;
  created_at: string;
  updated_at: string;
  opened_at: string | null;
  deleted_at: string | null;
  deleted_batch: string | null;
  share_count?: number | string | null;
}

export interface FileDTO {
  id: string;
  name: string;
  extension: string;
  mimeType: string;
  sizeBytes: number;
  kind: FileKind;
  previewKind: PreviewKind;
  folderId: string | null;
  isStarred: boolean;
  scanStatus: string;
  scanDetail: string | null;
  checksumSha256: string | null;
  createdAt: string;
  updatedAt: string;
  openedAt: string | null;
  deletedAt: string | null;
  shareCount: number;
}

export const FILE_COLUMNS = `f.id, f.user_id, f.folder_id, f.name, f.extension, f.mime_type, f.size_bytes,
  f.storage_key, f.checksum_sha256, f.is_starred, f.scan_status, f.scan_detail, f.created_at,
  f.updated_at, f.opened_at, f.deleted_at, f.deleted_batch`;

export function mapFile(row: FileRow): FileDTO {
  const extension = row.extension || '';
  return {
    id: row.id,
    name: row.name,
    extension,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    kind: kindForExtension(extension),
    previewKind: previewKindForExtension(extension),
    folderId: row.folder_id ?? null,
    isStarred: Boolean(Number(row.is_starred)),
    scanStatus: row.scan_status,
    scanDetail: row.scan_detail ?? null,
    checksumSha256: row.checksum_sha256 ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    openedAt: row.opened_at ?? null,
    deletedAt: row.deleted_at ?? null,
    shareCount: Number(row.share_count ?? 0)
  };
}

export const CATEGORY_META: { kind: FileKind; label: string }[] = [
  { kind: 'image', label: 'Images' },
  { kind: 'document', label: 'Documents' },
  { kind: 'pdf', label: 'PDFs' },
  { kind: 'spreadsheet', label: 'Spreadsheets' },
  { kind: 'presentation', label: 'Presentations' },
  { kind: 'video', label: 'Videos' },
  { kind: 'audio', label: 'Audio' },
  { kind: 'archive', label: 'Archives' },
  { kind: 'text', label: 'Text & data' },
  { kind: 'other', label: 'Other' }
];

export async function usedBytes(db: Database, userId: string): Promise<number> {
  const row = await db.get<{ used: number | string | null }>(
    'SELECT COALESCE(SUM(size_bytes), 0) AS used FROM files WHERE user_id = ? AND deleted_at IS NULL',
    [userId]
  );
  return Number(row?.used ?? 0);
}

export async function trashedBytes(db: Database, userId: string): Promise<{ bytes: number; count: number }> {
  const row = await db.get<{ bytes: number | string | null; count: number | string }>(
    'SELECT COALESCE(SUM(size_bytes), 0) AS bytes, COUNT(*) AS count FROM files WHERE user_id = ? AND deleted_at IS NOT NULL',
    [userId]
  );
  return { bytes: Number(row?.bytes ?? 0), count: Number(row?.count ?? 0) };
}

export async function getOwnedFile(db: Database, userId: string, fileId: string): Promise<FileRow> {
  const row = await db.get<FileRow>(`SELECT ${FILE_COLUMNS} FROM files f WHERE f.id = ? AND f.user_id = ?`, [
    fileId,
    userId
  ]);
  if (!row) throw notFound('File not found.');
  return row;
}

export async function assertFolderOwned(db: Database, userId: string, folderId: string): Promise<void> {
  const row = await db.get<{ id: string }>(
    'SELECT id FROM folders WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [folderId, userId]
  );
  if (!row) throw notFound('Folder not found.');
}

export function newBatchId(): string {
  return crypto.randomUUID();
}

export function encodeCursorValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return String(value);
}

export const FOLDER_COLUMNS = 'id, user_id, name, parent_id, created_at, updated_at, deleted_at, deleted_batch';

export interface FolderRow {
  id: string;
  user_id: string;
  name: string;
  parent_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  deleted_batch: string | null;
}

export interface FolderDTO {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  fileCount?: number;
  folderCount?: number;
}

export function mapFolder(row: FolderRow & { file_count?: number | string; folder_count?: number | string }): FolderDTO {
  return {
    id: row.id,
    name: row.name,
    parentId: row.parent_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
    ...(row.file_count !== undefined ? { fileCount: Number(row.file_count) } : {}),
    ...(row.folder_count !== undefined ? { folderCount: Number(row.folder_count) } : {})
  };
}
