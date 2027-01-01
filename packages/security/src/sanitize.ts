import { SecurityViolationError } from './errors';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively inspects untrusted JSON payloads to reject prototype pollution keys,
 * operator-shaped keys, and UTF-8 null-byte injection (which can corrupt PostgreSQL text).
 */
export function assertSafePayload(input: unknown, depth = 0): void {
  if (depth > 15) {
    throw new SecurityViolationError(
      'Input nesting depth exceeds security limit',
      'INPUT_DEPTH_EXCEEDED',
      400
    );
  }
  if (typeof input === 'string') {
    if (input.includes('\u0000')) {
      throw new SecurityViolationError(
        'Rejected null-byte character in request payload',
        'NULL_BYTE_INJECTION_DETECTED',
        400
      );
    }
    return;
  }
  if (input === null || input === undefined || typeof input !== 'object') {
    return;
  }
  if (Array.isArray(input)) {
    for (const item of input) {
      assertSafePayload(item, depth + 1);
    }
    return;
  }

  for (const key of Object.keys(input as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new SecurityViolationError(
        'Rejected prototype pollution key in request payload',
        'PROTOTYPE_POLLUTION_DETECTED',
        400
      );
    }
    if (key.startsWith('$') || key.includes('\u0000')) {
      throw new SecurityViolationError(
        'Rejected potentially unsafe operator key in request payload',
        'UNSAFE_PAYLOAD_KEY_DETECTED',
        400
      );
    }
    assertSafePayload((input as Record<string, unknown>)[key], depth + 1);
  }
}

export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'org';
}
