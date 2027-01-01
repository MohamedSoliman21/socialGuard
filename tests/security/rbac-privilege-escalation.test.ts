import { beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '@socialguard/security';
import {
  and,
  eq,
  getDb,
  organizationMemberships,
  securityEvents,
  users,
} from '@socialguard/db';
import {
  apiRequest,
  loginUser,
  registerUserAndOrg,
  resetDatabaseAndLimits,
  type TestSession,
} from '../helpers';

describe('RBAC & Privilege Escalation Prevention Suite (Express + PostgreSQL)', () => {
  let owner: TestSession;
  let admin: TestSession;
  let editor: TestSession;
  let viewer: TestSession;
  let ownerMembershipId: string;
  let adminMembershipId: string;
  let editorMembershipId: string;
  let accountId: string;

  beforeEach(async () => {
    await resetDatabaseAndLimits();
    owner = await registerUserAndOrg({
      name: 'Owner User',
      email: 'owner@rbac.test',
      organizationName: 'RBAC Corp',
    });

    const db = getDb();
    const pwHash = await hashPassword('StrongPass!2026');
    const [adminUser, editorUser, viewerUser] = await db
      .insert(users)
      .values([
        { name: 'Admin User', email: 'admin@rbac.test', passwordHash: pwHash },
        { name: 'Editor User', email: 'editor@rbac.test', passwordHash: pwHash },
        { name: 'Viewer User', email: 'viewer@rbac.test', passwordHash: pwHash },
      ])
      .returning();

    const [adminMem, , editorMem] = await db
      .insert(organizationMemberships)
      .values([
        { organizationId: owner.organizationId, userId: adminUser.id, role: 'ADMIN' },
        { organizationId: owner.organizationId, userId: viewerUser.id, role: 'VIEWER' },
        { organizationId: owner.organizationId, userId: editorUser.id, role: 'EDITOR' },
      ])
      .returning();

    const [ownerMem] = await db
      .select()
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.organizationId, owner.organizationId),
          eq(organizationMemberships.userId, owner.userId)
        )
      )
      .limit(1);

    ownerMembershipId = ownerMem.id;
    adminMembershipId = adminMem.id;
    editorMembershipId = editorMem.id;

    admin = await loginUser('admin@rbac.test');
    editor = await loginUser('editor@rbac.test');
    viewer = await loginUser('viewer@rbac.test');

    const accRes = await apiRequest('post', '/api/v1/social-accounts', {
      session: owner,
      body: {
        platform: 'twitter',
        handle: '@rbac_corp',
        displayName: 'RBAC Corp',
        oauthScopes: ['read', 'write'],
      },
    });
    expect(accRes.status).toBe(201);
    accountId = accRes.body.account.id;
  });

  it('rejects unauthenticated requests across protected endpoints with 401', async () => {
    const res1 = await apiRequest('get', '/api/v1/posts');
    expect(res1.status).toBe(401);

    const res2 = await apiRequest('get', '/api/v1/security/overview');
    expect(res2.status).toBe(401);
  });

  it('prevents VIEWER from creating posts, inviting users, creating API keys, or reading Security Center', async () => {
    const readRes = await apiRequest('get', '/api/v1/posts', { session: viewer });
    expect(readRes.status).toBe(200);

    const postRes = await apiRequest('post', '/api/v1/posts', {
      session: viewer,
      body: {
        title: 'Unauthorized Viewer Post',
        content: 'Should fail server-side RBAC',
        platform: 'twitter',
        socialAccountId: accountId,
        status: 'DRAFT',
      },
    });
    expect(postRes.status).toBe(403);

    const inviteRes = await apiRequest('post', '/api/v1/invitations', {
      session: viewer,
      body: { email: 'hacker@evil.test', role: 'OWNER' },
    });
    expect(inviteRes.status).toBe(403);

    const keyRes = await apiRequest('post', '/api/v1/api-keys', {
      session: viewer,
      body: { name: 'Sneaky Key', scopes: ['posts:write'], expiresInDays: 30, keyType: 'api' },
    });
    expect(keyRes.status).toBe(403);

    const secRes = await apiRequest('get', '/api/v1/security/overview', { session: viewer });
    expect(secRes.status).toBe(403);
  });

  it('allows EDITOR to create posts but blocks admin/security/invitation actions', async () => {
    const postRes = await apiRequest('post', '/api/v1/posts', {
      session: editor,
      body: {
        title: 'Legit Editor Post',
        content: 'Allowed for Editor role',
        platform: 'twitter',
        socialAccountId: accountId,
        status: 'DRAFT',
      },
    });
    expect(postRes.status).toBe(201);

    const inviteRes = await apiRequest('post', '/api/v1/invitations', {
      session: editor,
      body: { email: 'new@rbac.test', role: 'EDITOR' },
    });
    expect(inviteRes.status).toBe(403);

    const secRes = await apiRequest('get', '/api/v1/security/overview', { session: editor });
    expect(secRes.status).toBe(403);
  });

  it('blocks ADMIN from promoting anyone to OWNER, demoting/removing OWNER, or deleting org', async () => {
    const promoteRes = await apiRequest('patch', `/api/v1/members/${editorMembershipId}`, {
      session: admin,
      body: { role: 'OWNER' },
    });
    expect(promoteRes.status).toBe(403);

    const demoteOwnerRes = await apiRequest('patch', `/api/v1/members/${ownerMembershipId}`, {
      session: admin,
      body: { role: 'VIEWER' },
    });
    expect(demoteOwnerRes.status).toBe(403);

    const removeOwnerRes = await apiRequest('delete', `/api/v1/members/${ownerMembershipId}`, {
      session: admin,
    });
    expect(removeOwnerRes.status).toBe(403);

    const inviteOwnerRes = await apiRequest('post', '/api/v1/invitations', {
      session: admin,
      body: { email: 'backdoor@rbac.test', role: 'OWNER' },
    });
    expect(inviteOwnerRes.status).toBe(403);

    const delOrgRes = await apiRequest('delete', '/api/v1/organizations/current', {
      session: admin,
    });
    expect(delOrgRes.status).toBe(403);

    const alerts = await getDb()
      .select()
      .from(securityEvents)
      .where(eq(securityEvents.type, 'PRIVILEGE_ESCALATION_ATTEMPT'));
    expect(alerts.length).toBeGreaterThanOrEqual(4);
  });

  it('enforces strict least-privilege scope intersection AND live creator-demotion revocation on API keys', async () => {
    const roKeyRes = await apiRequest('post', '/api/v1/api-keys', {
      session: owner,
      body: { name: 'ReadOnly Key', scopes: ['posts:read'], expiresInDays: 30, keyType: 'api' },
    });
    const readOnlyKey = roKeyRes.body.plaintextKey as string;

    const allowedRead = await apiRequest('get', '/api/v1/posts', { bearerToken: readOnlyKey });
    expect(allowedRead.status).toBe(200);

    const blockedWrite = await apiRequest('post', '/api/v1/posts', {
      bearerToken: readOnlyKey,
      body: {
        title: 'Scope Escalation Attempt',
        content: 'Should fail because key only has posts:read',
        platform: 'twitter',
        socialAccountId: accountId,
        status: 'DRAFT',
      },
    });
    expect(blockedWrite.status).toBe(403);

    const blockedSec = await apiRequest('get', '/api/v1/security/overview', {
      bearerToken: readOnlyKey,
    });
    expect(blockedSec.status).toBe(403);

    // Admin creates write key, then Owner demotes Admin -> key loses write access immediately
    const adminKeyRes = await apiRequest('post', '/api/v1/api-keys', {
      session: admin,
      body: { name: 'Admin Key', scopes: ['posts:read', 'posts:write'], expiresInDays: 30, keyType: 'api' },
    });
    const adminKey = adminKeyRes.body.plaintextKey as string;

    const demoteRes = await apiRequest('patch', `/api/v1/members/${adminMembershipId}`, {
      session: owner,
      body: { role: 'VIEWER' },
    });
    expect(demoteRes.status).toBe(200);

    const postAfterDemotion = await apiRequest('post', '/api/v1/posts', {
      bearerToken: adminKey,
      body: {
        title: 'Stale Key Write',
        content: 'Must fail because creator was demoted to VIEWER',
        platform: 'twitter',
        socialAccountId: accountId,
        status: 'DRAFT',
      },
    });
    expect(postAfterDemotion.status).toBe(403);
  });
});
