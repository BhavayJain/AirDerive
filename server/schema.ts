import type { Database } from './db';

/**
 * Schema DDL shared by SQLite and PostgreSQL.
 * All identifiers are explicit text UUIDs generated in application code,
 * timestamps are ISO-8601 UTC strings and sizes use DOUBLE PRECISION.
 */
const STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    quota_bytes DOUBLE PRECISION NOT NULL,
    email_verified_at TEXT,
    password_changed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    ip TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS email_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    deleted_batch TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    extension TEXT NOT NULL DEFAULT '',
    mime_type TEXT NOT NULL,
    size_bytes DOUBLE PRECISION NOT NULL,
    storage_key TEXT NOT NULL,
    checksum_sha256 TEXT,
    is_starred INTEGER NOT NULL DEFAULT 0,
    scan_status TEXT NOT NULL DEFAULT 'skipped',
    scan_detail TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    opened_at TEXT,
    deleted_at TEXT,
    deleted_batch TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS share_links (
    id TEXT PRIMARY KEY,
    file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    password_hash TEXT,
    expires_at TEXT,
    allow_download INTEGER NOT NULL DEFAULT 1,
    revoked_at TEXT,
    view_count INTEGER NOT NULL DEFAULT 0,
    download_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    last_accessed_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS upload_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    folder_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    extension TEXT NOT NULL DEFAULT '',
    mime_type TEXT NOT NULL,
    size_bytes DOUBLE PRECISION NOT NULL,
    chunk_size DOUBLE PRECISION NOT NULL,
    parts_total INTEGER NOT NULL,
    storage_key TEXT NOT NULL,
    upload_id TEXT,
    parts_state TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    completed_file_id TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    action TEXT NOT NULL,
    target_type TEXT,
    target_id TEXT,
    ip TEXT,
    user_agent TEXT,
    metadata TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash)`,
  `CREATE INDEX IF NOT EXISTS idx_email_tokens_user ON email_tokens(user_id, type)`,
  `CREATE INDEX IF NOT EXISTS idx_folders_user ON folders(user_id, parent_id)`,
  `CREATE INDEX IF NOT EXISTS idx_files_user ON files(user_id, deleted_at)`,
  `CREATE INDEX IF NOT EXISTS idx_files_folder ON files(user_id, folder_id)`,
  `CREATE INDEX IF NOT EXISTS idx_files_opened ON files(user_id, opened_at)`,
  `CREATE INDEX IF NOT EXISTS idx_share_links_file ON share_links(file_id)`,
  `CREATE INDEX IF NOT EXISTS idx_share_links_user ON share_links(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_share_links_token ON share_links(token)`,
  `CREATE INDEX IF NOT EXISTS idx_upload_sessions_user ON upload_sessions(user_id, completed_file_id)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id, created_at)`
];

export async function migrate(db: Database): Promise<void> {
  for (const statement of STATEMENTS) {
    await db.exec(statement);
  }
}
