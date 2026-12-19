import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const env = process.env;

function positiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function trimmed(value: string | undefined): string {
  return (value ?? '').trim();
}

const dataDir = path.resolve(trimmed(env.DATA_DIR) || './data');
const s3Bucket = trimmed(env.S3_BUCKET);
const storageDriver =
  trimmed(env.STORAGE_DRIVER).toLowerCase() === 's3' || s3Bucket ? 's3' : 'local';
const isProduction = env.NODE_ENV === 'production';
const port = positiveNumber(env.PORT, 3000);

let appSecret = trimmed(env.APP_SECRET);
const ephemeralSecret = !appSecret;
if (!appSecret) appSecret = crypto.randomBytes(32).toString('hex');

const smtpHost = trimmed(env.SMTP_HOST);

export const config = {
  env: env.NODE_ENV || 'development',
  isProduction,
  port,
  appUrl: (trimmed(env.APP_URL) || `http://localhost:${port}`).replace(/\/+$/, ''),
  trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true',
  dataDir,

  databaseUrl: trimmed(env.DATABASE_URL),
  sqlitePath: path.resolve(trimmed(env.SQLITE_PATH) || path.join(dataDir, 'airdrive.sqlite')),
  autoMigrate: env.AUTO_MIGRATE !== '0',

  storage: {
    driver: storageDriver as 'local' | 's3',
    s3: {
      bucket: s3Bucket,
      region: trimmed(env.S3_REGION) || 'us-east-1',
      endpoint: trimmed(env.S3_ENDPOINT) || undefined,
      accessKeyId: trimmed(env.S3_ACCESS_KEY_ID),
      secretAccessKey: trimmed(env.S3_SECRET_ACCESS_KEY),
      forcePathStyle: env.S3_FORCE_PATH_STYLE === '1' || env.S3_FORCE_PATH_STYLE === 'true'
    }
  },

  security: {
    appSecret,
    ephemeralSecret,
    sessionTtlDays: positiveNumber(env.SESSION_TTL_DAYS, 30),
    signedUrlTtlSeconds: positiveNumber(env.SIGNED_URL_TTL_SECONDS, 300),
    quotaDefaultBytes: positiveNumber(env.QUOTA_DEFAULT_BYTES, 5 * 1024 ** 3),
    maxUploadBytes: positiveNumber(env.MAX_UPLOAD_BYTES, 2 * 1024 ** 3),
    chunkBytes: positiveNumber(env.UPLOAD_CHUNK_BYTES, 8 * 1024 ** 2)
  },

  mail: {
    resendApiKey: trimmed(env.RESEND_API_KEY),
    from: trimmed(env.MAIL_FROM) || 'AirDrive <no-reply@localhost>',
    smtp: {
      host: smtpHost,
      port: positiveNumber(env.SMTP_PORT, 587),
      secure: env.SMTP_SECURE === '1' || env.SMTP_SECURE === 'true',
      user: trimmed(env.SMTP_USER),
      pass: env.SMTP_PASS ?? ''
    }
  },

  clamav: {
    host: trimmed(env.CLAMAV_HOST),
    port: positiveNumber(env.CLAVAV_PORT ?? env.CLAMAV_PORT, 3310)
  }
};

fs.mkdirSync(dataDir, { recursive: true });

export type MailMode = 'resend' | 'smtp' | 'disabled';

export function mailMode(): MailMode {
  if (config.mail.resendApiKey) return 'resend';
  if (config.mail.smtp.host) return 'smtp';
  return 'disabled';
}

/** Effective chunk size; S3 multipart requires parts of at least 5 MiB. */
export function effectiveChunkBytes(): number {
  const base = config.security.chunkBytes;
  const minPart = 5 * 1024 * 1024;
  if (config.storage.driver === 's3' && base < minPart) return minPart;
  return base;
}
