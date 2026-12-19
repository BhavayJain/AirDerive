import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import pg from 'pg';
import { config } from './config';

const require = createRequire(import.meta.url);

export type Dialect = 'sqlite' | 'postgres';

export interface Database {
  dialect: Dialect;
  all<T = Record<string, any>>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = Record<string, any>>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<number>;
  exec(sql: string): Promise<void>;
  tx<T>(fn: (db: Database) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function normalizeParams(params: unknown[] = []): unknown[] {
  return params.map((value) => {
    if (value === undefined) return null;
    if (typeof value === 'boolean') return value ? 1 : 0;
    return value;
  });
}

function toPgPlaceholders(sql: string): string {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

function plainRow<T>(row: unknown): T {
  return row && typeof row === 'object' ? ({ ...(row as object) } as T) : (row as T);
}

/**
 * Minimal synchronous SQLite surface shared by Node's built-in `node:sqlite`
 * (Node >= 22.5) and the optional `better-sqlite3` package used on older runtimes.
 */
interface SqliteStatement {
  all(...params: any[]): any[];
  get(...params: any[]): any;
  run(...params: any[]): { changes?: number | bigint };
}

interface SqliteHandle {
  exec(sql: string): unknown;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

function openSqlite(filename: string): { handle: SqliteHandle; driver: string } {
  try {
    const builtin = require('node:sqlite') as { DatabaseSync: new (file: string) => SqliteHandle };
    return { handle: new builtin.DatabaseSync(filename), driver: 'node:sqlite' };
  } catch (builtinError) {
    try {
      const mod = require('better-sqlite3') as any;
      const Better = (mod.default ?? mod) as new (file: string) => SqliteHandle;
      return { handle: new Better(filename), driver: 'better-sqlite3' };
    } catch {
      throw new Error(
        'No SQLite driver available. Run on Node >= 22.5 (built-in node:sqlite) or install better-sqlite3.'
      );
    }
  }
}

export function createSqliteDatabase(filename: string): Database {
  if (filename !== ':memory:') {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
  }
  const { handle: native } = openSqlite(filename);
  native.exec('PRAGMA journal_mode = WAL');
  native.exec('PRAGMA foreign_keys = ON');
  native.exec('PRAGMA busy_timeout = 5000');

  // node:sqlite is synchronous; serialize transactions so concurrent requests
  // never interleave BEGIN/COMMIT on the shared connection.
  let txChain: Promise<unknown> = Promise.resolve();

  const db: Database = {
    dialect: 'sqlite',
    async all<T>(sql: string, params?: unknown[]) {
      const rows = native.prepare(sql).all(...(normalizeParams(params) as any[]));
      return rows.map((row) => plainRow<T>(row));
    },
    async get<T>(sql: string, params?: unknown[]) {
      const row = native.prepare(sql).get(...(normalizeParams(params) as any[]));
      return row === undefined ? undefined : plainRow<T>(row);
    },
    async run(sql: string, params?: unknown[]) {
      const result = native.prepare(sql).run(...(normalizeParams(params) as any[]));
      return Number(result.changes ?? 0);
    },
    async exec(sql: string) {
      native.exec(sql);
    },
    async tx<T>(fn: (inner: Database) => Promise<T>): Promise<T> {
      const run = txChain.then(async () => {
        native.exec('BEGIN IMMEDIATE');
        try {
          const result = await fn(db);
          native.exec('COMMIT');
          return result;
        } catch (error) {
          try {
            native.exec('ROLLBACK');
          } catch {
            /* ignore rollback failure */
          }
          throw error;
        }
      });
      txChain = run.catch(() => undefined);
      return run;
    },
    async close() {
      native.close();
    }
  };
  return db;
}

export function createPostgresDatabase(connectionString: string): Database {
  const pool = new pg.Pool({ connectionString, max: 10, idleTimeoutMillis: 30_000 });
  pool.on('error', (error) => {
    console.error('[db] idle postgres client error', error.message);
  });

  const make = (runner: pg.Pool | pg.PoolClient): Database => ({
    dialect: 'postgres',
    async all<T>(sql: string, params?: unknown[]) {
      const result = await runner.query(toPgPlaceholders(sql), normalizeParams(params));
      return result.rows as T[];
    },
    async get<T>(sql: string, params?: unknown[]) {
      const result = await runner.query(toPgPlaceholders(sql), normalizeParams(params));
      return result.rows[0] as T | undefined;
    },
    async run(sql: string, params?: unknown[]) {
      const result = await runner.query(toPgPlaceholders(sql), normalizeParams(params));
      return result.rowCount ?? 0;
    },
    async exec(sql: string) {
      await runner.query(sql);
    },
    async tx<T>(fn: (inner: Database) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(make(client));
        await client.query('COMMIT');
        return result;
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch {
          /* ignore rollback failure */
        }
        throw error;
      } finally {
        client.release();
      }
    },
    async close() {
      if (runner === pool) await pool.end();
    }
  });

  return make(pool);
}

export function createDatabase(): Database {
  return config.databaseUrl
    ? createPostgresDatabase(config.databaseUrl)
    : createSqliteDatabase(config.sqlitePath);
}

let singleton: Database | null = null;

export function getDb(): Database {
  if (!singleton) singleton = createDatabase();
  return singleton;
}

export function setDb(db: Database): void {
  singleton = db;
}

export async function closeDb(): Promise<void> {
  if (singleton) {
    await singleton.close();
    singleton = null;
  }
}

export const nowIso = (): string => new Date().toISOString();

export function addDaysIso(days: number, from: Date = new Date()): string {
  return new Date(from.getTime() + days * 86_400_000).toISOString();
}

export function addSecondsIso(seconds: number, from: Date = new Date()): string {
  return new Date(from.getTime() + seconds * 1000).toISOString();
}
