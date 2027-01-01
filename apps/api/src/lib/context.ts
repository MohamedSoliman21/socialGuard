import type { Request } from 'express';
import {
  OAUTH_SCOPES,
  resolveEffectivePermissions,
  type OAuthScope,
  type Permission,
  type Role,
} from '@socialguard/shared';
import {
  AuthenticationError,
  AuthorizationError,
  buildRateLimitHeaders,
  checkRateLimit,
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  NotFoundError,
  RATE_LIMIT_POLICIES,
  RateLimitError,
  SecurityViolationError,
  sha256Hex,
  validateCsrfRequest,
  verifyOAuthJwt,
} from '@socialguard/security';
import {
  and,
  apiKeys,
  connectToDatabase,
  eq,
  gt,
  isNull,
  isValidUuid,
  organizationMemberships,
  recordAuditLog,
  recordSecurityEvent,
  sessions,
  sql,
  TenantScope,
  users,
  type Database,
  type TenantScopedTable,
} from '@socialguard/db';
import { getClientIp, getRequestId, getUserAgent, SESSION_COOKIE_NAME } from './http';

export interface AuthContext {
  db: Database;
  userId: string;
  userEmail: string;
  userName: string;
  organizationId: string;
  role: Role;
  authType: 'SESSION' | 'API_KEY' | 'OAUTH_TOKEN';
  actorType: 'USER' | 'API_KEY' | 'OAUTH_TOKEN' | 'MCP_AGENT';
  sessionId?: string;
  apiKeyId?: string;
  apiKeyType?: 'api' | 'mcp_agent';
  tokenScopes?: OAuthScope[];
  effectivePermissions: Set<Permission>;
  tenant: TenantScope;
  ipAddress: string;
  userAgent: string;
  requestId: string;
  rateLimitHeaders: Record<string, string>;
}

export interface AuthenticateOptions {
  requireCsrf?: boolean;
  allowApiKey?: boolean;
  allowOAuth?: boolean;
  rateLimitPolicy?: keyof typeof RATE_LIMIT_POLICIES;
}

const HIGH_PRIVILEGE_PERMISSIONS = new Set<Permission>([
  'org:delete',
  'org:update',
  'members:invite',
  'members:update_role',
  'members:remove',
  'api_keys:write',
  'api_keys:revoke',
  'security:read',
  'security:manage',
  'sessions:revoke',
  'ai:approve',
  'ai:configure',
]);

function getAllowedOrigins(req: Request): string[] {
  const origins = [
    process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
    process.env.WEB_ORIGIN || 'http://localhost:3000',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:4000',
    'http://127.0.0.1:4000',
  ];
  const host = req.header('x-forwarded-host') || req.header('host');
  if (host) {
    const proto = req.header('x-forwarded-proto') || req.protocol || 'http';
    origins.push(`${proto}://${host}`);
  }
  return Array.from(new Set(origins));
}

/**
 * Authenticates every Express API request on the server, resolves active PostgreSQL
 * organization membership, enforces CSRF for cookie sessions, applies rate limits,
 * and computes least-privilege effective permissions.
 */
