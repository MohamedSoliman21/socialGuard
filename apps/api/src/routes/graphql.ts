import { Router } from 'express';
import {
  GraphQLError,
  buildSchema,
  execute,
  parse,
  specifiedRules,
  validate,
} from 'graphql';
import { createPostSchema, type PostStatus, type SocialPlatform } from '@socialguard/shared';
import { ValidationError } from '@socialguard/security';
import {
  aiApprovalRequests,
  analyticsSnapshots,
  and,
  apiKeys,
  auditLogs,
  desc,
  eq,
  gte,
  organizations,
  posts,
  recordAuditLog,
  recordSecurityEvent,
  socialAccounts,
  type SQL,
} from '@socialguard/db';
import {
  authenticateRequest,
  requirePermission,
  requireTenantResource,
  type AuthContext,
} from '../lib/context';
import {
  createSecurityValidationRules,
  getGraphQLLimits,
} from '../lib/graphql-security';
import { asyncHandler, setRateLimitHeaders } from '../lib/http';

const schema = buildSchema(/* GraphQL */ `
  type Viewer {
    id: ID!
    email: String!
    name: String!
    role: String!
    organizationId: ID!
    authType: String!
    permissions: [String!]!
  }

  type OrganizationInfo {
    id: ID!
    name: String!
    slug: String!
    requireHumanApprovalForAiDrafts: Boolean!
    maxApiKeyLifetimeDays: Int!
  }

  type PostMetrics {
    impressions: Int!
    likes: Int!
    comments: Int!
    shares: Int!
    clicks: Int!
  }

  type PostNode {
    id: ID!
    title: String!
    content: String!
    platform: String!
    status: String!
    socialAccountId: ID!
    scheduledFor: String
    publishedAt: String
    tags: [String!]!
    aiGenerated: Boolean!
    approvalStatus: String!
    metrics: PostMetrics!
    createdAt: String!
  }

  type SocialAccountNode {
    id: ID!
    platform: String!
    handle: String!
    displayName: String!
    status: String!
    followerCount: Int!
    oauthScopes: [String!]!
    tokenExpiresAt: String!
  }

  type AnalyticsSummary {
    rangeDays: Int!
    impressions: Int!
    reach: Int!
    likes: Int!
    comments: Int!
    shares: Int!
    clicks: Int!
    engagementRate: Float!
  }

  type ApiKeyNode {
    id: ID!
    name: String!
    prefix: String!
    lastFour: String!
    keyType: String!
    scopes: [String!]!
    status: String!
    expiresAt: String!
  }

  type AuditLogNode {
    id: ID!
    sequence: Int!
    actorEmail: String!
    action: String!
    resourceType: String!
    outcome: String!
    severity: String!
    createdAt: String!
  }

  type AiApprovalNode {
    id: ID!
    toolName: String!
    requestedByEmail: String!
    status: String!
    rationale: String!
    createdAt: String!
  }

  input CreatePostInput {
    title: String!
    content: String!
    platform: String!
    socialAccountId: ID!
    status: String
    scheduledFor: String
    tags: [String!]
  }

  type Query {
    viewer: Viewer!
    organization: OrganizationInfo!
    posts(limit: Int = 20, status: String, platform: String): [PostNode!]!
    post(id: ID!): PostNode
    socialAccounts(limit: Int = 20): [SocialAccountNode!]!
    analyticsSummary(days: Int = 30, platform: String): AnalyticsSummary!
    apiKeys(limit: Int = 20): [ApiKeyNode!]!
    auditLogs(limit: Int = 20): [AuditLogNode!]!
    aiApprovals(limit: Int = 20): [AiApprovalNode!]!
  }

  type Mutation {
    createPost(input: CreatePostInput!): PostNode!
    deletePost(id: ID!): Boolean!
  }
`);

function clampLimit(raw?: number | null, max = 50): number {
  const n = raw ?? 20;
  if (!Number.isInteger(n) || n < 1) return 20;
  if (n > max) {
    throw new GraphQLError(`Pagination limit cannot exceed ${max}`, {
      extensions: { code: 'PAGINATION_LIMIT_EXCEEDED' },
    });
  }
  return n;
}

