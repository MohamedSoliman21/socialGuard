import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { OAuthScope, Role, SocialPlatform, PostStatus } from '@socialguard/shared';

export interface OrgSecuritySettings {
  requireHumanApprovalForAiDrafts: boolean;
  maxApiKeyLifetimeDays: number;
  dailyAiRequestLimit?: number;
  enforceMfaForAdmins: boolean;
  allowedOAuthRedirectDomains: string[];
}

export interface PostMetrics {
  impressions: number;
  likes: number;
  comments: number;
  shares: number;
  clicks: number;
}

export interface AiDraftPayload {
  title: string;
  content: string;
  platform: SocialPlatform;
  socialAccountId: string;
  suggestedScheduleFor?: string | null;
  tags: string[];
}

export const SECURITY_EVENT_TYPES = [
  'FAILED_LOGIN_BURST',
  'ACCOUNT_LOCKOUT',
  'CROSS_TENANT_ACCESS_ATTEMPT',
  'PRIVILEGE_ESCALATION_ATTEMPT',
  'PROMPT_INJECTION_BLOCKED',
  'RATE_LIMIT_BREACH',
  'INVALID_CSRF',
  'SQL_OR_PAYLOAD_INJECTION_ATTEMPT',
  'OAUTH_REPLAY_DETECTED',
  'SENSITIVE_DATA_REDACTED',
  'GRAPHQL_ABUSE_BLOCKED',
] as const;

export type SecurityEventType = (typeof SECURITY_EVENT_TYPES)[number];

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    passwordHash: text('password_hash').notNull(),
    status: text('status').$type<'ACTIVE' | 'SUSPENDED'>().notNull().default('ACTIVE'),
    failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    mfaEnabled: boolean('mfa_enabled').notNull().default(false),
    mfaSecretEncrypted: text('mfa_secret_encrypted'),
    mfaRecoveryHashes: jsonb('mfa_recovery_hashes').$type<string[]>().notNull().default([]),
    oidcSubject: text('oidc_subject'),
    oidcIssuer: text('oidc_issuer'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('users_email_idx').on(t.email)]
);

export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    securitySettings: jsonb('security_settings')
      .$type<OrgSecuritySettings>()
      .notNull()
      .default({
        requireHumanApprovalForAiDrafts: true,
        maxApiKeyLifetimeDays: 90,
        enforceMfaForAdmins: false,
        allowedOAuthRedirectDomains: ['localhost', '127.0.0.1'],
      }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('organizations_slug_idx').on(t.slug)]
);

export const organizationMemberships = pgTable(
  'organization_memberships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').$type<Role>().notNull().default('VIEWER'),
    invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('org_memberships_org_user_idx').on(t.organizationId, t.userId),
    index('org_memberships_user_idx').on(t.userId),
  ]
);

export const invitations = pgTable(
  'invitations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    role: text('role').$type<Role>().notNull(),
    tokenHash: text('token_hash').notNull(),
    invitedBy: uuid('invited_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status')
      .$type<'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED'>()
      .notNull()
      .default('PENDING'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedBy: uuid('accepted_by').references(() => users.id, { onDelete: 'set null' }),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('invitations_token_hash_idx').on(t.tokenHash),
    index('invitations_org_idx').on(t.organizationId),
  ]
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    activeOrganizationId: uuid('active_organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    csrfToken: text('csrf_token').notNull(),
    authMethod: text('auth_method').$type<'password' | 'oidc'>().notNull().default('password'),
    ipAddress: text('ip_address').notNull().default('unknown'),
    userAgent: text('user_agent').notNull().default('unknown'),
    lastActivityAt: timestamp('last_activity_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('sessions_token_hash_idx').on(t.tokenHash),
    index('sessions_user_idx').on(t.userId),
    index('sessions_org_idx').on(t.activeOrganizationId),
  ]
);

export const socialAccounts = pgTable(
  'social_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    platform: text('platform').$type<SocialPlatform>().notNull(),
    handle: text('handle').notNull(),
    displayName: text('display_name').notNull(),
    status: text('status')
      .$type<'CONNECTED' | 'PAUSED' | 'EXPIRED'>()
      .notNull()
      .default('CONNECTED'),
    followerCount: integer('follower_count').notNull().default(0),
    oauthScopes: jsonb('oauth_scopes').$type<string[]>().notNull().default(['read', 'write', 'analytics']),
    encryptedAccessToken: text('encrypted_access_token').notNull(),
    encryptedRefreshToken: text('encrypted_refresh_token').notNull(),
    tokenExpiresAt: timestamp('token_expires_at', { withTimezone: true }).notNull(),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }).notNull().defaultNow(),
    connectedBy: uuid('connected_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('social_accounts_org_platform_handle_idx').on(
      t.organizationId,
      t.platform,
      t.handle
    ),
    index('social_accounts_org_idx').on(t.organizationId),
  ]
);

