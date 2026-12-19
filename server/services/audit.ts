import crypto from 'node:crypto';
import { nowIso, type Database } from '../db';

export interface AuditEntry {
  userId?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
}

export async function writeAudit(db: Database, entry: AuditEntry): Promise<void> {
  try {
    await db.run(
      `INSERT INTO audit_logs (id, user_id, action, target_type, target_id, ip, user_agent, metadata, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        entry.userId ?? null,
        entry.action,
        entry.targetType ?? null,
        entry.targetId ?? null,
        entry.ip ?? null,
        entry.userAgent ?? null,
        entry.metadata ? JSON.stringify(entry.metadata) : null,
        nowIso()
      ]
    );
  } catch (error) {
    // Audit logging must never break the primary request.
    console.error('[audit] failed to persist entry', entry.action, error);
  }
}

export interface AuditRecord {
  id: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  ip: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export async function listAuditLogs(db: Database, userId: string, limit: number): Promise<AuditRecord[]> {
  const rows = await db.all<{
    id: string;
    action: string;
    target_type: string | null;
    target_id: string | null;
    ip: string | null;
    user_agent: string | null;
    metadata: string | null;
    created_at: string;
  }>(
    `SELECT id, action, target_type, target_id, ip, user_agent, metadata, created_at
     FROM audit_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`,
    [userId, limit]
  );
  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    ip: row.ip,
    userAgent: row.user_agent,
    metadata: row.metadata ? safeParse(row.metadata) : null,
    createdAt: row.created_at
  }));
}

function safeParse(value: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
