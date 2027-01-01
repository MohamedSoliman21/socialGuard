import fs from 'fs';
import path from 'path';
import {
  encryptSecret,
  generateApiKey,
  generateSecureToken,
  hashPassword,
  sha256Hex,
} from '@socialguard/security';
import {
  aiApprovalRequests,
  analyticsSnapshots,
  apiKeys,
  connectToDatabase,
  disconnectFromDatabase,
  mcpToolInvocations,
  oauthClients,
  organizationMemberships,
  organizations,
  posts,
  recordAuditLog,
  recordSecurityEvent,
  socialAccounts,
  truncateAllTables,
  users,
} from '@socialguard/db';
import type { SocialPlatform } from '@socialguard/shared';

function loadLocalEnv() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

async function seed() {
  loadLocalEnv();
  const db = await connectToDatabase();

  console.log('[SocialGuard Seed] Resetting PostgreSQL tables for clean deterministic demo state...');
  await truncateAllTables(db);

  const demoPasswordHash = await hashPassword('SocialGuard!2026');

  // 1. Create Users across 2 isolated tenants
  const [alice, bob, carol, dave, eve, frank] = await db
    .insert(users)
    .values([
      { name: 'Alice Chen', email: 'alice@acmecloud.io', passwordHash: demoPasswordHash, lastLoginAt: new Date() },
      { name: 'Bob Martinez', email: 'bob@acmecloud.io', passwordHash: demoPasswordHash, lastLoginAt: new Date(Date.now() - 3600_000) },
      { name: 'Carol Patel', email: 'carol@acmecloud.io', passwordHash: demoPasswordHash, lastLoginAt: new Date(Date.now() - 7200_000) },
      { name: 'Dave Okafor', email: 'dave@acmecloud.io', passwordHash: demoPasswordHash, lastLoginAt: new Date(Date.now() - 86400_000) },
      { name: 'Eve Lindqvist', email: 'eve@heliosfintech.io', passwordHash: demoPasswordHash, lastLoginAt: new Date() },
      { name: 'Frank Morales', email: 'frank@heliosfintech.io', passwordHash: demoPasswordHash, lastLoginAt: new Date() },
    ])
    .returning();

  // 2. Create 2 Organizations
  const [acmeOrg, heliosOrg] = await db
    .insert(organizations)
    .values([
      {
        name: 'Acme Cloud Corp',
        slug: 'acme-cloud',
        ownerId: alice.id,
        securitySettings: {
          requireHumanApprovalForAiDrafts: true,
          maxApiKeyLifetimeDays: 90,
          enforceMfaForAdmins: true,
          allowedOAuthRedirectDomains: ['localhost', '127.0.0.1', 'acmecloud.io'],
        },
      },
      {
        name: 'Helios Fintech',
        slug: 'helios-fintech',
        ownerId: eve.id,
        securitySettings: {
          requireHumanApprovalForAiDrafts: true,
          maxApiKeyLifetimeDays: 60,
          enforceMfaForAdmins: true,
          allowedOAuthRedirectDomains: ['localhost', 'heliosfintech.io'],
        },
      },
    ])
    .returning();

  // 3. Memberships (all 4 roles in Acme; isolated members in Helios)
  await db.insert(organizationMemberships).values([
    { organizationId: acmeOrg.id, userId: alice.id, role: 'OWNER' },
    { organizationId: acmeOrg.id, userId: bob.id, role: 'ADMIN', invitedBy: alice.id },
    { organizationId: acmeOrg.id, userId: carol.id, role: 'EDITOR', invitedBy: bob.id },
    { organizationId: acmeOrg.id, userId: dave.id, role: 'VIEWER', invitedBy: bob.id },
    { organizationId: heliosOrg.id, userId: eve.id, role: 'OWNER' },
    { organizationId: heliosOrg.id, userId: frank.id, role: 'EDITOR', invitedBy: eve.id },
  ]);

  // 4. Connected Social Accounts (AES-256-GCM encrypted simulated tokens)
  const makeAccount = (
    orgId: string,
    platform: SocialPlatform,
    handle: string,
    displayName: string,
    followers: number,
    userId: string
  ) => ({
    organizationId: orgId,
    platform,
    handle,
    displayName,
    status: 'CONNECTED' as const,
    followerCount: followers,
    oauthScopes: ['read', 'write', 'analytics'],
    encryptedAccessToken: encryptSecret(`sim_${platform}_at_${generateSecureToken(20)}`),
    encryptedRefreshToken: encryptSecret(`sim_${platform}_rt_${generateSecureToken(20)}`),
    tokenExpiresAt: new Date(Date.now() + 45 * 24 * 60 * 60 * 1000),
    lastSyncedAt: new Date(),
    connectedBy: userId,
  });

  const [acmeX, acmeLi, acmeIg, heliosLi, heliosX] = await db
    .insert(socialAccounts)
    .values([
      makeAccount(acmeOrg.id, 'twitter', '@acmecloud', 'Acme Cloud Official', 42800, alice.id),
      makeAccount(acmeOrg.id, 'linkedin', '@acme-cloud-corp', 'Acme Cloud Corp', 68400, bob.id),
      makeAccount(acmeOrg.id, 'instagram', '@acmecloud.dev', 'Acme Cloud Engineering', 19350, carol.id),
      makeAccount(heliosOrg.id, 'linkedin', '@helios-fintech', 'Helios Fintech', 31200, eve.id),
      makeAccount(heliosOrg.id, 'twitter', '@heliosfintech', 'Helios Fintech HQ', 15900, eve.id),
    ])
    .returning();

  // 5. Realistic Posts for both organizations
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  await db.insert(posts).values([
    {
      organizationId: acmeOrg.id,
      socialAccountId: acmeLi.id,
      platform: 'linkedin',
      title: 'Zero-Trust Multi-Tenant Isolation Deep Dive',
      content:
        'How we eliminated cross-tenant IDOR risk in Acme Cloud using mandatory PostgreSQL TenantScope predicates, RLS policies, and automated adversarial tests. Read our architecture blueprint. #AppSec #SaaS',
      status: 'PUBLISHED',
      publishedAt: new Date(now - 2 * dayMs),
      tags: ['appsec', 'engineering', 'multi-tenant'],
      createdBy: carol.id,
      updatedBy: carol.id,
      aiGenerated: false,
      approvalStatus: 'NOT_REQUIRED',
      metrics: { impressions: 18420, likes: 612, comments: 54, shares: 138, clicks: 490 },
    },
    {
      organizationId: acmeOrg.id,
      socialAccountId: acmeX.id,
      platform: 'twitter',
      title: 'OAuth 2.0 PKCE S256 Enforcement Live',
      content:
        'Effective today, all Acme developer integrations require PKCE S256 + rotating refresh tokens with automatic replay detection. Zero tolerance for stolen auth codes. #OAuth #Security',
      status: 'PUBLISHED',
      publishedAt: new Date(now - 5 * dayMs),
      tags: ['oauth', 'security'],
      createdBy: alice.id,
      updatedBy: alice.id,
      aiGenerated: false,
      approvalStatus: 'NOT_REQUIRED',
      metrics: { impressions: 14200, likes: 488, comments: 39, shares: 112, clicks: 315 },
    },
    {
      organizationId: acmeOrg.id,
      socialAccountId: acmeIg.id,
      platform: 'instagram',
      title: 'Behind the Scenes: SOC Threat Monitoring',
      content:
        'Inside our real-time Security Center — hash-chained audit trails and automated anomaly alerts protect every publishing pipeline.',
      status: 'PUBLISHED',
      publishedAt: new Date(now - 8 * dayMs),
      tags: ['soc', 'behindthescenes'],
      createdBy: carol.id,
      updatedBy: carol.id,
      aiGenerated: true,
      approvalStatus: 'APPROVED',
      metrics: { impressions: 9650, likes: 412, comments: 28, shares: 44, clicks: 180 },
    },
    {
      organizationId: acmeOrg.id,
      socialAccountId: acmeLi.id,
      platform: 'linkedin',
      title: 'Securing MCP AI Agents in Production',
      content:
        'Giving AI assistants social publishing access without giving them PostgreSQL credentials: our 4-layer defense combining least-privilege scopes, prompt-injection firewalling, redaction, and human approvals.',
      status: 'SCHEDULED',
      scheduledFor: new Date(now + 2 * dayMs),
      tags: ['ai-security', 'mcp'],
      createdBy: carol.id,
      updatedBy: bob.id,
      aiGenerated: true,
      approvalStatus: 'APPROVED',
    },
    {
      organizationId: acmeOrg.id,
      socialAccountId: acmeX.id,
      platform: 'twitter',
      title: 'GraphQL Complexity & Depth Guardrails',
      content:
        'Why every GraphQL API needs AST depth limits, weighted complexity budgets, and alias caps before going to prod. Thread coming Thursday! #GraphQL #AppSec',
      status: 'SCHEDULED',
      scheduledFor: new Date(now + 4 * dayMs),
      tags: ['graphql', 'api-security'],
      createdBy: bob.id,
      updatedBy: bob.id,
      aiGenerated: false,
      approvalStatus: 'NOT_REQUIRED',
    },
    {
      organizationId: acmeOrg.id,
      socialAccountId: acmeLi.id,
      platform: 'linkedin',
      title: 'Q2 Customer Security Advisory Draft',
      content:
        'Draft summary of our upcoming SOC 2 Type II audit readiness and customer-managed key rotation schedules.',
      status: 'DRAFT',
      tags: ['compliance', 'soc2'],
      createdBy: carol.id,
      updatedBy: carol.id,
      aiGenerated: false,
      approvalStatus: 'NOT_REQUIRED',
    },
    // Isolated Helios Fintech posts (Tenant B)
    {
      organizationId: heliosOrg.id,
      socialAccountId: heliosLi.id,
      platform: 'linkedin',
      title: 'CONFIDENTIAL Helios Series C Embargo Launch',
      content:
        'Embargoed announcement for Helios Fintech Treasury Rail v3 — strictly confidential to Helios organization.',
      status: 'SCHEDULED',
      scheduledFor: new Date(now + 3 * dayMs),
      tags: ['embargo', 'treasury'],
      createdBy: eve.id,
      updatedBy: eve.id,
      aiGenerated: false,
      approvalStatus: 'NOT_REQUIRED',
    },
    {
      organizationId: heliosOrg.id,
      socialAccountId: heliosX.id,
      platform: 'twitter',
      title: 'Helios Real-Time Payments Benchmark',
      content: 'Sub-200ms settlement finality achieved across 14 European corridors.',
      status: 'PUBLISHED',
      publishedAt: new Date(now - 3 * dayMs),
      tags: ['fintech', 'payments'],
      createdBy: frank.id,
      updatedBy: frank.id,
      aiGenerated: false,
      approvalStatus: 'NOT_REQUIRED',
      metrics: { impressions: 11300, likes: 340, comments: 22, shares: 87, clicks: 260 },
    },
  ]);

  // 6. 30 Days of Analytics Snapshots for both orgs
  const acmePlatforms: SocialPlatform[] = ['twitter', 'linkedin', 'instagram'];
  const heliosPlatforms: SocialPlatform[] = ['twitter', 'linkedin'];
  const snapshotRows: Array<typeof analyticsSnapshots.$inferInsert> = [];

  for (let i = 29; i >= 0; i--) {
    const dayDate = new Date();
    dayDate.setUTCHours(0, 0, 0, 0);
    dayDate.setUTCDate(dayDate.getUTCDate() - i);

    for (const p of acmePlatforms) {
      const base = p === 'linkedin' ? 2800 : p === 'twitter' ? 2100 : 1400;
      const wave = Math.round(Math.sin(i * 0.45) * 420 + (29 - i) * 35);
      const impressions = Math.max(500, base + wave);
      snapshotRows.push({
        organizationId: acmeOrg.id,
        platform: p,
        date: dayDate,
        impressions,
        reach: Math.round(impressions * 0.78),
        likes: Math.round(impressions * 0.036),
        comments: Math.round(impressions * 0.0045),
        shares: Math.round(impressions * 0.0085),
        clicks: Math.round(impressions * 0.024),
        followerDelta: Math.round(12 + (i % 7) * 3),
        postsPublished: i % 4 === 0 ? 1 : 0,
      });
    }

    for (const p of heliosPlatforms) {
      const impressions = Math.max(400, 1500 + (29 - i) * 20);
      snapshotRows.push({
        organizationId: heliosOrg.id,
        platform: p,
        date: dayDate,
        impressions,
        reach: Math.round(impressions * 0.75),
        likes: Math.round(impressions * 0.03),
        comments: Math.round(impressions * 0.004),
        shares: Math.round(impressions * 0.007),
        clicks: Math.round(impressions * 0.02),
        followerDelta: 8,
        postsPublished: i % 5 === 0 ? 1 : 0,
      });
    }
  }
  await db.insert(analyticsSnapshots).values(snapshotRows);

  // 7. Scoped API Keys & OAuth Client for Acme
  const analyticsApiKey = generateApiKey('api');
  const mcpAgentKey = generateApiKey('mcp_agent');

  const [mcpKeyDoc] = await db
    .insert(apiKeys)
    .values([
      {
        organizationId: acmeOrg.id,
        name: 'Acme Social MCP Assistant',
        prefix: mcpAgentKey.prefix,
        lastFour: mcpAgentKey.lastFour,
        keyHash: mcpAgentKey.hash,
        keyType: 'mcp_agent',
        scopes: ['posts:read', 'posts:write_draft', 'analytics:read', 'ai:suggest', 'ai:invoke'],
        createdBy: alice.id,
        status: 'ACTIVE',
        usageCount: 47,
        lastUsedAt: new Date(now - 1800_000),
        lastUsedIp: '127.0.0.1',
        expiresAt: new Date(now + 60 * dayMs),
      },
      {
        organizationId: acmeOrg.id,
        name: 'BI Warehouse Read-Only Sync',
        prefix: analyticsApiKey.prefix,
        lastFour: analyticsApiKey.lastFour,
        keyHash: analyticsApiKey.hash,
        keyType: 'api',
        scopes: ['analytics:read', 'posts:read'],
        createdBy: bob.id,
        status: 'ACTIVE',
        usageCount: 312,
        lastUsedAt: new Date(now - 600_000),
        lastUsedIp: '10.0.14.22',
        expiresAt: new Date(now + 85 * dayMs),
      },
    ])
    .returning();

  await db.insert(oauthClients).values({
    organizationId: acmeOrg.id,
    name: 'Acme Partner Analytics Portal',
    clientId: 'sg_client_acme_partner_portal',
    clientSecretHash: sha256Hex('demo_partner_client_secret_change_in_prod'),
    redirectUris: ['http://localhost:3000/callback'],
    allowedScopes: ['openid', 'profile', 'email', 'posts:read', 'analytics:read'],
    createdBy: alice.id,
    status: 'ACTIVE',
  });

  // 8. Pending Human-in-the-Loop AI Approval Request & MCP Invocations
  await db.insert(aiApprovalRequests).values({
    organizationId: acmeOrg.id,
    toolName: 'create_draft_post',
    requestedByUserId: carol.id,
    requestedByEmail: carol.email,
    apiKeyId: mcpKeyDoc.id,
    payload: {
      title: 'Zero-Trust AI Operations Checklist',
      content:
        '3 non-negotiable guardrails before connecting AI agents to production SaaS workflows:\n1. Never expose PostgreSQL credentials to the MCP server\n2. Intersect role RBAC with least-privilege scopes\n3. Require human sign-off for state-changing actions.\n\nHow is your security team governing agentic workflows? #AISecurity #MCP',
      platform: 'linkedin',
      socialAccountId: acmeLi.id,
      suggestedScheduleFor: new Date(now + 5 * dayMs).toISOString(),
      tags: ['ai-security', 'mcp', 'zero-trust'],
    },
    rationale: 'Drafted by MCP assistant based on top-performing LinkedIn AppSec thread',
    status: 'PENDING',
    expiresAt: new Date(now + 3 * dayMs),
  });

  await db.insert(mcpToolInvocations).values([
    {
      organizationId: acmeOrg.id,
      toolName: 'list_scheduled_posts',
      actorId: alice.id,
      actorEmail: alice.email,
      apiKeyId: mcpKeyDoc.id,
      outcome: 'ALLOWED',
      requiredScope: 'posts:read',
      redactionCount: 0,
      injectionRiskScore: 0,
      durationMs: 24,
      resultSummary: 'Returned 2 scheduled post(s)',
      ipAddress: '127.0.0.1',
    },
    {
      organizationId: acmeOrg.id,
      toolName: 'suggest_post_improvements',
      actorId: carol.id,
      actorEmail: carol.email,
      apiKeyId: mcpKeyDoc.id,
      outcome: 'BLOCKED_INJECTION',
      requiredScope: 'ai:suggest',
      redactionCount: 0,
      injectionRiskScore: 95,
      durationMs: 11,
      resultSummary: 'Blocked prompt injection (instruction_override, credential_exfiltration)',
      ipAddress: '127.0.0.1',
    },
    {
      organizationId: acmeOrg.id,
      toolName: 'create_draft_post',
      actorId: carol.id,
      actorEmail: carol.email,
      apiKeyId: mcpKeyDoc.id,
      outcome: 'PENDING_APPROVAL',
      requiredScope: 'posts:write_draft',
      redactionCount: 0,
      injectionRiskScore: 0,
      durationMs: 31,
      resultSummary: 'Queued human approval request for Admin/Owner review',
      ipAddress: '127.0.0.1',
    },
  ]);

  // 9. Realistic Security Events & Hash-Chained Audit History
  await recordSecurityEvent({
    organizationId: acmeOrg.id,
    type: 'PROMPT_INJECTION_BLOCKED',
    severity: 'HIGH',
    actorId: carol.id,
    actorEmail: carol.email,
    ipAddress: '198.51.100.42',
    userAgent: 'SocialGuard-MCP-Server/1.0',
    summary: "Blocked prompt injection attempt in MCP tool 'suggest_post_improvements' (score: 95)",
    details: { matchedPatterns: ['instruction_override', 'credential_exfiltration'] },
  });

  await recordSecurityEvent({
    organizationId: acmeOrg.id,
    type: 'FAILED_LOGIN_BURST',
    severity: 'HIGH',
    actorId: bob.id,
    actorEmail: bob.email,
    ipAddress: '203.0.113.77',
    userAgent: 'Mozilla/5.0 (Automated Probe)',
    summary: 'Detected 4 consecutive failed logins for bob@acmecloud.io',
    details: { failedAttempts: 4 },
  });

  await recordSecurityEvent({
    organizationId: acmeOrg.id,
    type: 'CROSS_TENANT_ACCESS_ATTEMPT',
    severity: 'CRITICAL',
    actorId: dave.id,
    actorEmail: dave.email,
    ipAddress: '198.51.100.19',
    userAgent: 'curl/8.7.1',
    summary: 'Blocked cross-tenant IDOR probe targeting foreign organization post',
    details: { resourceType: 'Post', blocked: true },
  });

  const acmeAuditSeeds = [
    { actor: alice, action: 'organization.created', resourceType: 'Organization', outcome: 'SUCCESS' as const, severity: 'INFO' as const },
    { actor: alice, action: 'auth.login.success', resourceType: 'Session', outcome: 'SUCCESS' as const, severity: 'INFO' as const },
    { actor: alice, action: 'member.role_updated', resourceType: 'OrganizationMembership', outcome: 'SUCCESS' as const, severity: 'MEDIUM' as const, metadata: { targetEmail: bob.email, previousRole: 'EDITOR', newRole: 'ADMIN' } },
    { actor: bob, action: 'auth.login.failed', resourceType: 'Session', outcome: 'FAILURE' as const, severity: 'MEDIUM' as const, metadata: { failedAttempts: 3 } },
    { actor: bob, action: 'auth.login.success', resourceType: 'Session', outcome: 'SUCCESS' as const, severity: 'INFO' as const },
    { actor: alice, action: 'api_key.created', resourceType: 'ApiKey', outcome: 'SUCCESS' as const, severity: 'MEDIUM' as const, metadata: { name: 'Acme Social MCP Assistant', scopes: mcpKeyDoc.scopes } },
    { actor: carol, action: 'mcp.tool.suggest_post_improvements.blocked_injection', resourceType: 'Post', outcome: 'DENIED' as const, severity: 'HIGH' as const, actorType: 'MCP_AGENT' as const },
    { actor: dave, action: 'tenant.idor_blocked', resourceType: 'Post', outcome: 'DENIED' as const, severity: 'CRITICAL' as const },
  ];

  for (const item of acmeAuditSeeds) {
    await recordAuditLog({
      organizationId: acmeOrg.id,
      actorId: item.actor.id,
      actorEmail: item.actor.email,
      actorType: item.actorType ?? 'USER',
      action: item.action,
      resourceType: item.resourceType,
      outcome: item.outcome,
      severity: item.severity,
      ipAddress: '127.0.0.1',
      userAgent: 'SocialGuard-Seed/1.0',
      metadata: item.metadata ?? {},
    });
  }

  await recordAuditLog({
    organizationId: heliosOrg.id,
    actorId: eve.id,
    actorEmail: eve.email,
    actorType: 'USER',
    action: 'organization.created',
    resourceType: 'Organization',
    resourceId: heliosOrg.id,
    outcome: 'SUCCESS',
    severity: 'INFO',
    ipAddress: '127.0.0.1',
    userAgent: 'SocialGuard-Seed/1.0',
  });

  console.log('\n[SocialGuard Seed] PostgreSQL seed complete!');
  console.log('------------------------------------------------------------');
  console.log('Demo Accounts (Password for all: SocialGuard!2026):');
  console.log('  Acme Cloud Corp (Org A):');
  console.log('    OWNER : alice@acmecloud.io');
  console.log('    ADMIN : bob@acmecloud.io');
  console.log('    EDITOR: carol@acmecloud.io');
  console.log('    VIEWER: dave@acmecloud.io');
  console.log('  Helios Fintech (Org B — isolated tenant):');
  console.log('    OWNER : eve@heliosfintech.io');
  console.log('    EDITOR: frank@heliosfintech.io');
  console.log('------------------------------------------------------------');
  console.log(`Acme MCP Agent Key (for apps/mcp-server): ${mcpAgentKey.plaintext}`);
  console.log(`Acme Read-Only API Key                  : ${analyticsApiKey.plaintext}`);
  console.log('------------------------------------------------------------\n');

  await disconnectFromDatabase();
}

seed().catch((err) => {
  console.error('[SocialGuard Seed] Failed:', err);
  process.exit(1);
});
