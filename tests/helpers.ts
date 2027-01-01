import request from 'supertest';
import { resetRateLimits } from '@socialguard/security';
import { getDb, truncateAllTables } from '@socialguard/db';
import { createApp } from '@socialguard/api';

export const app = createApp();

export interface TestSession {
  cookieHeader: string;
  csrfToken: string;
  userId: string;
  email: string;
  organizationId: string;
}

export async function resetDatabaseAndLimits() {
  resetRateLimits();
  await truncateAllTables(getDb());
}

export function extractCookies(res: request.Response): { cookieHeader: string; csrfToken: string } {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const pairs: string[] = [];
  let csrfToken = '';
  for (const header of list) {
    const first = header.split(';')[0].trim();
    if (first) {
      pairs.push(first);
      if (first.startsWith('sg_csrf=')) {
        csrfToken = decodeURIComponent(first.slice('sg_csrf='.length));
      }
    }
  }
  return { cookieHeader: pairs.join('; '), csrfToken };
}

export function apiRequest(
  method: 'get' | 'post' | 'patch' | 'delete',
  path: string,
  options: {
    session?: TestSession;
    bearerToken?: string;
    body?: unknown;
    extraHeaders?: Record<string, string>;
    omitCsrf?: boolean;
  } = {}
) {
  let req = request(app)[method](path).set('Origin', 'http://localhost:3000');

  if (options.bearerToken) {
    req = req.set('Authorization', `Bearer ${options.bearerToken}`);
  } else if (options.session) {
    req = req.set('Cookie', options.session.cookieHeader);
    if (!options.omitCsrf && method !== 'get') {
      req = req.set('X-CSRF-Token', options.session.csrfToken);
    }
  }

  if (options.extraHeaders) {
    for (const [k, v] of Object.entries(options.extraHeaders)) {
      req = req.set(k, v);
    }
  }

  if (options.body !== undefined) {
    req = req.send(options.body as string | object);
  }
  return req;
}

export async function registerUserAndOrg(params: {
  name: string;
  email: string;
  password?: string;
  organizationName: string;
}): Promise<TestSession> {
  const res = await apiRequest('post', '/api/auth/register', {
    body: {
      name: params.name,
      email: params.email,
      password: params.password ?? 'StrongPass!2026',
      organizationName: params.organizationName,
    },
  });
  if (res.status !== 201) {
    throw new Error(`Registration failed (${res.status}): ${JSON.stringify(res.body)}`);
  }
  const { cookieHeader, csrfToken } = extractCookies(res);
  return {
    cookieHeader,
    csrfToken: csrfToken || res.body.csrfToken,
    userId: res.body.user.id,
    email: res.body.user.email,
    organizationId: res.body.organization.id,
  };
}

export async function loginUser(email: string, password = 'StrongPass!2026'): Promise<TestSession> {
  const res = await apiRequest('post', '/api/auth/login', {
    body: { email, password },
  });
  if (res.status !== 200) {
    throw new Error(`Login failed (${res.status}): ${JSON.stringify(res.body)}`);
  }
  const { cookieHeader, csrfToken } = extractCookies(res);
  return {
    cookieHeader,
    csrfToken: csrfToken || res.body.csrfToken,
    userId: res.body.user.id,
    email: res.body.user.email,
    organizationId: res.body.activeOrganizationId,
  };
}
