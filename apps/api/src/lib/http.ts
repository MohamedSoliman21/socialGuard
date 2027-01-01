import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';
import {
  assertSafePayload,
  CSRF_COOKIE_NAME,
  SecurityViolationError,
  toSafeErrorResponse,
  ValidationError,
} from '@socialguard/security';
import { recordSecurityEvent } from '@socialguard/db';

export const SESSION_COOKIE_NAME = 'sg_session';

declare module 'express-serve-static-core' {
  interface Request {
    requestId?: string;
  }
}

export function getRequestId(req: Request): string {
  if (!req.requestId) {
    const incoming = req.header('x-request-id');
    req.requestId = incoming && incoming.length <= 128 ? incoming : crypto.randomUUID();
  }
  return req.requestId;
}

export function getClientIp(req: Request): string {
  const xff = req.header('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return req.ip || req.socket.remoteAddress || '127.0.0.1';
}

export function getUserAgent(req: Request): string {
  return (req.header('user-agent') || 'unknown').slice(0, 300);
}

export async function parseValidatedBody<S extends z.ZodTypeAny>(
  req: Request,
  schema: S,
  auditContext?: { organizationId?: string | null; actorId?: string | null; actorEmail?: string }
): Promise<z.output<S>> {
  const raw = req.body;
  if (raw === undefined || raw === null) {
    throw new ValidationError('Request body cannot be empty');
  }

  try {
    assertSafePayload(raw);
  } catch (err) {
    if (err instanceof SecurityViolationError) {
      await recordSecurityEvent({
        organizationId: auditContext?.organizationId ?? null,
        type: 'SQL_OR_PAYLOAD_INJECTION_ATTEMPT',
        severity: 'HIGH',
        actorId: auditContext?.actorId ?? null,
        actorEmail: auditContext?.actorEmail ?? 'anonymous',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        summary: `Blocked unsafe payload (${err.code})`,
        details: { code: err.code, path: req.originalUrl },
      }).catch(() => undefined);
    }
    throw err;
  }

  return schema.parse(raw);
}

export function setRateLimitHeaders(res: Response, headers: Record<string, string>): void {
  for (const [k, v] of Object.entries(headers)) {
    res.setHeader(k, v);
  }
}

export function setSessionCookies(
  res: Response,
  rawSessionToken: string,
  csrfToken: string,
  expiresAt: Date
): void {
  const isProd = process.env.NODE_ENV === 'production';
  const maxAgeMs = Math.max(60_000, expiresAt.getTime() - Date.now());

  res.cookie(SESSION_COOKIE_NAME, rawSessionToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/',
    maxAge: maxAgeMs,
  });

  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    sameSite: 'lax',
    secure: isProd,
    path: '/',
    maxAge: maxAgeMs,
  });
}

export function clearSessionCookies(res: Response): void {
  const isProd = process.env.NODE_ENV === 'production';
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/',
  });
  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    sameSite: 'lax',
    secure: isProd,
    path: '/',
  });
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function errorMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const requestId = getRequestId(req);
  // Handle malformed JSON from express.json()
  if (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    (err as { type?: string }).type === 'entity.parse.failed'
  ) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Malformed JSON request body',
        requestId,
      },
    });
    return;
  }

  const safe = toSafeErrorResponse(err, requestId);
  res
    .status(safe.status)
    .setHeader('X-Request-Id', requestId)
    .setHeader('Cache-Control', 'no-store')
    .json(safe.body);
}
