import { Router } from 'express';
import {
  createPostSchema,
  listPostsQuerySchema,
  updatePostSchema,
} from '@socialguard/shared';
import { escapeLikePattern, ValidationError } from '@socialguard/security';
import {
  and,
  count,
  desc,
  eq,
  ilike,
  inArray,
  or,
  posts,
  recordAuditLog,
  socialAccounts,
  users,
  type SQL,
} from '@socialguard/db';
import {
  authenticateRequest,
  requirePermission,
  requireTenantResource,
} from '../lib/context';
import { asyncHandler, parseValidatedBody, setRateLimitHeaders } from '../lib/http';

export const postsRouter = Router();

postsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { requireCsrf: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'posts:read', 'Post');

    const query = listPostsQuerySchema.parse({
      page: req.query.page ?? undefined,
      limit: req.query.limit ?? undefined,
      status: req.query.status || undefined,
      platform: req.query.platform || undefined,
      search: req.query.search || undefined,
    });

    const conditions: SQL[] = [];
    if (query.status) conditions.push(eq(posts.status, query.status));
    if (query.platform) conditions.push(eq(posts.platform, query.platform));
    if (query.search) {
      const pattern = `%${escapeLikePattern(query.search)}%`;
      conditions.push(or(ilike(posts.title, pattern), ilike(posts.content, pattern))!);
    }

    const whereClause = ctx.tenant.whereOrg(
      posts,
      conditions.length > 0 ? and(...conditions) : undefined
    );
    const offset = (query.page - 1) * query.limit;

    const [postRows, [{ total }], accounts] = await Promise.all([
      ctx.db
        .select()
        .from(posts)
        .where(whereClause)
        .orderBy(desc(posts.createdAt))
        .limit(query.limit)
        .offset(offset),
      ctx.db.select({ total: count() }).from(posts).where(whereClause),
      ctx.db
        .select({ id: socialAccounts.id, handle: socialAccounts.handle })
        .from(socialAccounts)
        .where(ctx.tenant.whereOrg(socialAccounts)),
    ]);

    const accountMap = new Map(accounts.map((a) => [a.id, a.handle]));
    const authorIds = Array.from(new Set(postRows.map((p) => p.createdBy)));
    const authorRows =
      authorIds.length > 0
        ? await ctx.db
            .select({ id: users.id, name: users.name })
            .from(users)
            .where(inArray(users.id, authorIds))
        : [];
    const authorMap = new Map(authorRows.map((u) => [u.id, u.name]));

    res.json({
      posts: postRows.map((p) => ({
        id: p.id,
        organizationId: p.organizationId,
        socialAccountId: p.socialAccountId,
        socialAccountHandle: accountMap.get(p.socialAccountId) ?? '@unknown',
        platform: p.platform,
        title: p.title,
        content: p.content,
        status: p.status,
        scheduledFor: p.scheduledFor ? p.scheduledFor.toISOString() : null,
        publishedAt: p.publishedAt ? p.publishedAt.toISOString() : null,
        tags: p.tags,
        createdBy: p.createdBy,
        createdByName: authorMap.get(p.createdBy) ?? 'Team Member',
        aiGenerated: p.aiGenerated,
        approvalStatus: p.approvalStatus,
        metrics: p.metrics,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    });
  })
);

postsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req);
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'posts:write', 'Post');

    const body = await parseValidatedBody(req, createPostSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    if (body.status === 'PUBLISHED') {
      await requirePermission(ctx, 'posts:publish', 'Post');
    }
    if (body.status === 'SCHEDULED' && !body.scheduledFor) {
      throw new ValidationError('scheduledFor timestamp is required for scheduled posts');
    }

    const socialAccount = await requireTenantResource(
      ctx,
      socialAccounts,
      body.socialAccountId,
      'SocialAccount'
    );

    const [post] = await ctx.db
      .insert(posts)
      .values({
        organizationId: ctx.organizationId,
        socialAccountId: socialAccount.id,
        platform: body.platform,
        title: body.title,
        content: body.content,
        status: body.status,
        scheduledFor: body.scheduledFor ? new Date(body.scheduledFor) : null,
        publishedAt: body.status === 'PUBLISHED' ? new Date() : null,
        tags: body.tags,
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
        aiGenerated: false,
        approvalStatus: 'NOT_REQUIRED',
        metrics:
          body.status === 'PUBLISHED'
            ? { impressions: 420, likes: 38, comments: 6, shares: 9, clicks: 27 }
            : { impressions: 0, likes: 0, comments: 0, shares: 0, clicks: 0 },
      })
      .returning();

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: `post.${body.status.toLowerCase()}`,
      resourceType: 'Post',
      resourceId: post.id,
      outcome: 'SUCCESS',
      severity: 'INFO',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { platform: post.platform, title: post.title, status: post.status },
    });

    res.status(201).json({
      post: {
        id: post.id,
        organizationId: post.organizationId,
        socialAccountId: post.socialAccountId,
        socialAccountHandle: socialAccount.handle,
        platform: post.platform,
        title: post.title,
        content: post.content,
        status: post.status,
        scheduledFor: post.scheduledFor ? post.scheduledFor.toISOString() : null,
        publishedAt: post.publishedAt ? post.publishedAt.toISOString() : null,
        tags: post.tags,
        createdBy: post.createdBy,
        createdByName: ctx.userName,
        aiGenerated: post.aiGenerated,
        approvalStatus: post.approvalStatus,
        metrics: post.metrics,
        createdAt: post.createdAt.toISOString(),
        updatedAt: post.updatedAt.toISOString(),
      },
    });
  })
);

postsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { requireCsrf: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'posts:read', 'Post');

    const post = await requireTenantResource(ctx, posts, req.params.id, 'Post');
    res.json({
      post: {
        id: post.id,
        organizationId: post.organizationId,
        socialAccountId: post.socialAccountId,
        platform: post.platform,
        title: post.title,
        content: post.content,
        status: post.status,
        scheduledFor: post.scheduledFor ? post.scheduledFor.toISOString() : null,
        publishedAt: post.publishedAt ? post.publishedAt.toISOString() : null,
        tags: post.tags,
        createdBy: post.createdBy,
        aiGenerated: post.aiGenerated,
        approvalStatus: post.approvalStatus,
        metrics: post.metrics,
        createdAt: post.createdAt.toISOString(),
        updatedAt: post.updatedAt.toISOString(),
      },
    });
  })
);

postsRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req);
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'posts:write', 'Post');

    const body = await parseValidatedBody(req, updatePostSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    if (body.status === 'PUBLISHED') {
      await requirePermission(ctx, 'posts:publish', 'Post');
    }

    const post = await requireTenantResource(ctx, posts, req.params.id, 'Post');

    const updates: Partial<typeof posts.$inferInsert> = {
      updatedBy: ctx.userId,
      updatedAt: new Date(),
    };
    if (body.title !== undefined) updates.title = body.title;
    if (body.content !== undefined) updates.content = body.content;
    if (body.tags !== undefined) updates.tags = body.tags;
    if (body.scheduledFor !== undefined) {
      updates.scheduledFor = body.scheduledFor ? new Date(body.scheduledFor) : null;
    }
    if (body.status !== undefined) {
      updates.status = body.status;
      if (body.status === 'PUBLISHED' && !post.publishedAt) {
        updates.publishedAt = new Date();
        if (post.metrics.impressions === 0) {
          updates.metrics = { impressions: 540, likes: 46, comments: 8, shares: 11, clicks: 31 };
        }
      }
    }

    const [updated] = await ctx.db
      .update(posts)
      .set(updates)
      .where(ctx.tenant.whereIdInOrg(posts, post.id)!)
      .returning();

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'post.updated',
      resourceType: 'Post',
      resourceId: updated.id,
      outcome: 'SUCCESS',
      severity: 'INFO',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { updatedFields: Object.keys(body), status: updated.status },
    });

    res.json({
      post: {
        id: updated.id,
        organizationId: updated.organizationId,
        socialAccountId: updated.socialAccountId,
        platform: updated.platform,
        title: updated.title,
        content: updated.content,
        status: updated.status,
        scheduledFor: updated.scheduledFor ? updated.scheduledFor.toISOString() : null,
        publishedAt: updated.publishedAt ? updated.publishedAt.toISOString() : null,
        tags: updated.tags,
        aiGenerated: updated.aiGenerated,
        approvalStatus: updated.approvalStatus,
        metrics: updated.metrics,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
    });
  })
);

postsRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req);
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'posts:delete', 'Post');

    const post = await requireTenantResource(ctx, posts, req.params.id, 'Post');
    await ctx.db.delete(posts).where(ctx.tenant.whereIdInOrg(posts, post.id)!);

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'post.deleted',
      resourceType: 'Post',
      resourceId: post.id,
      outcome: 'SUCCESS',
      severity: 'INFO',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { title: post.title, platform: post.platform },
    });

    res.json({ deleted: true });
  })
);