export async function authenticateRequest(
  req: Request,
  options: AuthenticateOptions = {}
): Promise<AuthContext> {
  const db = await connectToDatabase();
  const requestId = getRequestId(req);
  const ipAddress = getClientIp(req);
  const userAgent = getUserAgent(req);
  const policy = options.rateLimitPolicy ?? 'api';

  const authHeader = req.header('authorization');

  // 1. Bearer Authentication (API Key or OAuth 2.0 JWT) — strictly never falls back to cookies
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const rawToken = authHeader.slice(7).trim();
    if (!rawToken) {
      throw new AuthenticationError('Empty bearer token');
    }

    const rateKey = `bearer:${sha256Hex(rawToken).slice(0, 16)}`;
    const rl = checkRateLimit(rateKey, policy);
    const rateLimitHeaders = buildRateLimitHeaders(rl);
    if (!rl.allowed) {
      await recordSecurityEvent({
        organizationId: null,
        type: 'RATE_LIMIT_BREACH',
        severity: 'MEDIUM',
        ipAddress,
        userAgent,
        summary: `Rate limit exceeded on policy '${policy}' for bearer credential`,
        details: { policy, path: req.originalUrl },
      }).catch(() => undefined);
      throw new RateLimitError(rl.retryAfterSeconds);
    }

    // 1a. API Key or MCP Agent Key
    if (rawToken.startsWith('sg_live_') || rawToken.startsWith('sg_agent_')) {
      if (options.allowApiKey === false) {
        throw new AuthorizationError('API keys are not accepted on this endpoint');
      }

      const keyHash = sha256Hex(rawToken);
      const [apiKey] = await db
        .select()
        .from(apiKeys)
        .where(eq(apiKeys.keyHash, keyHash))
        .limit(1);

      if (!apiKey || apiKey.status !== 'ACTIVE' || apiKey.expiresAt <= new Date()) {
        if (apiKey && apiKey.status === 'ACTIVE' && apiKey.expiresAt <= new Date()) {
          await db.update(apiKeys).set({ status: 'EXPIRED' }).where(eq(apiKeys.id, apiKey.id));
        }
        throw new AuthenticationError('Invalid, revoked, or expired API key', 'INVALID_API_KEY');
      }

      const requestedOrgId = req.header('x-organization-id');
      if (requestedOrgId && requestedOrgId !== apiKey.organizationId) {
        await recordSecurityEvent({
          organizationId: apiKey.organizationId,
          type: 'CROSS_TENANT_ACCESS_ATTEMPT',
          severity: 'HIGH',
          actorId: apiKey.createdBy,
          actorEmail: `api-key:${apiKey.prefix}...${apiKey.lastFour}`,
          ipAddress,
          userAgent,
          summary: 'API key attempted to access a different organization via x-organization-id header',
          details: { requestedOrgId, keyOrgId: apiKey.organizationId, apiKeyId: apiKey.id },
        });
        await recordAuditLog({
          organizationId: apiKey.organizationId,
          actorId: apiKey.createdBy,
          actorEmail: `api-key:${apiKey.prefix}...${apiKey.lastFour}`,
          actorType: apiKey.keyType === 'mcp_agent' ? 'MCP_AGENT' : 'API_KEY',
          action: 'tenant.cross_org_header_attempt',
          resourceType: 'Organization',
          resourceId: requestedOrgId,
          outcome: 'DENIED',
          severity: 'HIGH',
          ipAddress,
          userAgent,
        });
        throw new AuthorizationError('API key is not authorized for the requested organization');
      }

      // Live creator membership check prevents stale privilege retention after demotion/removal
      const [[user], [membership]] = await Promise.all([
        db.select().from(users).where(eq(users.id, apiKey.createdBy)).limit(1),
        db
          .select()
          .from(organizationMemberships)
          .where(
            and(
              eq(organizationMemberships.organizationId, apiKey.organizationId),
              eq(organizationMemberships.userId, apiKey.createdBy)
            )
          )
          .limit(1),
      ]);

      if (!user || user.status !== 'ACTIVE' || !membership) {
        throw new AuthenticationError(
          'API key owner no longer holds active organization membership',
          'API_KEY_OWNER_INACTIVE'
        );
      }

      await db
        .update(apiKeys)
        .set({
          lastUsedAt: new Date(),
          lastUsedIp: ipAddress,
          usageCount: sql`${apiKeys.usageCount} + 1`,
        })
        .where(eq(apiKeys.id, apiKey.id));

      const scopes = apiKey.scopes as OAuthScope[];
      const effectivePermissions = resolveEffectivePermissions(membership.role, scopes);

      return {
        db,
        userId: user.id,
        userEmail: user.email,
        userName: user.name,
        organizationId: apiKey.organizationId,
        role: membership.role,
        authType: 'API_KEY',
        actorType: apiKey.keyType === 'mcp_agent' ? 'MCP_AGENT' : 'API_KEY',
        apiKeyId: apiKey.id,
        apiKeyType: apiKey.keyType,
        tokenScopes: scopes,
        effectivePermissions,
        tenant: new TenantScope(apiKey.organizationId, db),
        ipAddress,
        userAgent,
        requestId,
        rateLimitHeaders,
      };
    }

    // 1b. OAuth 2.0 Bearer JWT
    if (options.allowOAuth === false) {
      throw new AuthorizationError('OAuth tokens are not accepted on this endpoint');
    }
    const claims = verifyOAuthJwt(rawToken);
    if (!claims || claims.token_type !== 'access_token') {
      throw new AuthenticationError('Invalid or expired OAuth access token', 'INVALID_OAUTH_TOKEN');
    }

    const requestedOrgId = req.header('x-organization-id');
    if (requestedOrgId && requestedOrgId !== claims.org_id) {
      await recordSecurityEvent({
        organizationId: claims.org_id,
        type: 'CROSS_TENANT_ACCESS_ATTEMPT',
        severity: 'HIGH',
        actorId: claims.sub,
        actorEmail: claims.email ?? claims.sub,
        ipAddress,
        userAgent,
        summary: 'OAuth token attempted cross-organization access',
        details: { requestedOrgId, tokenOrgId: claims.org_id },
      });
      throw new AuthorizationError('OAuth token is not valid for the requested organization');
    }

    const [[user], [membership]] = await Promise.all([
      db.select().from(users).where(eq(users.id, claims.sub)).limit(1),
      db
        .select()
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.organizationId, claims.org_id),
            eq(organizationMemberships.userId, claims.sub)
          )
        )
        .limit(1),
    ]);

    if (!user || user.status !== 'ACTIVE' || !membership) {
      throw new AuthenticationError('OAuth subject is no longer an active organization member');
    }

    const validScopeSet = new Set<string>(OAUTH_SCOPES);
    const scopes = claims.scope
      .split(/\s+/)
      .filter((s): s is OAuthScope => validScopeSet.has(s));

    const effectivePermissions = resolveEffectivePermissions(membership.role, scopes);

    return {
      db,
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      organizationId: claims.org_id,
      role: membership.role,
      authType: 'OAUTH_TOKEN',
      actorType: 'OAUTH_TOKEN',
      tokenScopes: scopes,
      effectivePermissions,
      tenant: new TenantScope(claims.org_id, db),
      ipAddress,
      userAgent,
      requestId,
      rateLimitHeaders,
    };
  }

  // 2. Cookie Session Authentication
  const rl = checkRateLimit(`ip:${ipAddress}`, policy);
  const rateLimitHeaders = buildRateLimitHeaders(rl);
  if (!rl.allowed) {
    await recordSecurityEvent({
      organizationId: null,
      type: 'RATE_LIMIT_BREACH',
      severity: 'MEDIUM',
      ipAddress,
      userAgent,
      summary: `IP rate limit exceeded on policy '${policy}'`,
      details: { policy, path: req.originalUrl },
    }).catch(() => undefined);
    throw new RateLimitError(rl.retryAfterSeconds);
  }

  const rawSession = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  if (!rawSession) {
    throw new AuthenticationError('Authentication required');
  }

  const tokenHash = sha256Hex(rawSession);
  const [session] = await db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, new Date())
      )
    )
    .limit(1);

  if (!session) {
    throw new AuthenticationError('Session expired or revoked', 'SESSION_INVALID');
  }

  const [user] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
  if (!user || user.status !== 'ACTIVE') {
    throw new AuthenticationError('Account is inactive or suspended');
  }

  // Enforce CSRF on state-changing cookie-authenticated requests
  if (options.requireCsrf !== false) {
    try {
      const csrfHeader = req.header(CSRF_HEADER_NAME) ?? null;
      const csrfCookie = (req.cookies?.[CSRF_COOKIE_NAME] as string | undefined) ?? null;

      validateCsrfRequest({
        method: req.method,
        originHeader: req.header('origin') ?? null,
        refererHeader: req.header('referer') ?? null,
        csrfHeader,
        csrfCookie,
        expectedOrigins: getAllowedOrigins(req),
      });

      if (
        !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase()) &&
        csrfHeader !== session.csrfToken
      ) {
        throw new SecurityViolationError(
          'CSRF token does not match active session',
          'CSRF_SESSION_MISMATCH'
        );
      }
    } catch (err) {
      await recordSecurityEvent({
        organizationId: session.activeOrganizationId,
        type: 'INVALID_CSRF',
        severity: 'HIGH',
        actorId: user.id,
        actorEmail: user.email,
        ipAddress,
        userAgent,
        summary: `CSRF check failed on ${req.method} ${req.originalUrl}`,
        details: { code: err instanceof SecurityViolationError ? err.code : 'CSRF_FAILED' },
      }).catch(() => undefined);
      throw err;
    }
  }

  // Determine target organization (optional header override validated strictly against membership!)
  const requestedOrgId = req.header('x-organization-id');
  const targetOrgId = isValidUuid(requestedOrgId)
    ? requestedOrgId
    : session.activeOrganizationId;

  const [membership] = await db
    .select()
    .from(organizationMemberships)
    .where(
      and(
        eq(organizationMemberships.organizationId, targetOrgId),
        eq(organizationMemberships.userId, user.id)
      )
    )
    .limit(1);

  if (!membership) {
    await recordSecurityEvent({
      organizationId: session.activeOrganizationId,
      type: 'CROSS_TENANT_ACCESS_ATTEMPT',
      severity: 'HIGH',
      actorId: user.id,
      actorEmail: user.email,
      ipAddress,
      userAgent,
      summary: `User attempted to access organization ${targetOrgId} without membership`,
      details: { targetOrgId, activeOrgId: session.activeOrganizationId },
    });
    await recordAuditLog({
      organizationId: session.activeOrganizationId,
      actorId: user.id,
      actorEmail: user.email,
      actorType: 'USER',
      action: 'tenant.unauthorized_org_access',
      resourceType: 'Organization',
      resourceId: targetOrgId,
      outcome: 'DENIED',
      severity: 'HIGH',
      ipAddress,
      userAgent,
    });
    throw new AuthorizationError('You do not have access to this organization', 'ORG_ACCESS_DENIED');
  }

  if (Date.now() - session.lastActivityAt.getTime() > 60_000) {
    db.update(sessions)
      .set({ lastActivityAt: new Date() })
      .where(eq(sessions.id, session.id))
      .catch(() => undefined);
  }

  const effectivePermissions = resolveEffectivePermissions(membership.role);

  return {
    db,
    userId: user.id,
    userEmail: user.email,
    userName: user.name,
    organizationId: targetOrgId,
    role: membership.role,
    authType: 'SESSION',
    actorType: 'USER',
    sessionId: session.id,
    effectivePermissions,
    tenant: new TenantScope(targetOrgId, db),
    ipAddress,
    userAgent,
    requestId,
    rateLimitHeaders,
  };
}

