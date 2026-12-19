import { Router, type Request } from 'express';
import { getDb } from '../db';
import { HttpError, notFound, route } from '../lib/http';
import { verifyToken, type SignedPayload } from '../lib/security';
import { contentDisposition, storage, type ByteRange } from '../services/storage';

export const objectsRouter = Router();

interface ObjectPayload extends SignedPayload {
  typ?: string;
  k?: string;
  n?: string;
  m?: string;
  d?: string;
}

function parseRange(header: string | undefined, total: number): ByteRange | 'invalid' | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return 'invalid';
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return 'invalid';
  if (!rawStart) {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return 'invalid';
    return { start: Math.max(0, total - suffix), end: total - 1 };
  }
  const start = Number(rawStart);
  const end = rawEnd ? Number(rawEnd) : total - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) return 'invalid';
  return { start, end: Math.min(end, total - 1) };
}

async function handleObject(req: Request, res: any): Promise<void> {
  const token = String(req.params.token ?? '');
  const payload = verifyToken<ObjectPayload>(token);
  if (!payload || payload.typ !== 'object' || typeof payload.k !== 'string') {
    throw new HttpError(401, 'invalid_token', 'This file link is invalid or has expired.');
  }

  const db = getDb();
  const file = await db.get<{ id: string; deleted_at: string | null; mime_type: string; extension: string; size_bytes: number | string }>(
    'SELECT id, deleted_at, mime_type, extension, size_bytes FROM files WHERE storage_key = ?',
    [payload.k]
  );
  if (!file || file.deleted_at) throw notFound('This file is no longer available.');

  const total = Number(file.size_bytes);
  const disposition = payload.d === 'attachment' ? 'attachment' : 'inline';
  const filename = typeof payload.n === 'string' && payload.n ? payload.n : `download.${file.extension}`;
  const mime = typeof payload.m === 'string' && payload.m ? payload.m : file.mime_type || 'application/octet-stream';

  const range = parseRange(typeof req.headers.range === 'string' ? req.headers.range : undefined, total);
  if (range === 'invalid') {
    res.status(416);
    res.setHeader('Content-Range', `bytes */${total}`);
    res.end();
    return;
  }

  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', contentDisposition(disposition, filename));
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  // Defang active content types that a browser could execute when rendered inline.
  if (/^(image\/svg\+xml|text\/html|application\/xhtml\+xml|text\/xml|application\/xml)$/i.test(mime)) {
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  }

  const start = range ? range.start : 0;
  const end = range ? range.end : Math.max(0, total - 1);

  if (req.method === 'HEAD') {
    res.status(range ? 206 : 200);
    res.setHeader('Content-Length', String(Math.max(0, end - start + 1)));
    if (range) res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.end();
    return;
  }

  const { stream } = await storage().openStream(payload.k, range ?? undefined);
  if (range) {
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', String(end - start + 1));
  } else {
    res.status(200);
    res.setHeader('Content-Length', String(total));
  }
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

objectsRouter.get('/:token', route(handleObject));
objectsRouter.head('/:token', route(handleObject));
