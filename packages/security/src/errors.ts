import { ZodError } from 'zod';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    statusCode: number,
    code: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class AuthenticationError extends AppError {
  constructor(message = 'Authentication required', code = 'UNAUTHENTICATED') {
    super(message, 401, code);
  }
}

export class AuthorizationError extends AppError {
  constructor(message = 'Insufficient permissions for this action', code = 'FORBIDDEN') {
    super(message, 403, code);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found', code = 'NOT_FOUND') {
    super(message, 404, code);
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Invalid request input', details?: Record<string, unknown>) {
    super(message, 400, 'VALIDATION_ERROR', details);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Resource already exists', code = 'CONFLICT') {
    super(message, 409, code);
  }
}

export class RateLimitError extends AppError {
  public readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number, message = 'Rate limit exceeded') {
    super(message, 429, 'RATE_LIMIT_EXCEEDED', { retryAfterSeconds });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class SecurityViolationError extends AppError {
  constructor(message: string, code = 'SECURITY_VIOLATION', statusCode = 403) {
    super(message, statusCode, code);
  }
}

export interface SafeErrorPayload {
  status: number;
  body: {
    error: {
      code: string;
      message: string;
      requestId: string;
      details?: Record<string, unknown>;
    };
  };
}

/**
 * Converts any thrown error into a sanitized client-safe error response.
 * Never exposes stack traces, database connection details, or internal schema names.
 */
export function toSafeErrorResponse(err: unknown, requestId: string): SafeErrorPayload {
  if (err instanceof AppError) {
    return {
      status: err.statusCode,
      body: {
        error: {
          code: err.code,
          message: err.message,
          requestId,
          ...(err.details ? { details: err.details } : {}),
        },
      },
    };
  }

  if (err instanceof ZodError) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of err.issues) {
      const path = issue.path.join('.') || '_root';
      fieldErrors[path] = fieldErrors[path] ?? [];
      fieldErrors[path].push(issue.message);
    }
    return {
      status: 400,
      body: {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          requestId,
          details: { fields: fieldErrors },
        },
      },
    };
  }

  // Handle PostgreSQL constraint errors safely without exposing table/column internals
  const pgCode =
    typeof err === 'object' && err !== null
      ? (err as { code?: unknown; cause?: { code?: unknown } }).code ??
        (err as { cause?: { code?: unknown } }).cause?.code
      : undefined;

  if (pgCode === '23505') {
    return {
      status: 409,
      body: {
        error: {
          code: 'DUPLICATE_RESOURCE',
          message: 'A resource with the same unique identifier already exists',
          requestId,
        },
      },
    };
  }

  if (pgCode === '22P02') {
    return {
      status: 400,
      body: {
        error: {
          code: 'INVALID_IDENTIFIER',
          message: 'Invalid identifier syntax provided',
          requestId,
        },
      },
    };
  }

  if (process.env.DEBUG_ERRORS === 'true' || process.env.NODE_ENV !== 'test') {
    console.error(`[SocialGuard Error][${requestId}]`, err);
  }

  return {
    status: 500,
    body: {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred. Reference the requestId if contacting support.',
        requestId,
      },
    },
  };
}
