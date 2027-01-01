import { beforeEach, describe, expect, it } from 'vitest';
import { eq, getDb, securityEvents } from '@socialguard/db';
import {
  apiRequest,
  registerUserAndOrg,
  resetDatabaseAndLimits,
  type TestSession,
} from '../helpers';

describe('Multi-Tenant Isolation & Anti-IDOR Security Suite (Express + PostgreSQL)', () => {
  let orgAOwner: TestSession;
  let orgBOwner: TestSession;
  let orgBAccountId: string;
  let orgBPostId: string;
  let orgBApiKeyId: string;
  let orgAPlaintextKey: string;

  beforeEach(async () => {
    await resetDatabaseAndLimits();

    orgAOwner = await registerUserAndOrg({
      name: 'Alice OrgA',
      email: 'alice@orga.test',
      organizationName: 'Tenant Alpha',
    });

    orgBOwner = await registerUserAndOrg({
      name: 'Bob OrgB',
      email: 'bob@orgb.test',
      organizationName: 'Tenant Beta',
    });

    const accRes = await apiRequest('post', '/api/v1/social-accounts', {
      session: orgBOwner,
      body: {
        platform: 'linkedin',
        handle: '@tenant_beta',
        displayName: 'Tenant Beta Confidential',
        oauthScopes: ['read', 'write'],
      },
    });
    expect(accRes.status).toBe(201);
    orgBAccountId = accRes.body.account.id;

    const postRes = await apiRequest('post', '/api/v1/posts', {
      session: orgBOwner,
      body: {
        title: 'CONFIDENTIAL_ORG_B_LAUNCH',
        content: 'Secret M&A embargo announcement exclusively for Tenant Beta',
        platform: 'linkedin',
        socialAccountId: orgBAccountId,
        status: 'DRAFT',
      },
    });
    expect(postRes.status).toBe(201);
    orgBPostId = postRes.body.post.id;

    const keyBRes = await apiRequest('post', '/api/v1/api-keys', {
      session: orgBOwner,
      body: { name: 'Beta Key', scopes: ['posts:read'], expiresInDays: 30, keyType: 'api' },
    });
    orgBApiKeyId = keyBRes.body.apiKey.id;

    const keyARes = await apiRequest('post', '/api/v1/api-keys', {
      session: orgAOwner,
      body: { name: 'Alpha Key', scopes: ['posts:read', 'posts:write'], expiresInDays: 30, keyType: 'api' },
    });
    orgAPlaintextKey = keyARes.body.plaintextKey;
  });

  it('isolates list queries so Org A never sees Org B posts', async () => {
    const res = await apiRequest('get', '/api/v1/posts', { session: orgAOwner });
    expect(res.status).toBe(200);
    expect(res.body.posts.find((p: { id: string }) => p.id === orgBPostId)).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('CONFIDENTIAL_ORG_B_LAUNCH');
  });

  it('blocks cross-tenant IDOR GET/PATCH/DELETE on Org B Post and logs CRITICAL alert', async () => {
    const getRes = await apiRequest('get', `/api/v1/posts/${orgBPostId}`, { session: orgAOwner });
    expect(getRes.status).toBe(404);

    const patchRes = await apiRequest('patch', `/api/v1/posts/${orgBPostId}`, {
      session: orgAOwner,
      body: { title: 'Hacked by Org A' },
    });
    expect(patchRes.status).toBe(404);

    const delRes = await apiRequest('delete', `/api/v1/posts/${orgBPostId}`, { session: orgAOwner });
    expect(delRes.status).toBe(404);

    // Org B post remains intact
    const verifyRes = await apiRequest('get', `/api/v1/posts/${orgBPostId}`, { session: orgBOwner });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.post.title).toBe('CONFIDENTIAL_ORG_B_LAUNCH');

    // SOC alerts persisted in PostgreSQL
    const alerts = await getDb()
      .select()
      .from(securityEvents)
      .where(eq(securityEvents.type, 'CROSS_TENANT_ACCESS_ATTEMPT'));
    expect(alerts.length).toBeGreaterThanOrEqual(3);
  });

  it('blocks Org A from creating a post attached to Org B socialAccountId', async () => {
    const res = await apiRequest('post', '/api/v1/posts', {
      session: orgAOwner,
      body: {
        title: 'Cross-Tenant Account Hijack',
        content: 'Trying to publish onto Tenant Beta social channel',
        platform: 'linkedin',
        socialAccountId: orgBAccountId,
        status: 'DRAFT',
      },
    });
    expect(res.status).toBe(404);
  });

  it('blocks Org A from disconnecting Org B social account or revoking Org B API key', async () => {
    const discRes = await apiRequest('delete', `/api/v1/social-accounts/${orgBAccountId}`, {
      session: orgAOwner,
    });
    expect(discRes.status).toBe(404);

    const revRes = await apiRequest('delete', `/api/v1/api-keys/${orgBApiKeyId}`, {
      session: orgAOwner,
    });
    expect(revRes.status).toBe(404);
  });

  it('blocks forged x-organization-id header on both cookie sessions and API keys', async () => {
    const sessionHeaderRes = await apiRequest('get', '/api/v1/posts', {
      session: orgAOwner,
      extraHeaders: { 'x-organization-id': orgBOwner.organizationId },
    });
    expect(sessionHeaderRes.status).toBe(403);

    const apiKeyHeaderRes = await apiRequest('get', '/api/v1/posts', {
      bearerToken: orgAPlaintextKey,
      extraHeaders: { 'x-organization-id': orgBOwner.organizationId },
    });
    expect(apiKeyHeaderRes.status).toBe(403);

    const switchRes = await apiRequest('post', '/api/v1/organizations/switch', {
      session: orgAOwner,
      body: { organizationId: orgBOwner.organizationId },
    });
    expect(switchRes.status).toBe(403);
  });

  it('blocks cross-tenant GraphQL post(id) IDOR lookup', async () => {
    const res = await apiRequest('post', '/api/graphql', {
      session: orgAOwner,
      body: {
        query: `query Probe($id: ID!) { post(id: $id) { id title content } }`,
        variables: { id: orgBPostId },
      },
    });
    expect(res.status).toBe(200);
    expect(res.body.data?.post).toBeNull();
    expect(res.body.errors?.[0]?.message).toMatch(/not found/i);
  });
});