function createResolvers(ctx: AuthContext) {
  return {
    viewer: () => ({
      id: ctx.userId,
      email: ctx.userEmail,
      name: ctx.userName,
      role: ctx.role,
      organizationId: ctx.organizationId,
      authType: ctx.authType,
      permissions: Array.from(ctx.effectivePermissions),
    }),

    organization: async () => {
      await requirePermission(ctx, 'org:read', 'Organization');
      const [org] = await ctx.db
        .select()
        .from(organizations)
        .where(eq(organizations.id, ctx.organizationId))
        .limit(1);
      if (!org) throw new GraphQLError('Organization not found');
      return {
        id: org.id,
        name: org.name,
        slug: org.slug,
        requireHumanApprovalForAiDrafts: org.securitySettings.requireHumanApprovalForAiDrafts,
        maxApiKeyLifetimeDays: org.securitySettings.maxApiKeyLifetimeDays,
      };
    },

    posts: async (args: { limit?: number; status?: PostStatus; platform?: SocialPlatform }) => {
      await requirePermission(ctx, 'posts:read', 'Post');
      const limit = clampLimit(args.limit, 50);
      const conds: SQL[] = [];
      if (args.status) conds.push(eq(posts.status, args.status));
      if (args.platform) conds.push(eq(posts.platform, args.platform));

      const items = await ctx.db
        .select()
        .from(posts)
        .where(ctx.tenant.whereOrg(posts, conds.length > 0 ? and(...conds) : undefined))
        .orderBy(desc(posts.createdAt))
        .limit(limit);

      return items.map((p) => ({
        id: p.id,
        title: p.title,
        content: p.content,
        platform: p.platform,
        status: p.status,
        socialAccountId: p.socialAccountId,
        scheduledFor: p.scheduledFor ? p.scheduledFor.toISOString() : null,
        publishedAt: p.publishedAt ? p.publishedAt.toISOString() : null,
        tags: p.tags,
        aiGenerated: p.aiGenerated,
        approvalStatus: p.approvalStatus,
        metrics: p.metrics,
        createdAt: p.createdAt.toISOString(),
      }));
    },

    post: async (args: { id: string }) => {
      await requirePermission(ctx, 'posts:read', 'Post');
      const p = await requireTenantResource(ctx, posts, args.id, 'Post');
      return {
        id: p.id,
        title: p.title,
        content: p.content,
        platform: p.platform,
        status: p.status,
        socialAccountId: p.socialAccountId,
        scheduledFor: p.scheduledFor ? p.scheduledFor.toISOString() : null,
        publishedAt: p.publishedAt ? p.publishedAt.toISOString() : null,
        tags: p.tags,
        aiGenerated: p.aiGenerated,
        approvalStatus: p.approvalStatus,
        metrics: p.metrics,
        createdAt: p.createdAt.toISOString(),
      };
    },

    socialAccounts: async (args: { limit?: number }) => {
      await requirePermission(ctx, 'accounts:read', 'SocialAccount');
      const limit = clampLimit(args.limit, 50);
      const rows = await ctx.db
        .select()
        .from(socialAccounts)
        .where(ctx.tenant.whereOrg(socialAccounts))
        .orderBy(desc(socialAccounts.createdAt))
        .limit(limit);
      return rows.map((a) => ({
        id: a.id,
        platform: a.platform,
        handle: a.handle,
        displayName: a.displayName,
        status: a.status,
        followerCount: a.followerCount,
        oauthScopes: a.oauthScopes,
        tokenExpiresAt: a.tokenExpiresAt.toISOString(),
      }));
    },

    analyticsSummary: async (args: { days?: number; platform?: SocialPlatform }) => {
      await requirePermission(ctx, 'analytics:read', 'AnalyticsSnapshot');
      const days = Math.min(90, Math.max(1, args.days ?? 30));
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const extra = args.platform
        ? and(gte(analyticsSnapshots.date, since), eq(analyticsSnapshots.platform, args.platform))
        : gte(analyticsSnapshots.date, since);

      const snaps = await ctx.db
        .select()
        .from(analyticsSnapshots)
        .where(ctx.tenant.whereOrg(analyticsSnapshots, extra));

      let impressions = 0,
        reach = 0,
        likes = 0,
        comments = 0,
        shares = 0,
        clicks = 0;
      for (const s of snaps) {
        impressions += s.impressions;
        reach += s.reach;
        likes += s.likes;
        comments += s.comments;
        shares += s.shares;
        clicks += s.clicks;
      }
      const eng = likes + comments + shares;
      return {
        rangeDays: days,
        impressions,
        reach,
        likes,
        comments,
        shares,
        clicks,
        engagementRate: impressions > 0 ? Number(((eng / impressions) * 100).toFixed(2)) : 0,
      };
    },

    apiKeys: async (args: { limit?: number }) => {
      await requirePermission(ctx, 'api_keys:read', 'ApiKey');
      const limit = clampLimit(args.limit, 50);
      const rows = await ctx.db
        .select()
        .from(apiKeys)
        .where(ctx.tenant.whereOrg(apiKeys))
        .orderBy(desc(apiKeys.createdAt))
        .limit(limit);
      return rows.map((k) => ({
        id: k.id,
        name: k.name,
        prefix: k.prefix,
        lastFour: k.lastFour,
        keyType: k.keyType,
        scopes: k.scopes,
        status: k.status,
        expiresAt: k.expiresAt.toISOString(),
      }));
    },

    auditLogs: async (args: { limit?: number }) => {
      await requirePermission(ctx, 'security:read', 'AuditLog');
      const limit = clampLimit(args.limit, 50);
      const rows = await ctx.db
        .select()
        .from(auditLogs)
        .where(ctx.tenant.whereOrg(auditLogs))
        .orderBy(desc(auditLogs.sequence))
        .limit(limit);
      return rows.map((l) => ({
        id: l.id,
        sequence: l.sequence,
        actorEmail: l.actorEmail,
        action: l.action,
        resourceType: l.resourceType,
        outcome: l.outcome,
        severity: l.severity,
        createdAt: l.createdAt.toISOString(),
      }));
    },

    aiApprovals: async (args: { limit?: number }) => {
      await requirePermission(ctx, 'ai:read', 'AiApprovalRequest');
      const limit = clampLimit(args.limit, 50);
      const rows = await ctx.db
        .select()
        .from(aiApprovalRequests)
        .where(ctx.tenant.whereOrg(aiApprovalRequests))
        .orderBy(desc(aiApprovalRequests.createdAt))
        .limit(limit);
      return rows.map((r) => ({
        id: r.id,
        toolName: r.toolName,
        requestedByEmail: r.requestedByEmail,
        status: r.status,
        rationale: r.rationale,
        createdAt: r.createdAt.toISOString(),
      }));
    },

    createPost: async (args: { input: unknown }) => {
      await requirePermission(ctx, 'posts:write', 'Post');
      const validated = createPostSchema.parse(args.input);
      if (validated.status === 'PUBLISHED') {
        await requirePermission(ctx, 'posts:publish', 'Post');
      }
      const account = await requireTenantResource(
        ctx,
        socialAccounts,
        validated.socialAccountId,
        'SocialAccount'
      );

      const [post] = await ctx.db
        .insert(posts)
        .values({
          organizationId: ctx.organizationId,
          socialAccountId: account.id,
          platform: validated.platform,
          title: validated.title,
          content: validated.content,
          status: validated.status,
          scheduledFor: validated.scheduledFor ? new Date(validated.scheduledFor) : null,
          publishedAt: validated.status === 'PUBLISHED' ? new Date() : null,
          tags: validated.tags,
          createdBy: ctx.userId,
          updatedBy: ctx.userId,
          aiGenerated: false,
          approvalStatus: 'NOT_REQUIRED',
        })
        .returning();

      await recordAuditLog({
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        actorType: ctx.actorType,
        action: 'graphql.post.created',
        resourceType: 'Post',
        resourceId: post.id,
        outcome: 'SUCCESS',
        severity: 'INFO',
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      });

      return {
        id: post.id,
        title: post.title,
        content: post.content,
        platform: post.platform,
        status: post.status,
        socialAccountId: post.socialAccountId,
        scheduledFor: post.scheduledFor ? post.scheduledFor.toISOString() : null,
        publishedAt: post.publishedAt ? post.publishedAt.toISOString() : null,
        tags: post.tags,
        aiGenerated: post.aiGenerated,
        approvalStatus: post.approvalStatus,
        metrics: post.metrics,
        createdAt: post.createdAt.toISOString(),
      };
    },

    deletePost: async (args: { id: string }) => {
      await requirePermission(ctx, 'posts:delete', 'Post');
      const post = await requireTenantResource(ctx, posts, args.id, 'Post');
      await ctx.db.delete(posts).where(ctx.tenant.whereIdInOrg(posts, post.id)!);
      await recordAuditLog({
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        actorType: ctx.actorType,
        action: 'graphql.post.deleted',
        resourceType: 'Post',
        resourceId: post.id,
        outcome: 'SUCCESS',
        severity: 'INFO',
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      });
      return true;
    },
  };
}

