import { Router } from 'express';
import { createApiKeySchema, createOAuthClientSchema } from '@socialguard/shared';
import {
  generateApiKey,
  generateSecureToken,
  sha256Hex,
  ValidationError,
} from '@socialguard/security';
import {
  apiKeys,
  desc,
  eq,
  inArray,
  oauthClients,
  organizations,
  recordAuditLog,
  users,
} from '@socialguard/db';
import {
  authenticateRequest,
  requirePermission,
  requireTenantResource,
} from '../lib/context';
import { asyncHandler, parseValidatedBody, setRateLimitHeaders } from '../lib/http';

export const apiKeysRouter = Router();

apiKeysRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { requireCsrf: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'api_keys:read', 'ApiKey');

    const keys = await ctx.db
      .select()
      .from(apiKeys)
      .where(ctx.tenant.whereOrg(apiKeys))
      .orderBy(desc(apiKeys.createdAt));

    const creatorIds = Array.from(new Set(keys.map((k) => k.createdBy)));
    const userRows =
      creatorIds.length > 0
        ? await ctx.db
            .select({ id: users.id, name: users.name })
            .from(users)
            .where(inArray(users.id, creatorIds))
        : [];
    const userMap = new Map(userRows.map((u) => [u.id, u.name]));

    res.json({
      apiKeys: keys.map((k) => ({
        id: k.id,
        name: k.name,
        prefix: k.prefix,
        lastFour: k.lastFour,
        keyType: k.keyType,
        scopes: k.scopes,
        status: k.status === 'ACTIVE' && k.expiresAt <= new Date() ? 'EXPIRED' : k.status,
        usageCount: k.usageCount,
        lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : null,
        lastUsedIp: k.lastUsedIp,
        createdByName: userMap.get(k.createdBy) ?? 'Unknown',
        expiresAt: k.expiresAt.toISOString(),
        createdAt: k.createdAt.toISOString(),
      })),
    });
  })
);

apiKeysRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req);
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'api_keys:write', 'ApiKey');

    const body = await parseValidatedBody(req, createApiKeySchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const [org] = await ctx.db
      .select({ securitySettings: organizations.securitySettings })
      .from(organizations)
      .where(eq(organizations.id, ctx.organizationId))
      .limit(1);

    const maxDays = org?.securitySettings.maxApiKeyLifetimeDays ?? 365;
    if (body.expiresInDays > maxDays) {
      throw new ValidationError(
        `Organization policy restricts API key lifetime to at most ${maxDays} days`
      );
    }

    const generated = generateApiKey(body.keyType);
    const expiresAt = new Date(Date.now() + body.expiresInDays * 24 * 60 * 60 * 1000);

    const [key] = await ctx.db
      .insert(apiKeys)
      .values({
        organizationId: ctx.organizationId,
        name: body.name,
        prefix: generated.prefix,
        lastFour: generated.lastFour,
        keyHash: generated.hash,
        keyType: body.keyType,
        scopes: body.scopes,
        createdBy: ctx.userId,
        status: 'ACTIVE',
        expiresAt,
      })
      .returning();

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'api_key.created',
      resourceType: 'ApiKey',
      resourceId: key.id,
      outcome: 'SUCCESS',
      severity: 'MEDIUM',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: {
        name: key.name,
        keyType: key.keyType,
        prefix: key.prefix,
        scopes: key.scopes,
        expiresAt: key.expiresAt.toISOString(),
      },
    });

    res.status(201).json({
      apiKey: {
        id: key.id,
        name: key.name,
        prefix: key.prefix,
        lastFour: key.lastFour,
        keyType: key.keyType,
        scopes: key.scopes,
        status: key.status,
        expiresAt: key.expiresAt.toISOString(),
        createdAt: key.createdAt.toISOString(),
      },
      plaintextKey: generated.plaintext,
    });
  })
);