export const posts = pgTable(
  'posts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    socialAccountId: uuid('social_account_id')
      .notNull()
      .references(() => socialAccounts.id, { onDelete: 'cascade' }),
    platform: text('platform').$type<SocialPlatform>().notNull(),
    title: text('title').notNull(),
    content: text('content').notNull(),
    status: text('status').$type<PostStatus>().notNull().default('DRAFT'),
    scheduledFor: timestamp('scheduled_for', { withTimezone: true }),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    updatedBy: uuid('updated_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    aiGenerated: boolean('ai_generated').notNull().default(false),
    approvalStatus: text('approval_status')
      .$type<'NOT_REQUIRED' | 'PENDING' | 'APPROVED' | 'REJECTED'>()
      .notNull()
      .default('NOT_REQUIRED'),
    aiApprovalRequestId: uuid('ai_approval_request_id'),
    metrics: jsonb('metrics')
      .$type<PostMetrics>()
      .notNull()
      .default({ impressions: 0, likes: 0, comments: 0, shares: 0, clicks: 0 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('posts_org_status_sched_idx').on(t.organizationId, t.status, t.scheduledFor),
    index('posts_org_created_idx').on(t.organizationId, t.createdAt),
  ]
);

export const analyticsSnapshots = pgTable(
  'analytics_snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    platform: text('platform').$type<SocialPlatform>().notNull(),
    date: timestamp('date', { withTimezone: true }).notNull(),
    impressions: integer('impressions').notNull().default(0),
    reach: integer('reach').notNull().default(0),
    likes: integer('likes').notNull().default(0),
    comments: integer('comments').notNull().default(0),
    shares: integer('shares').notNull().default(0),
    clicks: integer('clicks').notNull().default(0),
    followerDelta: integer('follower_delta').notNull().default(0),
    postsPublished: integer('posts_published').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('analytics_org_platform_date_idx').on(t.organizationId, t.platform, t.date),
    index('analytics_org_date_idx').on(t.organizationId, t.date),
  ]
);

export const apiKeys = pgTable(
  'api_keys',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    prefix: text('prefix').notNull(),
    lastFour: text('last_four').notNull(),
    keyHash: text('key_hash').notNull(),
    keyType: text('key_type').$type<'api' | 'mcp_agent'>().notNull().default('api'),
    scopes: jsonb('scopes').$type<OAuthScope[]>().notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: text('status')
      .$type<'ACTIVE' | 'REVOKED' | 'EXPIRED'>()
      .notNull()
      .default('ACTIVE'),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    lastUsedIp: text('last_used_ip'),
    usageCount: integer('usage_count').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedBy: uuid('revoked_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('api_keys_hash_idx').on(t.keyHash),
    index('api_keys_org_idx').on(t.organizationId),
  ]
);

export const oauthClients = pgTable(
  'oauth_clients',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    clientId: text('client_id').notNull(),
    clientSecretHash: text('client_secret_hash').notNull(),
    redirectUris: jsonb('redirect_uris').$type<string[]>().notNull(),
    allowedScopes: jsonb('allowed_scopes').$type<OAuthScope[]>().notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: text('status').$type<'ACTIVE' | 'REVOKED'>().notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('oauth_clients_client_id_idx').on(t.clientId),
    index('oauth_clients_org_idx').on(t.organizationId),
  ]
);

