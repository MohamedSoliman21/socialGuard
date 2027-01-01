import { beforeEach, describe, expect, it } from 'vitest';
import { sanitizeCsvCell } from '@socialguard/shared';
import { computePkceChallengeS256 } from '@socialguard/security';
import { and, auditLogs, eq, getDb, securityEvents, verifyAuditLogChain } from '@socialguard/db';
import {
  apiRequest,
  registerUserAndOrg,
  resetDatabaseAndLimits,
  type TestSession,
} from '../helpers';

describe('Express API Security Controls (Helmet, CSRF, SQL/Payload Injection, GraphQL, PKCE, Lockout & Audit Chain)', () => {
  let owner: TestSession;

  beforeEach(async () => {
    await resetDatabaseAndLimits();
    owner = await registerUserAndOrg({
      name: 'API Security Owner',
      email: 'apisec@guard.test',
      organizationName: 'Guard API Labs',
    });
  });

  it('attaches Helmet security headers and suppresses x-powered-by on Express responses', async () => {
    const res = await apiRequest('get', '/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.service).toBe('socialguard-api-express');
    expect(res.body.database).toBe('postgresql-connected');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toContain('no-store');
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('enforces CSRF double-submit token and Origin validation on cookie mutations', async () => {
    const noCsrf = await apiRequest('post', '/api/v1/posts', {
      session: owner,
      omitCsrf: true,
      body: { title: 'No CSRF' },
    });
    expect(noCsrf.status).toBe(403);

    const badOrigin = await apiRequest('post', '/api/v1/posts', {
      session: owner,
      extraHeaders: { origin: 'https://attacker.evil' },
      body: { title: 'Bad Origin' },
    });
    expect(badOrigin.status).toBe(403);

    const csrfEvents = await getDb()
      .select()
      .from(securityEvents)
      .where(eq(securityEvents.type, 'INVALID_CSRF'));
    expect(csrfEvents.length).toBeGreaterThanOrEqual(2);
  });

  it('blocks unsafe payload keys, null-byte injection, and parameterized SQLi probes', async () => {
    const operatorRes = await apiRequest('post', '/api/auth/login', {
      body: { email: { $ne: null }, password: { $gt: '' } },
    });
    expect(operatorRes.status).toBe(400);
    expect(operatorRes.body.error.code).toBe('UNSAFE_PAYLOAD_KEY_DETECTED');

    const nullByteRes = await apiRequest('post', '/api/auth/login', {
      body: { email: 'test\u0000@evil.test', password: 'Password!1234' },
    });
    expect(nullByteRes.status).toBe(400);
    expect(nullByteRes.body.error.code).toBe('NULL_BYTE_INJECTION_DETECTED');

    // Classic SQL injection payload in search query is safely parameterized (no SQL syntax error / data leak)
    const sqliSearch = await apiRequest(
      'get',
      `/api/v1/posts?search=${encodeURIComponent("' OR 1=1; DROP TABLE users; --")}`,
      { session: owner }
    );
    expect(sqliSearch.status).toBe(200);
    expect(sqliSearch.body.posts).toEqual([]);

    const events = await getDb()
      .select()
      .from(securityEvents)
      .where(eq(securityEvents.type, 'SQL_OR_PAYLOAD_INJECTION_ATTEMPT'));
    expect(events.length).toBeGreaterThanOrEqual(2);
  });

  it('enforces pagination upper bounds on REST and GraphQL', async () => {
    const restRes = await apiRequest('get', '/api/v1/posts?limit=500', { session: owner });
    expect(restRes.status).toBe(400);

    const gqlRes = await apiRequest('post', '/api/graphql', {
      session: owner,
      body: { query: 'query { posts(limit: 100) { id } }' },
    });
    expect(gqlRes.body.errors?.[0]?.extensions?.code).toBe('PAGINATION_LIMIT_EXCEEDED');
  });

  it('blocks GraphQL alias bombing, excessive complexity, and array batching', async () => {
    const aliases = Array.from({ length: 12 }, (_, i) => `a${i}: viewer { email }`).join(' ');
    const aliasRes = await apiRequest('post', '/api/graphql', {
      session: owner,
      body: { query: `query AliasBomb { ${aliases} }` },
    });
    expect(aliasRes.status).toBe(400);
    expect(aliasRes.body.errors[0].extensions.code).toBe('GRAPHQL_ALIAS_LIMIT_EXCEEDED');

    const complexRes = await apiRequest('post', '/api/graphql', {
      session: owner,
      body: {
        query: `query Heavy {
          p1: posts(limit: 50) { id title content platform status metrics { impressions likes comments shares clicks } }
          p2: posts(limit: 50) { id title content platform status metrics { impressions likes comments shares clicks } }
          p3: posts(limit: 50) { id title content platform status metrics { impressions likes comments shares clicks } }
        }`,
      },
    });
    expect(complexRes.status).toBe(400);
    expect(complexRes.body.errors[0].extensions.code).toBe('GRAPHQL_COMPLEXITY_LIMIT_EXCEEDED');

    const batchRes = await apiRequest('post', '/api/graphql', {
      session: owner,
      body: [{ query: '{ viewer { email } }' }, { query: '{ viewer { role } }' }],
    });
    expect(batchRes.status).toBe(400);

    const abuseEvents = await getDb()
      .select()
      .from(securityEvents)
      .where(eq(securityEvents.type, 'GRAPHQL_ABUSE_BLOCKED'));
    expect(abuseEvents.length).toBeGreaterThanOrEqual(2);
  });

  it('enforces OAuth 2.0 PKCE S256, single-use auth code replay detection, and refresh token rotation', async () => {
    const clientRes = await apiRequest('post', '/api/v1/oauth-clients', {
      session: owner,
      body: {
        name: 'PKCE Test App',
        redirectUris: ['http://localhost:3000/callback'],
        allowedScopes: ['openid', 'posts:read'],
      },
    });
    expect(clientRes.status).toBe(201);
    const { client, clientSecret } = clientRes.body;

    const verifier = 'a'.repeat(64);
    const challenge = computePkceChallengeS256(verifier);

    const authzRes = await apiRequest('post', '/api/oauth/authorize', {
      session: owner,
      body: {
        client_id: client.clientId,
        redirect_uri: 'http://localhost:3000/callback',
        response_type: 'code',
        scope: 'openid posts:read',
        state: 'state_1234567890',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        nonce: 'nonce_1234567890',
      },
    });
    expect(authzRes.status).toBe(200);
    const { code } = authzRes.body;

    const badPkce = await apiRequest('post', '/api/oauth/token', {
      body: {
        grant_type: 'authorization_code',
        client_id: client.clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: 'http://localhost:3000/callback',
        code_verifier: 'b'.repeat(64),
      },
    });
    expect(badPkce.status).toBe(401);

    const goodToken = await apiRequest('post', '/api/oauth/token', {
      body: {
        grant_type: 'authorization_code',
        client_id: client.clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: 'http://localhost:3000/callback',
        code_verifier: verifier,
      },
    });
    expect(goodToken.status).toBe(200);
    const tokens = goodToken.body;
    expect(tokens.access_token).toBeTruthy();
    expect(tokens.id_token).toBeTruthy();

    const postsWithOAuth = await apiRequest('get', '/api/v1/posts', {
      bearerToken: tokens.access_token,
    });
    expect(postsWithOAuth.status).toBe(200);

    // Replay of used auth code must fail & revoke refresh tokens
    const replayRes = await apiRequest('post', '/api/oauth/token', {
      body: {
        grant_type: 'authorization_code',
        client_id: client.clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: 'http://localhost:3000/callback',
        code_verifier: verifier,
      },
    });
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe('CODE_REPLAY_DETECTED');

    const refreshAfterReplay = await apiRequest('post', '/api/oauth/token', {
      body: {
        grant_type: 'refresh_token',
        client_id: client.clientId,
        client_secret: clientSecret,
        refresh_token: tokens.refresh_token,
      },
    });
    expect(refreshAfterReplay.status).toBe(401);
  });

  it('locks account after 5 consecutive failed logins and detects PostgreSQL audit hash-chain tampering', async () => {
    for (let i = 0; i < 5; i++) {
      const r = await apiRequest('post', '/api/auth/login', {
        body: { email: owner.email, password: 'WrongPassword!123' },
      });
      expect(r.status).toBe(401);
    }

    const lockedRes = await apiRequest('post', '/api/auth/login', {
      body: { email: owner.email, password: 'StrongPass!2026' },
    });
    expect(lockedRes.status).toBe(401);
    expect(lockedRes.body.error.code).toBe('ACCOUNT_LOCKED');

    const validCheck = await verifyAuditLogChain(owner.organizationId);
    expect(validCheck.valid).toBe(true);
    expect(validCheck.checkedCount).toBeGreaterThanOrEqual(5);

    // Tamper directly with a PostgreSQL audit_logs row and confirm verifier detects it!
    await getDb()
      .update(auditLogs)
      .set({ action: 'tampered.action.coverup' })
      .where(and(eq(auditLogs.organizationId, owner.organizationId), eq(auditLogs.sequence, 2)));

    const tamperedCheck = await verifyAuditLogChain(owner.organizationId);
    expect(tamperedCheck.valid).toBe(false);
    expect(tamperedCheck.brokenAtSequence).toBe(2);
  });

  it('neutralizes CSV spreadsheet formula injection payloads', () => {
    expect(sanitizeCsvCell('=CMD|\' /C calc\'!A0')).toBe(`"'=CMD|' /C calc'!A0"`);
    expect(sanitizeCsvCell('+SUM(1,2)')).toBe(`"'+SUM(1,2)"`);
    expect(sanitizeCsvCell('@HYPERLINK("http://evil")')).toBe(`"'@HYPERLINK(""http://evil"")"`);
    expect(sanitizeCsvCell('Safe Value')).toBe(`"Safe Value"`);
  });
});