apiKeysRouter.post(
  '/:id/rotate',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req);
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'api_keys:write', 'ApiKey');

    const oldKey = await requireTenantResource(ctx, apiKeys, req.params.id, 'ApiKey');

    await ctx.db
      .update(apiKeys)
      .set({ status: 'REVOKED', revokedAt: new Date(), revokedBy: ctx.userId, updatedAt: new Date() })
      .where(ctx.tenant.whereIdInOrg(apiKeys, oldKey.id)!);

    const generated = generateApiKey(oldKey.keyType);
    const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);

    const [nextKey] = await ctx.db
      .insert(apiKeys)
      .values({
        organizationId: ctx.organizationId,
        name: oldKey.name,
        prefix: generated.prefix,
        lastFour: generated.lastFour,
        keyHash: generated.hash,
        keyType: oldKey.keyType,
        scopes: oldKey.scopes,
        createdBy: ctx.userId,
        status: 'ACTIVE',
        expiresAt,
      })
      .returning();

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'api_key.rotated',
      resourceType: 'ApiKey',
      resourceId: nextKey.id,
      outcome: 'SUCCESS',
      severity: 'MEDIUM',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { revokedKeyId: oldKey.id, name: nextKey.name },
    });

    res.status(201).json({
      apiKey: {
        id: nextKey.id,
        name: nextKey.name,
        prefix: nextKey.prefix,
        lastFour: nextKey.lastFour,
        keyType: nextKey.keyType,
        scopes: nextKey.scopes,
        status: nextKey.status,
        expiresAt: nextKey.expiresAt.toISOString(),
        createdAt: nextKey.createdAt.toISOString(),
      },
      plaintextKey: generated.plaintext,
    });
  })
);

apiKeysRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req);
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'api_keys:revoke', 'ApiKey');

    const key = await requireTenantResource(ctx, apiKeys, req.params.id, 'ApiKey');

    await ctx.db
      .update(apiKeys)
      .set({ status: 'REVOKED', revokedAt: new Date(), revokedBy: ctx.userId, updatedAt: new Date() })
      .where(ctx.tenant.whereIdInOrg(apiKeys, key.id)!);

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'api_key.revoked',
      resourceType: 'ApiKey',
      resourceId: key.id,
      outcome: 'SUCCESS',
      severity: 'MEDIUM',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { name: key.name, prefix: key.prefix, lastFour: key.lastFour },
    });

    res.json({ revoked: true });
  })
);

export const oauthClientsRouter = Router();

oauthClientsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { requireCsrf: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'oauth:read', 'OAuthClient');

    const clients = await ctx.db
      .select()
      .from(oauthClients)
      .where(ctx.tenant.whereOrg(oauthClients))
      .orderBy(desc(oauthClients.createdAt));

    res.json({
      clients: clients.map((c) => ({
        id: c.id,
        name: c.name,
        clientId: c.clientId,
        redirectUris: c.redirectUris,
        allowedScopes: c.allowedScopes,
        status: c.status,
        createdAt: c.createdAt.toISOString(),
      })),
    });
  })
);

oauthClientsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req);
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'oauth:write', 'OAuthClient');

    const body = await parseValidatedBody(req, createOAuthClientSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const clientId = `sg_client_${generateSecureToken(12)}`;
    const clientSecret = `sg_secret_${generateSecureToken(28)}`;

    const [client] = await ctx.db
      .insert(oauthClients)
      .values({
        organizationId: ctx.organizationId,
        name: body.name,
        clientId,
        clientSecretHash: sha256Hex(clientSecret),
        redirectUris: body.redirectUris,
        allowedScopes: body.allowedScopes,
        createdBy: ctx.userId,
        status: 'ACTIVE',
      })
      .returning();

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'oauth_client.created',
      resourceType: 'OAuthClient',
      resourceId: client.id,
      outcome: 'SUCCESS',
      severity: 'MEDIUM',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { name: client.name, clientId, allowedScopes: client.allowedScopes },
    });

    res.status(201).json({
      client: {
        id: client.id,
        name: client.name,
        clientId: client.clientId,
        redirectUris: client.redirectUris,
        allowedScopes: client.allowedScopes,
        status: client.status,
        createdAt: client.createdAt.toISOString(),
      },
      clientSecret,
    });
  })
);

oauthClientsRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req);
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'oauth:write', 'OAuthClient');

    const client = await requireTenantResource(ctx, oauthClients, req.params.id, 'OAuthClient');
    await ctx.db
      .update(oauthClients)
      .set({ status: 'REVOKED', updatedAt: new Date() })
      .where(ctx.tenant.whereIdInOrg(oauthClients, client.id)!);

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'oauth_client.revoked',
      resourceType: 'OAuthClient',
      resourceId: client.id,
      outcome: 'SUCCESS',
      severity: 'MEDIUM',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { clientId: client.clientId, name: client.name },
    });

    res.json({ revoked: true });
  })
);