/**
 * Enforces server-side RBAC + token scope intersection. Logs denials & escalation attempts.
 */
export async function requirePermission(
  ctx: AuthContext,
  permission: Permission,
  resourceType = 'Resource'
): Promise<void> {
  if (ctx.effectivePermissions.has(permission)) {
    return;
  }

  await recordAuditLog({
    organizationId: ctx.organizationId,
    actorId: ctx.userId,
    actorEmail: ctx.userEmail,
    actorType: ctx.actorType,
    action: `authz.denied.${permission}`,
    resourceType,
    outcome: 'DENIED',
    severity: HIGH_PRIVILEGE_PERMISSIONS.has(permission) ? 'HIGH' : 'MEDIUM',
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    metadata: {
      requiredPermission: permission,
      actorRole: ctx.role,
      authType: ctx.authType,
      tokenScopes: ctx.tokenScopes ?? null,
    },
  });

  if (HIGH_PRIVILEGE_PERMISSIONS.has(permission) || ctx.authType !== 'SESSION') {
    await recordSecurityEvent({
      organizationId: ctx.organizationId,
      type: 'PRIVILEGE_ESCALATION_ATTEMPT',
      severity: HIGH_PRIVILEGE_PERMISSIONS.has(permission) ? 'HIGH' : 'MEDIUM',
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      summary: `Blocked unauthorized attempt requiring '${permission}' by role '${ctx.role}'`,
      details: {
        requiredPermission: permission,
        actorRole: ctx.role,
        authType: ctx.authType,
        tokenScopes: ctx.tokenScopes ?? null,
      },
    });
  }

  throw new AuthorizationError(`Missing required permission '${permission}'`, 'PERMISSION_DENIED');
}

