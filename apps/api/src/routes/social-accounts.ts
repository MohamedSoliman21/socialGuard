import { Router } from 'express';
import { z } from 'zod';
import { connectSocialAccountSchema } from '@socialguard/shared';
import { encryptSecret, generateSecureToken } from '@socialguard/security';
import { desc, recordAuditLog, socialAccounts } from '@socialguard/db';
import {
  authenticateRequest,
  requirePermission,
  requireTenantResource,
} from '../lib/context';
import { asyncHandler, parseValidatedBody, setRateLimitHeaders } from '../lib/http';

const patchAccountSchema = z
  .object({
    status: z.enum(['CONNECTED', 'PAUSED']).optional(),
    refreshToken: z.boolean().optional(),
  })
  .strict();

export const socialAccountsRouter = Router();

socialAccountsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { requireCsrf: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'accounts:read', 'SocialAccount');

    const accounts = await ctx.db
      .select()
      .from(socialAccounts)
      .where(ctx.tenant.whereOrg(socialAccounts))
      .orderBy(desc(socialAccounts.createdAt));

    res.json({
      accounts: accounts.map((a) => ({
        id: a.id,
        organizationId: a.organizationId,
        platform: a.platform,
        handle: a.handle,
        displayName: a.displayName,
        status: a.status,
        followerCount: a.followerCount,
        oauthScopes: a.oauthScopes,
        tokenExpiresAt: a.tokenExpiresAt.toISOString(),
        lastSyncedAt: a.lastSyncedAt.toISOString(),
        createdAt: a.createdAt.toISOString(),
      })),
    });
  })
);

socialAccountsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req);
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'accounts:write', 'SocialAccount');

    const body = await parseValidatedBody(req, connectSocialAccountSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const normalizedHandle = body.handle.startsWith('@') ? body.handle : `@${body.handle}`;
    const encryptedAccessToken = encryptSecret(`sim_${body.platform}_at_${generateSecureToken(24)}`);
    const encryptedRefreshToken = encryptSecret(`sim_${body.platform}_rt_${generateSecureToken(24)}`);
    const tokenExpiresAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);

    const [account] = await ctx.db
      .insert(socialAccounts)
      .values({
        organizationId: ctx.organizationId,
        platform: body.platform,
        handle: normalizedHandle,
        displayName: body.displayName,
        status: 'CONNECTED',
        followerCount: Math.floor(1500 + Math.random() * 25000),
        oauthScopes: body.oauthScopes,
        encryptedAccessToken,
        encryptedRefreshToken,
        tokenExpiresAt,
        lastSyncedAt: new Date(),
        connectedBy: ctx.userId,
      })
      .returning();

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'social_account.connected',
      resourceType: 'SocialAccount',
      resourceId: account.id,
      outcome: 'SUCCESS',
      severity: 'INFO',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: {
        platform: account.platform,
        handle: account.handle,
        scopes: account.oauthScopes,
      },
    });

    res.status(201).json({
      account: {
        id: account.id,
        organizationId: account.organizationId,
        platform: account.platform,
        handle: account.handle,
        displayName: account.displayName,
        status: account.status,
        followerCount: account.followerCount,
        oauthScopes: account.oauthScopes,
        tokenExpiresAt: account.tokenExpiresAt.toISOString(),
        lastSyncedAt: account.lastSyncedAt.toISOString(),
        createdAt: account.createdAt.toISOString(),
      },
    });
  })
);

socialAccountsRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req);
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'accounts:write', 'SocialAccount');

    const { id } = req.params;
    const body = await parseValidatedBody(req, patchAccountSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const account = await requireTenantResource(ctx, socialAccounts, id, 'SocialAccount');

    const updates: Partial<typeof socialAccounts.$inferInsert> = { updatedAt: new Date() };
    if (body.status) updates.status = body.status;
    if (body.refreshToken) {
      updates.encryptedAccessToken = encryptSecret(
        `sim_${account.platform}_at_${generateSecureToken(24)}`
      );
      updates.tokenExpiresAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);
      updates.lastSyncedAt = new Date();
      updates.status = 'CONNECTED';
    }

    const [updated] = await ctx.db
      .update(socialAccounts)
      .set(updates)
      .where(ctx.tenant.whereIdInOrg(socialAccounts, account.id)!)
      .returning();

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: body.refreshToken ? 'social_account.token_refreshed' : 'social_account.updated',
      resourceType: 'SocialAccount',
      resourceId: updated.id,
      outcome: 'SUCCESS',
      severity: 'INFO',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { platform: updated.platform, handle: updated.handle, status: updated.status },
    });

    res.json({
      account: {
        id: updated.id,
        organizationId: updated.organizationId,
        platform: updated.platform,
        handle: updated.handle,
        displayName: updated.displayName,
        status: updated.status,
        followerCount: updated.followerCount,
        oauthScopes: updated.oauthScopes,
        tokenExpiresAt: updated.tokenExpiresAt.toISOString(),
        lastSyncedAt: updated.lastSyncedAt.toISOString(),
        createdAt: updated.createdAt.toISOString(),
      },
    });
  })
);

socialAccountsRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req);
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'accounts:write', 'SocialAccount');

    const { id } = req.params;
    const account = await requireTenantResource(ctx, socialAccounts, id, 'SocialAccount');

    await ctx.db
      .delete(socialAccounts)
      .where(ctx.tenant.whereIdInOrg(socialAccounts, account.id)!);

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'social_account.disconnected',
      resourceType: 'SocialAccount',
      resourceId: account.id,
      outcome: 'SUCCESS',
      severity: 'MEDIUM',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { platform: account.platform, handle: account.handle },
    });

    res.json({ disconnected: true });
  })
);
