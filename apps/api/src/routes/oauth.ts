import { Router } from 'express';
import { z } from 'zod';
import {
  OAUTH_SCOPES,
  oauthAuthorizeSchema,
  oauthTokenSchema,
  type OAuthScope,
} from '@socialguard/shared';
import {
  AuthenticationError,
  AuthorizationError,
  buildRateLimitHeaders,
  checkRateLimit,
  generateSecureToken,
  RateLimitError,
  sha256Hex,
  signOAuthJwt,
  timingSafeEqualStr,
  ValidationError,
  verifyPkceS256,
} from '@socialguard/security';
import {
  and,
  connectToDatabase,
  eq,
  isNull,
  oauthAuthorizationCodes,
  oauthClients,
  oauthRefreshTokens,
  organizationMemberships,
  recordAuditLog,
  recordSecurityEvent,
  users,
} from '@socialguard/db';
import { authenticateRequest } from '../lib/context';
import {
  asyncHandler,
  getClientIp,
  getUserAgent,
  parseValidatedBody,
  setRateLimitHeaders,
} from '../lib/http';

const revokeSchema = z.object({ token: z.string().min(16).max(512) }).strict();

export const wellKnownRouter = Router();
wellKnownRouter.get('/openid-configuration', (_req, res) => {
  const issuer = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  res.json({
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/api/oauth/token`,
    revocation_endpoint: `${issuer}/api/oauth/revoke`,
    userinfo_endpoint: `${issuer}/api/auth/me`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['HS256'],
    scopes_supported: [...OAUTH_SCOPES],
    token_endpoint_auth_methods_supported: ['client_secret_post', 'none'],
    code_challenge_methods_supported: ['S256'],
  });
});

export const oauthRouter = Router();

oauthRouter.post(
  '/authorize',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { allowApiKey: false, allowOAuth: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);

    const body = await parseValidatedBody(req, oauthAuthorizeSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const [client] = await ctx.db
      .select()
      .from(oauthClients)
      .where(
        and(
          eq(oauthClients.clientId, body.client_id),
          eq(oauthClients.organizationId, ctx.organizationId),
          eq(oauthClients.status, 'ACTIVE')
        )
      )
      .limit(1);

    if (!client) {
      throw new AuthorizationError('Unknown or unauthorized OAuth client for this organization');
    }

    if (!client.redirectUris.includes(body.redirect_uri)) {
      throw new ValidationError('Redirect URI is not registered for this OAuth client');
    }

    const requestedScopes = body.scope.split(/\s+/).filter(Boolean);
    const allowedSet = new Set<string>(client.allowedScopes);
    const unauthorized = requestedScopes.filter((s) => !allowedSet.has(s));
    if (requestedScopes.length === 0 || unauthorized.length > 0) {
      throw new AuthorizationError(
        `Requested scope(s) not allowed for client: ${unauthorized.join(', ')}`,
        'INVALID_SCOPE'
      );
    }

    const rawCode = generateSecureToken(32);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await ctx.db.insert(oauthAuthorizationCodes).values({
      codeHash: sha256Hex(rawCode),
      clientId: client.clientId,
      userId: ctx.userId,
      organizationId: ctx.organizationId,
      redirectUri: body.redirect_uri,
      scopes: requestedScopes as OAuthScope[],
      codeChallenge: body.code_challenge,
      codeChallengeMethod: 'S256',
      nonce: body.nonce ?? null,
      expiresAt,
    });

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: 'USER',
      action: 'oauth.authorize.granted',
      resourceType: 'OAuthClient',
      resourceId: client.clientId,
      outcome: 'SUCCESS',
      severity: 'INFO',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { scopes: requestedScopes, redirectUri: body.redirect_uri },
    });

    const redirectUrl = new URL(body.redirect_uri);
    redirectUrl.searchParams.set('code', rawCode);
    redirectUrl.searchParams.set('state', body.state);

    res.json({
      code: rawCode,
      state: body.state,
      redirectUrl: redirectUrl.toString(),
      expiresIn: 300,
    });
  })
);

oauthRouter.post(
  '/token',
  asyncHandler(async (req, res) => {
    const db = await connectToDatabase();
    const ipAddress = getClientIp(req);
    const userAgent = getUserAgent(req);

    const rl = checkRateLimit(`oauth-token:${ipAddress}`, 'auth');
    setRateLimitHeaders(res, buildRateLimitHeaders(rl));
    if (!rl.allowed) throw new RateLimitError(rl.retryAfterSeconds);

    const body = await parseValidatedBody(req, oauthTokenSchema);
    const [client] = await db
      .select()
      .from(oauthClients)
      .where(and(eq(oauthClients.clientId, body.client_id), eq(oauthClients.status, 'ACTIVE')))
      .limit(1);

    if (!client) {
      throw new AuthenticationError('Invalid OAuth client', 'INVALID_CLIENT');
    }

    if (body.client_secret) {
      if (!timingSafeEqualStr(sha256Hex(body.client_secret), client.clientSecretHash)) {
        throw new AuthenticationError('Invalid client credentials', 'INVALID_CLIENT_SECRET');
      }
    }

    const issuer = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

    if (body.grant_type === 'authorization_code') {
      if (!body.code || !body.code_verifier || !body.redirect_uri) {
        throw new ValidationError('code, code_verifier, and redirect_uri are required');
      }

      const [authCode] = await db
        .select()
        .from(oauthAuthorizationCodes)
        .where(eq(oauthAuthorizationCodes.codeHash, sha256Hex(body.code)))
        .limit(1);

      if (!authCode || authCode.clientId !== client.clientId) {
        throw new AuthenticationError('Invalid authorization code', 'INVALID_GRANT');
      }

      if (authCode.usedAt) {
        await db
          .update(oauthRefreshTokens)
          .set({ revokedAt: new Date() })
          .where(
            and(
              eq(oauthRefreshTokens.clientId, client.clientId),
              eq(oauthRefreshTokens.userId, authCode.userId),
              isNull(oauthRefreshTokens.revokedAt)
            )
          );
        await recordSecurityEvent({
          organizationId: authCode.organizationId,
          type: 'OAUTH_REPLAY_DETECTED',
          severity: 'CRITICAL',
          actorId: authCode.userId,
          ipAddress,
          userAgent,
          summary: `Detected replay of used OAuth authorization code for client ${client.clientId}`,
          details: { clientId: client.clientId },
        });
        throw new AuthenticationError(
          'Authorization code already used; associated sessions revoked',
          'CODE_REPLAY_DETECTED'
        );
      }

      if (authCode.expiresAt <= new Date()) {
        throw new AuthenticationError('Authorization code expired', 'CODE_EXPIRED');
      }
      if (authCode.redirectUri !== body.redirect_uri) {
        throw new AuthenticationError('Redirect URI mismatch', 'REDIRECT_URI_MISMATCH');
      }
      if (!verifyPkceS256(body.code_verifier, authCode.codeChallenge)) {
        throw new AuthenticationError('Invalid PKCE code_verifier', 'PKCE_MISMATCH');
      }

      await db
        .update(oauthAuthorizationCodes)
        .set({ usedAt: new Date() })
        .where(eq(oauthAuthorizationCodes.id, authCode.id));

      const [[user], [membership]] = await Promise.all([
        db.select().from(users).where(eq(users.id, authCode.userId)).limit(1),
        db
          .select()
          .from(organizationMemberships)
          .where(
            and(
              eq(organizationMemberships.organizationId, authCode.organizationId),
              eq(organizationMemberships.userId, authCode.userId)
            )
          )
          .limit(1),
      ]);

      if (!user || !membership) {
        throw new AuthenticationError('Subject no longer active in organization');
      }

      const scopeStr = authCode.scopes.join(' ');
      const accessToken = signOAuthJwt(
        {
          iss: issuer,
          sub: user.id,
          aud: client.clientId,
          org_id: authCode.organizationId,
          role: membership.role,
          scope: scopeStr,
          email: user.email,
          name: user.name,
          token_type: 'access_token',
        },
        3600
      );

      const idToken = authCode.scopes.includes('openid')
        ? signOAuthJwt(
            {
              iss: issuer,
              sub: user.id,
              aud: client.clientId,
              org_id: authCode.organizationId,
              role: membership.role,
              scope: scopeStr,
              email: user.email,
              name: user.name,
              nonce: authCode.nonce ?? undefined,
              token_type: 'id_token',
            },
            3600
          )
        : undefined;

      const rawRefresh = generateSecureToken(32);
      await db.insert(oauthRefreshTokens).values({
        tokenHash: sha256Hex(rawRefresh),
        clientId: client.clientId,
        userId: user.id,
        organizationId: authCode.organizationId,
        scopes: authCode.scopes,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      });

      await recordAuditLog({
        organizationId: authCode.organizationId,
        actorId: user.id,
        actorEmail: user.email,
        actorType: 'OAUTH_TOKEN',
        action: 'oauth.token.issued',
        resourceType: 'OAuthClient',
        resourceId: client.clientId,
        outcome: 'SUCCESS',
        severity: 'INFO',
        ipAddress,
        userAgent,
        metadata: { grantType: 'authorization_code', scopes: authCode.scopes },
      });

      res.json({
        token_type: 'Bearer',
        access_token: accessToken,
        expires_in: 3600,
        refresh_token: rawRefresh,
        scope: scopeStr,
        ...(idToken ? { id_token: idToken } : {}),
      });
      return;
    }

    // Refresh Token Grant with Rotation + Reuse Detection
    if (!body.refresh_token) {
      throw new ValidationError('refresh_token is required');
    }

    const oldHash = sha256Hex(body.refresh_token);
    const [existing] = await db
      .select()
      .from(oauthRefreshTokens)
      .where(eq(oauthRefreshTokens.tokenHash, oldHash))
      .limit(1);

    if (!existing || existing.clientId !== client.clientId) {
      throw new AuthenticationError('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
    }

    if (existing.revokedAt) {
      await db
        .update(oauthRefreshTokens)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(oauthRefreshTokens.clientId, client.clientId),
            eq(oauthRefreshTokens.userId, existing.userId),
            isNull(oauthRefreshTokens.revokedAt)
          )
        );
      await recordSecurityEvent({
        organizationId: existing.organizationId,
        type: 'OAUTH_REPLAY_DETECTED',
        severity: 'CRITICAL',
        actorId: existing.userId,
        ipAddress,
        userAgent,
        summary: 'Refresh token reuse detected; revoked token family',
        details: { clientId: client.clientId },
      });
      throw new AuthenticationError('Refresh token reuse detected', 'TOKEN_REUSE_DETECTED');
    }

    if (existing.expiresAt <= new Date()) {
      throw new AuthenticationError('Refresh token expired', 'REFRESH_TOKEN_EXPIRED');
    }

    const [[user], [membership]] = await Promise.all([
      db.select().from(users).where(eq(users.id, existing.userId)).limit(1),
      db
        .select()
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.organizationId, existing.organizationId),
            eq(organizationMemberships.userId, existing.userId)
          )
        )
        .limit(1),
    ]);

    if (!user || !membership) {
      throw new AuthenticationError('Subject no longer active in organization');
    }

    const nextRawRefresh = generateSecureToken(32);
    const nextHash = sha256Hex(nextRawRefresh);

    await db
      .update(oauthRefreshTokens)
      .set({ revokedAt: new Date(), replacedByHash: nextHash })
      .where(eq(oauthRefreshTokens.id, existing.id));

    await db.insert(oauthRefreshTokens).values({
      tokenHash: nextHash,
      clientId: client.clientId,
      userId: user.id,
      organizationId: existing.organizationId,
      scopes: existing.scopes,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    });

    const scopeStr = existing.scopes.join(' ');
    const accessToken = signOAuthJwt(
      {
        iss: issuer,
        sub: user.id,
        aud: client.clientId,
        org_id: existing.organizationId,
        role: membership.role,
        scope: scopeStr,
        email: user.email,
        name: user.name,
        token_type: 'access_token',
      },
      3600
    );

    res.json({
      token_type: 'Bearer',
      access_token: accessToken,
      expires_in: 3600,
      refresh_token: nextRawRefresh,
      scope: scopeStr,
    });
  })
);

oauthRouter.post(
  '/revoke',
  asyncHandler(async (req, res) => {
    const db = await connectToDatabase();
    const body = await parseValidatedBody(req, revokeSchema);
    await db
      .update(oauthRefreshTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(oauthRefreshTokens.tokenHash, sha256Hex(body.token)),
          isNull(oauthRefreshTokens.revokedAt)
        )
      );
    res.json({ revoked: true });
  })
);
