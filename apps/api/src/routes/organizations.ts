import { Router } from 'express';
import {
  createOrganizationSchema,
  switchOrganizationSchema,
  updateOrganizationSchema,
} from '@socialguard/shared';
import {
  AuthorizationError,
  generateSecureToken,
  NotFoundError,
  slugify,
} from '@socialguard/security';
import {
  and,
  eq,
  inArray,
  organizationMemberships,
  organizations,
  recordAuditLog,
  recordSecurityEvent,
  sessions,
} from '@socialguard/db';
import { authenticateRequest, requirePermission } from '../lib/context';
import { asyncHandler, parseValidatedBody, setRateLimitHeaders } from '../lib/http';

export const organizationsRouter = Router();

organizationsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { requireCsrf: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);

    const memberships = await ctx.db
      .select()
      .from(organizationMemberships)
      .where(eq(organizationMemberships.userId, ctx.userId));
    const orgIds = memberships.map((m) => m.organizationId);
    const orgRows =
      orgIds.length > 0
        ? await ctx.db.select().from(organizations).where(inArray(organizations.id, orgIds))
        : [];
    const orgMap = new Map(orgRows.map((o) => [o.id, o]));

    const items = memberships
      .map((m) => {
        const org = orgMap.get(m.organizationId);
        if (!org) return null;
        return {
          id: org.id,
          name: org.name,
          slug: org.slug,
          role: m.role,
          securitySettings: org.securitySettings,
          createdAt: org.createdAt.toISOString(),
        };
      })
      .filter(Boolean);

    res.json({ organizations: items });
  })
);

organizationsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { allowApiKey: false, allowOAuth: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);

    const body = await parseValidatedBody(req, createOrganizationSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const suffix = generateSecureToken(3)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 4);
    const slug = `${slugify(body.name)}-${suffix || 'org'}`;

    const [org] = await ctx.db
      .insert(organizations)
      .values({
        name: body.name,
        slug,
        ownerId: ctx.userId,
      })
      .returning();

    await ctx.db.insert(organizationMemberships).values({
      organizationId: org.id,
      userId: ctx.userId,
      role: 'OWNER',
      joinedAt: new Date(),
    });

    if (ctx.sessionId) {
      await ctx.db
        .update(sessions)
        .set({ activeOrganizationId: org.id })
        .where(eq(sessions.id, ctx.sessionId));
    }

    await recordAuditLog({
      organizationId: org.id,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'organization.created',
      resourceType: 'Organization',
      resourceId: org.id,
      outcome: 'SUCCESS',
      severity: 'INFO',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { name: org.name, slug: org.slug },
    });

    res.status(201).json({
      organization: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        role: 'OWNER',
        securitySettings: org.securitySettings,
      },
    });
  })
);

organizationsRouter.patch(
  '/current',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req);
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'org:update', 'Organization');

    const body = await parseValidatedBody(req, updateOrganizationSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const [org] = await ctx.db
      .select()
      .from(organizations)
      .where(eq(organizations.id, ctx.organizationId))
      .limit(1);
    if (!org) throw new NotFoundError('Organization not found');

    const nextSettings = body.securitySettings
      ? { ...org.securitySettings, ...body.securitySettings }
      : org.securitySettings;

    const [updated] = await ctx.db
      .update(organizations)
      .set({
        name: body.name ?? org.name,
        securitySettings: nextSettings,
        updatedAt: new Date(),
      })
      .where(eq(organizations.id, org.id))
      .returning();

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'organization.updated',
      resourceType: 'Organization',
      resourceId: updated.id,
      outcome: 'SUCCESS',
      severity: 'MEDIUM',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { updatedFields: Object.keys(body), securitySettings: body.securitySettings },
    });

    res.json({
      organization: {
        id: updated.id,
        name: updated.name,
        slug: updated.slug,
        role: ctx.role,
        securitySettings: updated.securitySettings,
      },
    });
  })
);

organizationsRouter.delete(
  '/current',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { allowApiKey: false, allowOAuth: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'org:delete', 'Organization');

    const [org] = await ctx.db
      .select()
      .from(organizations)
      .where(eq(organizations.id, ctx.organizationId))
      .limit(1);
    if (!org) throw new NotFoundError('Organization not found');

    // Cascade foreign keys cleanly remove all org-owned rows; audit_logs sets organization_id = NULL
    await ctx.db.delete(organizations).where(eq(organizations.id, org.id));

    const [fallbackMembership] = await ctx.db
      .select()
      .from(organizationMemberships)
      .where(eq(organizationMemberships.userId, ctx.userId))
      .limit(1);

    await recordAuditLog({
      organizationId: null,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'organization.deleted',
      resourceType: 'Organization',
      resourceId: org.id,
      outcome: 'SUCCESS',
      severity: 'HIGH',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { deletedOrgName: org.name },
    });

    res.json({
      deleted: true,
      nextOrganizationId: fallbackMembership?.organizationId ?? null,
    });
  })
);

organizationsRouter.post(
  '/switch',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { allowApiKey: false, allowOAuth: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);

    const body = await parseValidatedBody(req, switchOrganizationSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const [membership] = await ctx.db
      .select()
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.organizationId, body.organizationId),
          eq(organizationMemberships.userId, ctx.userId)
        )
      )
      .limit(1);

    if (!membership) {
      await recordSecurityEvent({
        organizationId: ctx.organizationId,
        type: 'CROSS_TENANT_ACCESS_ATTEMPT',
        severity: 'HIGH',
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        summary: `Attempted to switch active session to unauthorized org ${body.organizationId}`,
        details: { targetOrganizationId: body.organizationId },
      });
      throw new AuthorizationError('You are not a member of the target organization');
    }

    const [org] = await ctx.db
      .select()
      .from(organizations)
      .where(eq(organizations.id, body.organizationId))
      .limit(1);

    if (ctx.sessionId) {
      await ctx.db
        .update(sessions)
        .set({ activeOrganizationId: body.organizationId })
        .where(and(eq(sessions.id, ctx.sessionId), eq(sessions.userId, ctx.userId)));
    }

    await recordAuditLog({
      organizationId: body.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: 'USER',
      action: 'organization.switched',
      resourceType: 'Organization',
      resourceId: body.organizationId,
      outcome: 'SUCCESS',
      severity: 'INFO',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { previousOrganizationId: ctx.organizationId },
    });

    res.json({
      activeOrganization: org
        ? {
            id: org.id,
            name: org.name,
            slug: org.slug,
            role: membership.role,
            securitySettings: org.securitySettings,
          }
        : null,
    });
  })
);
