import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../config';
import { HttpError } from '../lib/http';
import { signToken } from '../lib/security';

export interface PutResult {
  size: number;
  sha256: string | null;
}

export interface SignedUrlOptions {
  filename: string;
  contentType: string;
  disposition: 'inline' | 'attachment';
  ttlSeconds: number;
}

export interface SignedUrlResult {
  url: string;
  expiresAt: string;
  provider: 'app' | 's3';
}

export interface ByteRange {
  start: number;
  end: number;
}

export interface StorageDriver {
  kind: 'local' | 's3';
  putStream(key: string, stream: Readable, opts: { contentType: string; maxBytes: number; contentLength?: number }): Promise<PutResult>;
  putBuffer(key: string, data: Buffer, opts: { contentType: string; maxBytes: number }): Promise<PutResult>;
  signedUrl(key: string, opts: SignedUrlOptions): Promise<SignedUrlResult>;
  readHead(key: string, maxBytes: number): Promise<Buffer>;
  openStream(key: string, range?: ByteRange): Promise<{ stream: Readable; size: number }>;
  delete(key: string): Promise<void>;
  initMultipart(key: string, contentType: string): Promise<{ uploadId: string }>;
  uploadPart(key: string, uploadId: string, partNumber: number, data: Buffer): Promise<{ etag: string | null }>;
  completeMultipart(
    key: string,
    uploadId: string,
    parts: { partNumber: number; etag: string | null }[],
    opts: { contentType: string; maxBytes: number; expectedSize: number }
  ): Promise<PutResult>;
  abortMultipart(key: string, uploadId: string): Promise<void>;
}

export function newStorageKey(): string {
  return crypto.randomBytes(16).toString('hex');
}

function assertSafeKey(key: string): void {
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(key)) {
    throw new HttpError(400, 'invalid_key', 'Invalid storage key.');
  }
}