/**
 * Fetches a tenant-owned PostgreSQL row strictly bound to `ctx.organizationId`.
 * Silently records a CRITICAL CROSS_TENANT_ACCESS_ATTEMPT alert when the UUID exists
 * in another organization while returning a uniform 404 (zero existence oracle).
 */
export async function requireTenantResource<T extends TenantScopedTable>(
  ctx: AuthContext,
  table: T,
  resourceId: string | string[] | undefined,
  resourceType: string
): Promise<T['$inferSelect']> {
  if (!isValidUuid(resourceId)) {
    throw new NotFoundError(`${resourceType} not found`);
  }

  const row = await ctx.tenant.findById(table, resourceId);
  if (row) {
    return row;
  }

  const existsElsewhere = await ctx.tenant.existsInAnyTenant(table, resourceId);
  if (existsElsewhere) {
    await recordSecurityEvent({
      organizationId: ctx.organizationId,
      type: 'CROSS_TENANT_ACCESS_ATTEMPT',
      severity: 'CRITICAL',
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      summary: `Cross-tenant IDOR attempt on ${resourceType} (${resourceId})`,
      details: {
        resourceType,
        targetResourceId: resourceId,
        actorOrgId: ctx.organizationId,
        authType: ctx.authType,
      },
    });
    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'tenant.idor_blocked',
      resourceType,
      resourceId,
      outcome: 'DENIED',
      severity: 'CRITICAL',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });
  }

  throw new NotFoundError(`${resourceType} not found`);
}
