import crypto from 'node:crypto';
import { Algorithm, hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import { config } from '../config';
import { HttpError } from './http';

// Argon2id variant (value 2 in @node-rs/argon2; literal avoids const-enum access under isolatedModules)
const ARGON_OPTIONS = {
  algorithm: 2 as Algorithm,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1
};

export async function hashSecret(secret: string): Promise<string> {
  return argonHash(secret, ARGON_OPTIONS);
}

export async function verifySecret(hash: string, secret: string): Promise<boolean> {
  try {
    return await argonVerify(hash, secret);
  } catch {
    return false;
  }
}

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export interface SignedPayload {
  exp: number;
  [key: string]: unknown;
}

export function signToken(payload: Record<string, unknown>, ttlSeconds: number): { token: string; expiresAt: string } {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const signature = crypto
    .createHmac('sha256', config.security.appSecret)
    .update(body)
    .digest('base64url');
  return {
    token: `${body}.${signature}`,
    expiresAt: new Date(exp * 1000).toISOString()
  };
}

export function verifyToken<T extends SignedPayload = SignedPayload>(token: string): T | null {
  if (typeof token !== 'string') return null;
  const separator = token.lastIndexOf('.');
  if (separator <= 0) return null;
  const body = token.slice(0, separator);
  const signature = token.slice(separator + 1);

  const expected = crypto.createHmac('sha256', config.security.appSecret).update(body).digest();
  let provided: Buffer;
  try {
    provided = Buffer.from(signature, 'base64url');
  } catch {
    return null;
  }
  if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SignedPayload;
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload as T;
  } catch {
    return null;
  }
}

// ── File policy ───────────────────────────────────────────────────────────────

const BLOCKED_EXTENSIONS = new Set([
  'exe', 'dll', 'bat', 'cmd', 'com', 'scr', 'msi', 'ps1', 'psm1', 'vbs', 'vbe', 'jar', 'app',
  'sh', 'bash', 'cpl', 'hta', 'reg', 'lnk', 'apk', 'dmg', 'pkg', 'torrent', 'pif', 'wsf', 'wsh'
]);

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv: 'text/csv',
  txt: 'text/plain',
  md: 'text/markdown',
  rtf: 'application/rtf',
  json: 'application/json',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  heic: 'image/heic',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  m4v: 'video/x-m4v',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  tar: 'application/x-tar',
  gz: 'application/gzip',
  epub: 'application/epub+zip'
};

export type FileKind =
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'text'
  | 'archive'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'other';

export type PreviewKind = 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'none';

export const EXTENSIONS_BY_KIND: Record<FileKind, string[]> = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'heic'],
  video: ['mp4', 'mov', 'webm', 'm4v'],
  audio: ['mp3', 'wav', 'm4a', 'ogg'],
  pdf: ['pdf'],
  text: ['txt', 'md', 'csv', 'json'],
  archive: ['zip', 'rar', '7z', 'tar', 'gz'],
  document: ['doc', 'docx', 'rtf', 'rtf', 'epub'],
  spreadsheet: ['xls', 'xlsx'],
  presentation: ['ppt', 'pptx'],
  other: []
};

export function sanitizeFileName(input: string): string {
  const base = String(input ?? '')
    .replace(/[\\/]+/g, '-')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');
  if (!base) return 'Untitled';
  if (base.length <= 200) return base;
  const dot = base.lastIndexOf('.');
  if (dot > 0 && base.length - dot <= 12) {
    const ext = base.slice(dot);
    return base.slice(0, 200 - ext.length) + ext;
  }
  return base.slice(0, 200);
}

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return '';
  return name.slice(dot + 1).toLowerCase().slice(0, 16);
}

export function assertAllowedFile(name: string, sizeBytes: number): void {
  const ext = extensionOf(name);
  if (ext && BLOCKED_EXTENSIONS.has(ext)) {
    throw new HttpError(415, 'unsupported_file_type', `Files with the .${ext} extension are not allowed for security reasons.`);
  }
  if (sizeBytes <= 0) {
    throw new HttpError(400, 'empty_file', 'The file is empty.');
  }
  if (sizeBytes > config.security.maxUploadBytes) {
    const maxGb = (config.security.maxUploadBytes / 1024 ** 3).toFixed(1);
    throw new HttpError(413, 'file_too_large', `Files can be at most ${maxGb} GB.`);
  }
}

export function mimeForName(name: string, fallback?: string): string {
  const ext = extensionOf(name);
  const mapped = MIME_BY_EXTENSION[ext];
  if (mapped) return mapped;
  if (fallback && /^[\w.+-]+\/[\w.+-]+$/.test(fallback)) return fallback;
  return 'application/octet-stream';
}

export function kindForExtension(ext: string): FileKind {
  const normalized = ext.toLowerCase();
  for (const [kind, extensions] of Object.entries(EXTENSIONS_BY_KIND) as [FileKind, string[]][]) {
    if (extensions.includes(normalized)) return kind;
  }
  return 'other';
}

export function previewKindForExtension(ext: string): PreviewKind {
  const kind = kindForExtension(ext);
  if (kind === 'image' || kind === 'video' || kind === 'audio' || kind === 'pdf' || kind === 'text') {
    return kind;
  }
  return 'none';
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}
