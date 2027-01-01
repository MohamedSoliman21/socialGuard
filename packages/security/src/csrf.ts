import { generateSecureToken, timingSafeEqualStr } from './crypto';
import { SecurityViolationError } from './errors';

export const CSRF_COOKIE_NAME = 'sg_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

export function createCsrfToken(): string {
  return generateSecureToken(24);
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function validateCsrfRequest(params: {
  method: string;
  originHeader: string | null;
  refererHeader: string | null;
  csrfHeader: string | null;
  csrfCookie: string | null;
  expectedOrigins: string[];
}): void {
  if (SAFE_METHODS.has(params.method.toUpperCase())) {
    return;
  }

  // 1. Validate Origin / Referer if present
  const sourceOrigin = extractOrigin(params.originHeader) ?? extractOrigin(params.refererHeader);
  if (sourceOrigin) {
    const normalizedExpected = params.expectedOrigins
      .map((o) => extractOrigin(o))
      .filter((o): o is string => Boolean(o));
    if (normalizedExpected.length > 0 && !normalizedExpected.includes(sourceOrigin)) {
      throw new SecurityViolationError(
        'Cross-origin state-changing request rejected',
        'CSRF_ORIGIN_MISMATCH'
      );
    }
  }

  // 2. Verify double-submit CSRF token in constant time
  if (!params.csrfCookie || !params.csrfHeader) {
    throw new SecurityViolationError(
      'Missing CSRF protection token',
      'CSRF_TOKEN_MISSING'
    );
  }

  if (!timingSafeEqualStr(params.csrfCookie, params.csrfHeader)) {
    throw new SecurityViolationError(
      'Invalid CSRF protection token',
      'CSRF_TOKEN_INVALID'
    );
  }
}

function extractOrigin(urlStr: string | null): string | null {
  if (!urlStr) return null;
  try {
    return new URL(urlStr).origin.toLowerCase();
  } catch {
    return null;
  }
}