function contentDisposition(kind: 'inline' | 'attachment', filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

// ── Local private disk driver ────────────────────────────────────────────────

class LocalStorageDriver implements StorageDriver {
  kind = 'local' as const;
  private blobsDir = path.join(config.dataDir, 'blobs');
  private partsDir = path.join(config.dataDir, 'parts');

  constructor() {
    fs.mkdirSync(this.blobsDir, { recursive: true });
    fs.mkdirSync(this.partsDir, { recursive: true });
  }

  private blobPath(key: string): string {
    assertSafeKey(key);
    return path.join(this.blobsDir, key.slice(0, 2), key);
  }

  private partPath(key: string, partNumber: number): string {
    assertSafeKey(key);
    return path.join(this.partsDir, key, `part-${partNumber}`);
  }

  async putStream(
    key: string,
    stream: Readable,
    opts: { contentType: string; maxBytes: number; contentLength?: number }
  ): Promise<PutResult> {
    const target = this.blobPath(key);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    const temp = `${target}.${crypto.randomBytes(4).toString('hex')}.tmp`;

    const hash = crypto.createHash('sha256');
    let bytes = 0;

    try {
      const out = fs.createWriteStream(temp, { flags: 'wx' });
      await new Promise<void>((resolve, reject) => {
        stream.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > opts.maxBytes) {
            stream.destroy(new HttpError(413, 'file_too_large', 'The upload exceeded the maximum allowed size.'));
            return;
          }
          hash.update(chunk);
        });
        stream.on('error', reject);
        out.on('error', reject);
        out.on('finish', resolve);
        stream.pipe(out, { end: true });
      });
      if (bytes === 0) throw new HttpError(400, 'empty_file', 'The uploaded file was empty.');
      await fsp.rename(temp, target);
      return { size: bytes, sha256: hash.digest('hex') };
    } catch (error) {
      await fsp.rm(temp, { force: true }).catch(() => undefined);
      await fsp.rm(target, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  async putBuffer(key: string, data: Buffer, opts: { contentType: string; maxBytes: number }): Promise<PutResult> {
    if (data.length === 0) throw new HttpError(400, 'empty_file', 'The uploaded file was empty.');
    if (data.length > opts.maxBytes) {
      throw new HttpError(413, 'file_too_large', 'The upload exceeded the maximum allowed size.');
    }
    const target = this.blobPath(key);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, data, { flag: 'w' });
    return { size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') };
  }

  async signedUrl(key: string, opts: SignedUrlOptions): Promise<SignedUrlResult> {
    assertSafeKey(key);
    const { token, expiresAt } = signToken(
      {
        typ: 'object',
        k: key,
        n: opts.filename,
        m: opts.contentType,
        d: opts.disposition
      },
      opts.ttlSeconds
    );
    // Relative URL: always resolved against the origin that serves the app.
    return { url: `/api/objects/${token}`, expiresAt, provider: 'app' };
  }

  async readHead(key: string, maxBytes: number): Promise<Buffer> {
    const handle = await fsp.open(this.blobPath(key), 'r');
    try {
      const buffer = Buffer.alloc(maxBytes);
      const { bytesRead } = await handle.read(buffer, 0, maxBytes, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }

  async openStream(key: string, range?: ByteRange): Promise<{ stream: Readable; size: number }> {
    const target = this.blobPath(key);
    const stats = await fsp.stat(target);
    if (range) {
      return { stream: fs.createReadStream(target, { start: range.start, end: range.end }), size: stats.size };
    }
    return { stream: fs.createReadStream(target), size: stats.size };
  }

  async delete(key: string): Promise<void> {
    await fsp.rm(this.blobPath(key), { force: true }).catch(() => undefined);
  }

  async initMultipart(key: string, _contentType: string): Promise<{ uploadId: string }> {
    assertSafeKey(key);
    await fsp.mkdir(path.join(this.partsDir, key), { recursive: true });
    return { uploadId: 'local' };
  }

  async uploadPart(key: string, _uploadId: string, partNumber: number, data: Buffer): Promise<{ etag: string | null }> {
    const target = this.partPath(key, partNumber);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, data);
    return { etag: null };
  }

  async completeMultipart(
    key: string,
    _uploadId: string,
    parts: { partNumber: number; etag: string | null }[],
    opts: { contentType: string; maxBytes: number; expectedSize: number }
  ): Promise<PutResult> {
    const target = this.blobPath(key);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    const temp = `${target}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const hash = crypto.createHash('sha256');
    let total = 0;

    try {
      const out = fs.createWriteStream(temp, { flags: 'wx' });
      const ordered = [...parts].sort((a, b) => a.partNumber - b.partNumber);
      for (const part of ordered) {
        const source = fs.createReadStream(this.partPath(key, part.partNumber));
        await new Promise<void>((resolve, reject) => {
          let finished = false;
          const done = () => {
            if (finished) return;
            finished = true;
            resolve();
          };
          source.on('data', (chunk: Buffer | string) => {
            const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
            total += buffer.length;
            if (total > opts.maxBytes) {
              source.destroy();
              reject(new HttpError(413, 'file_too_large', 'The assembled upload exceeded the maximum allowed size.'));
              return;
            }
            hash.update(buffer);
            if (!out.write(buffer)) {
              source.pause();
              out.once('drain', () => source.resume());
            }
          });
          source.on('error', reject);
          source.on('end', done);
        });
      }
      await new Promise<void>((resolve, reject) => {
        out.end(() => resolve());
        out.on('error', reject);
      });
      if (total !== opts.expectedSize) {
        throw new HttpError(400, 'size_mismatch', 'Uploaded parts did not match the declared file size.');
      }
      await fsp.rename(temp, target);
    } catch (error) {
      await fsp.rm(temp, { force: true }).catch(() => undefined);
      await fsp.rm(target, { force: true }).catch(() => undefined);
      throw error;
    } finally {
      await fsp.rm(path.join(this.partsDir, key), { recursive: true, force: true }).catch(() => undefined);
    }

    return { size: total, sha256: hash.digest('hex') };
  }

  async abortMultipart(key: string, _uploadId: string): Promise<void> {
    await fsp.rm(path.join(this.partsDir, key), { recursive: true, force: true }).catch(() => undefined);
  }
}

// ── S3-compatible private object storage driver ──────────────────────────────

class S3StorageDriver implements StorageDriver {
  kind = 's3' as const;
  private client: S3Client;

  constructor() {
    const s3 = config.storage.s3;
    this.client = new S3Client({
      region: s3.region,
      endpoint: s3.endpoint,
      forcePathStyle: s3.forcePathStyle,
      credentials:
        s3.accessKeyId && s3.secretAccessKey
          ? { accessKeyId: s3.accessKeyId, secretAccessKey: s3.secretAccessKey }
          : undefined
    });
  }

  private bucket(): string {
    return config.storage.s3.bucket;
  }

  async putStream(
    key: string,
    stream: Readable,
    opts: { contentType: string; maxBytes: number; contentLength?: number }
  ): Promise<PutResult> {
    if (opts.contentLength === undefined) {
      throw new HttpError(411, 'length_required', 'A Content-Length header is required for object storage uploads.');
    }
    if (opts.contentLength <= 0) throw new HttpError(400, 'empty_file', 'The uploaded file was empty.');
    if (opts.contentLength > opts.maxBytes) {
      throw new HttpError(413, 'file_too_large', 'The upload exceeded the maximum allowed size.');
    }
    // S3 requires a known length for streaming bodies; buffer when small enough to keep it simple.
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of stream) {
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer);
      total += buffer.length;
      if (total > opts.maxBytes) {
        throw new HttpError(413, 'file_too_large', 'The upload exceeded the maximum allowed size.');
      }
      chunks.push(buffer);
    }
    const data = Buffer.concat(chunks);
    if (data.length === 0) throw new HttpError(400, 'empty_file', 'The uploaded file was empty.');
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket(),
        Key: key,
        Body: data,
        ContentLength: data.length,
        ContentType: opts.contentType
      })
    );
    return { size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') };
  }

  async putBuffer(key: string, data: Buffer, opts: { contentType: string; maxBytes: number }): Promise<PutResult> {
    if (data.length === 0) throw new HttpError(400, 'empty_file', 'The uploaded file was empty.');
    if (data.length > opts.maxBytes) {
      throw new HttpError(413, 'file_too_large', 'The upload exceeded the maximum allowed size.');
    }
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket(),
        Key: key,
        Body: data,
        ContentLength: data.length,
        ContentType: opts.contentType
      })
    );
    return { size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') };
  }

  async signedUrl(key: string, opts: SignedUrlOptions): Promise<SignedUrlResult> {
    const command = new GetObjectCommand({
      Bucket: this.bucket(),
      Key: key,
      ResponseContentType: opts.contentType,
      ResponseContentDisposition: contentDisposition(opts.disposition, opts.filename)
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: opts.ttlSeconds });
    return {
      url,
      expiresAt: new Date(Date.now() + opts.ttlSeconds * 1000).toISOString(),
      provider: 's3'
    };
  }

  async readHead(key: string, maxBytes: number): Promise<Buffer> {
    const response = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket(), Key: key, Range: `bytes=0-${maxBytes - 1}` })
    );
    const bytes = await response.Body?.transformToByteArray();
    return bytes ? Buffer.from(bytes) : Buffer.alloc(0);
  }

  async openStream(key: string, range?: ByteRange): Promise<{ stream: Readable; size: number }> {
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket(),
        Key: key,
        Range: range ? `bytes=${range.start}-${range.end}` : undefined
      })
    );
    const total = Number(response.ContentRange?.split('/')?.[1] ?? 0);
    if (!response.Body) throw new Error('Missing object body');
    return { stream: response.Body as Readable, size: total };
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket(), Key: key }));
  }

  async initMultipart(key: string, contentType: string): Promise<{ uploadId: string }> {
    const response = await this.client.send(
      new CreateMultipartUploadCommand({ Bucket: this.bucket(), Key: key, ContentType: contentType })
    );
    if (!response.UploadId) throw new Error('Object storage did not return an upload id');
    return { uploadId: response.UploadId };
  }

  async uploadPart(key: string, uploadId: string, partNumber: number, data: Buffer): Promise<{ etag: string | null }> {
    const response = await this.client.send(
      new UploadPartCommand({
        Bucket: this.bucket(),
        Key: key,
        UploadId: uploadId,
        PartNumber: partNumber,
        Body: data,
        ContentLength: data.length
      })
    );
    return { etag: response.ETag ?? null };
  }

  async completeMultipart(
    key: string,
    uploadId: string,
    parts: { partNumber: number; etag: string | null }[],
    opts: { contentType: string; maxBytes: number; expectedSize: number }
  ): Promise<PutResult> {
    const ordered = [...parts]
      .filter((part) => part.etag)
      .sort((a, b) => a.partNumber - b.partNumber)
      .map((part) => ({ PartNumber: part.partNumber, ETag: part.etag as string }));
    await this.client.send(
      new CompleteMultipartUploadCommand({
        Bucket: this.bucket(),
        Key: key,
        UploadId: uploadId,
        MultipartUpload: { Parts: ordered }
      })
    );
    return { size: opts.expectedSize, sha256: null };
  }

  async abortMultipart(key: string, uploadId: string): Promise<void> {
    await this.client.send(
      new AbortMultipartUploadCommand({ Bucket: this.bucket(), Key: key, UploadId: uploadId })
    );
  }
}

let driver: StorageDriver | null = null;

export function storage(): StorageDriver {
  if (!driver) {
    driver = config.storage.driver === 's3' ? new S3StorageDriver() : new LocalStorageDriver();
  }
  return driver;
}

export function resetStorage(): void {
  driver = null;
}

export { contentDisposition, assertSafeKey };