export const oauthAuthorizationCodes = pgTable(
  'oauth_authorization_codes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    codeHash: text('code_hash').notNull(),
    clientId: text('client_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    redirectUri: text('redirect_uri').notNull(),
    scopes: jsonb('scopes').$type<OAuthScope[]>().notNull(),
    codeChallenge: text('code_challenge').notNull(),
    codeChallengeMethod: text('code_challenge_method').$type<'S256'>().notNull().default('S256'),
    nonce: text('nonce'),
    usedAt: timestamp('used_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('oauth_codes_hash_idx').on(t.codeHash)]
);

export const oauthRefreshTokens = pgTable(
  'oauth_refresh_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tokenHash: text('token_hash').notNull(),
    clientId: text('client_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    scopes: jsonb('scopes').$type<OAuthScope[]>().notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    replacedByHash: text('replaced_by_hash'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('oauth_refresh_hash_idx').on(t.tokenHash)]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id, {
      onDelete: 'set null',
    }),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull().default('anonymous'),
    actorType: text('actor_type')
      .$type<'USER' | 'API_KEY' | 'OAUTH_TOKEN' | 'MCP_AGENT' | 'SYSTEM'>()
      .notNull()
      .default('USER'),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id'),
    outcome: text('outcome').$type<'SUCCESS' | 'DENIED' | 'FAILURE'>().notNull(),
    severity: text('severity')
      .$type<'INFO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'>()
      .notNull()
      .default('INFO'),
    ipAddress: text('ip_address').notNull().default('unknown'),
    userAgent: text('user_agent').notNull().default('unknown'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    sequence: integer('sequence').notNull().default(1),
    previousHash: text('previous_hash').notNull(),
    entryHash: text('entry_hash').notNull(),
    recordedAtIso: text('recorded_at_iso').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('audit_logs_org_seq_idx').on(t.organizationId, t.sequence),
    index('audit_logs_org_created_idx').on(t.organizationId, t.createdAt),
  ]
);

export const securityEvents = pgTable(
  'security_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    type: text('type').$type<SecurityEventType>().notNull(),
    severity: text('severity').$type<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'>().notNull(),
    status: text('status')
      .$type<'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED' | 'FALSE_POSITIVE'>()
      .notNull()
      .default('OPEN'),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull().default('anonymous'),
    ipAddress: text('ip_address').notNull().default('unknown'),
    userAgent: text('user_agent').notNull().default('unknown'),
    summary: text('summary').notNull(),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'set null' }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolutionNote: text('resolution_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('security_events_org_created_idx').on(t.organizationId, t.createdAt)]
);

export const aiApprovalRequests = pgTable(
  'ai_approval_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    toolName: text('tool_name').notNull(),
    requestedByUserId: uuid('requested_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    requestedByEmail: text('requested_by_email').notNull(),
    apiKeyId: uuid('api_key_id').references(() => apiKeys.id, { onDelete: 'set null' }),
    payload: jsonb('payload').$type<AiDraftPayload>().notNull(),
    rationale: text('rationale').notNull().default(''),
    status: text('status')
      .$type<'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED'>()
      .notNull()
      .default('PENDING'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedByEmail: text('reviewed_by_email'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNote: text('review_note'),
    resultingPostId: uuid('resulting_post_id').references(() => posts.id, { onDelete: 'set null' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('ai_approvals_org_status_idx').on(t.organizationId, t.status, t.createdAt)]
);

export const mcpToolInvocations = pgTable(
  'mcp_tool_invocations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    toolName: text('tool_name').notNull(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull(),
    apiKeyId: uuid('api_key_id').references(() => apiKeys.id, { onDelete: 'set null' }),
    outcome: text('outcome')
      .$type<
        | 'ALLOWED'
        | 'PENDING_APPROVAL'
        | 'DENIED'
        | 'BLOCKED_INJECTION'
        | 'RATE_LIMITED'
        | 'VALIDATION_ERROR'
      >()
      .notNull(),
    requiredScope: text('required_scope').notNull(),
    redactionCount: integer('redaction_count').notNull().default(0),
    redactionCategories: jsonb('redaction_categories').$type<string[]>().notNull().default([]),
    injectionRiskScore: integer('injection_risk_score').notNull().default(0),
    durationMs: integer('duration_ms').notNull().default(0),
    sanitizedArgs: jsonb('sanitized_args').$type<Record<string, unknown>>().notNull().default({}),
    resultSummary: text('result_summary').notNull().default(''),
    ipAddress: text('ip_address').notNull().default('unknown'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('mcp_invocations_org_created_idx').on(t.organizationId, t.createdAt)]
);

export const aiProviderConfigs = pgTable(
  'ai_provider_configs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    provider: text('provider').$type<'gemini' | 'openai' | 'anthropic'>().notNull(),
    model: text('model').notNull(),
    encryptedApiKey: text('encrypted_api_key').notNull(),
    keyPrefix: text('key_prefix').notNull(),
    keyLastFour: text('key_last_four').notNull(),
    configuredBy: uuid('configured_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('ai_provider_configs_org_idx').on(t.organizationId)]
);

export const securityWebhooks = pgTable(
  'security_webhooks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    url: text('url').notNull(),
    encryptedSecret: text('encrypted_secret').notNull(),
    events: jsonb('events').$type<string[]>().notNull().default(['CRITICAL', 'HIGH']),
    active: boolean('active').notNull().default(true),
    lastDeliveredAt: timestamp('last_delivered_at', { withTimezone: true }),
    lastStatusCode: integer('last_status_code'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('security_webhooks_org_idx').on(t.organizationId)]
);

export const schema = {
  users,
  organizations,
  organizationMemberships,
  invitations,
  sessions,
  socialAccounts,
  posts,
  analyticsSnapshots,
  apiKeys,
  oauthClients,
  oauthAuthorizationCodes,
  oauthRefreshTokens,
  auditLogs,
  securityEvents,
  aiApprovalRequests,
  mcpToolInvocations,
  aiProviderConfigs,
  securityWebhooks,
};