export const graphqlRouter = Router();

graphqlRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { rateLimitPolicy: 'graphql' });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);

    const payload = req.body as
      | { query?: unknown; variables?: Record<string, unknown>; operationName?: string }
      | unknown[];

    if (Array.isArray(payload)) {
      throw new ValidationError('Batched GraphQL operations are disabled for security');
    }

    if (!payload || typeof payload.query !== 'string' || !payload.query.trim()) {
      throw new ValidationError('GraphQL query string is required');
    }
    if (payload.query.length > 16_000) {
      throw new ValidationError('GraphQL query exceeds maximum character limit (16KB)');
    }

    let document;
    try {
      document = parse(payload.query, { maxTokens: 500 });
    } catch (parseErr) {
      res.status(400).json({
        errors: [
          {
            message: parseErr instanceof Error ? parseErr.message : 'GraphQL syntax error',
            extensions: { code: 'GRAPHQL_PARSE_FAILED' },
          },
        ],
      });
      return;
    }

    const limits = getGraphQLLimits();
    const validationErrors = validate(schema, document, [
      ...specifiedRules,
      ...createSecurityValidationRules(limits),
    ]);

    if (validationErrors.length > 0) {
      const abuseCodes = new Set([
        'GRAPHQL_DEPTH_LIMIT_EXCEEDED',
        'GRAPHQL_COMPLEXITY_LIMIT_EXCEEDED',
        'GRAPHQL_ALIAS_LIMIT_EXCEEDED',
        'GRAPHQL_INTROSPECTION_DISABLED',
      ]);
      if (validationErrors.some((e) => abuseCodes.has(String(e.extensions?.code || '')))) {
        await recordSecurityEvent({
          organizationId: ctx.organizationId,
          type: 'GRAPHQL_ABUSE_BLOCKED',
          severity: 'MEDIUM',
          actorId: ctx.userId,
          actorEmail: ctx.userEmail,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
          summary: validationErrors.map((e) => e.message).join('; '),
          details: { codes: validationErrors.map((e) => e.extensions?.code) },
        });
      }

      res.status(400).json({
        errors: validationErrors.map((e) => ({
          message: e.message,
          extensions: { code: e.extensions?.code || 'GRAPHQL_VALIDATION_FAILED' },
        })),
      });
      return;
    }

    const result = await execute({
      schema,
      document,
      rootValue: createResolvers(ctx),
      contextValue: ctx,
      variableValues: payload.variables,
      operationName: payload.operationName,
    });

    const sanitizedErrors = result.errors?.map((e) => {
      const orig = e.originalError as
        | { code?: string; statusCode?: number; message?: string }
        | undefined;
      if (orig && typeof orig.statusCode === 'number') {
        return {
          message: orig.message || e.message,
          extensions: { code: orig.code || 'APP_ERROR', statusCode: orig.statusCode },
        };
      }
      return {
        message: e.extensions?.code ? e.message : 'GraphQL execution error',
        extensions: {
          code: e.extensions?.code || 'INTERNAL_SERVER_ERROR',
          requestId: ctx.requestId,
        },
      };
    });

    res.json({
      data: result.data ?? null,
      ...(sanitizedErrors && sanitizedErrors.length > 0 ? { errors: sanitizedErrors } : {}),
    });
  })
);
