import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';
import { config } from '../config';

export class HttpError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function badRequest(message: string, details?: unknown): HttpError {
  return new HttpError(400, 'bad_request', message, details);
}

export function unauthorized(message = 'You need to sign in to continue.'): HttpError {
  return new HttpError(401, 'unauthorized', message);
}

export function forbidden(message = 'You do not have access to this resource.'): HttpError {
  return new HttpError(403, 'forbidden', message);
}

export function notFound(message = 'Not found.'): HttpError {
  return new HttpError(404, 'not_found', message);
}

export function conflict(message: string): HttpError {
  return new HttpError(409, 'conflict', message);
}

export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message
    }));
    const first = details[0];
    const label = first?.path ? `${first.path}: ${first.message}` : (first?.message ?? 'Invalid input');
    throw new HttpError(400, 'validation_error', label, details);
  }
  return result.data;
}

/** Origin the client reached us on (honours reverse-proxy headers); falls back to APP_URL. */
export function requestOrigin(req: Request): string {
  const forwardedHost = req.headers['x-forwarded-host'];
  const host = (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) || req.get('host');
  const forwardedProto = req.headers['x-forwarded-proto'];
  const proto = (Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto)?.split(',')[0]?.trim() || req.protocol;
  if (!host) return config.appUrl;
  return `${proto}://${host}`.replace(/\/+$/, '');
}

export function clientIp(req: Request): string {
  const forwarded = req.ip || req.socket.remoteAddress || 'unknown';
  return forwarded.replace(/^::ffff:/, '');
}

export function userAgent(req: Request): string {
  return String(req.headers['user-agent'] ?? '').slice(0, 300);
}

export function route(handler: (req: Request, res: Response) => Promise<void> | void) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      await handler(req, res);
    } catch (error) {
      next(error);
    }
  };
}

export function intParam(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}
