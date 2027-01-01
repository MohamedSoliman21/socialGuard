import { Router } from 'express';
import { z } from 'zod';
import {
  changePasswordSchema,
  loginSchema,
  mfaVerifyCodeSchema,
  registerSchema,
} from '@socialguard/shared';
import {
  AuthenticationError,
  buildRateLimitHeaders,
  buildTotpUri,
  checkRateLimit,
  ConflictError,
  createCsrfToken,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateSecureToken,
  generateTotpSecret,
  hashPassword,
  RateLimitError,
  sha256Hex,
  slugify,
  ValidationError,
  verifyPassword,
  verifyPkceS256,
  verifyTotpCode,
} from '@socialguard/security';
import {
  and,
  asc,
  connectToDatabase,
  eq,
  inArray,
  isNull,
  organizationMemberships,
  organizations,
  recordAuditLog,
  recordSecurityEvent,
  sessions,
  users,
} from '@socialguard/db';
import { authenticateRequest } from '../lib/context';
import {
  asyncHandler,
  clearSessionCookies,
  getClientIp,
  getUserAgent,
  parseValidatedBody,
  setRateLimitHeaders,
  setSessionCookies,
} from '../lib/http';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

let dummyHashPromise: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword('DummyConstantTimeCheck!99');
  }
  return dummyHashPromise;
}

const oidcDemoSchema = z
  .object({
    email: z.string().trim().toLowerCase().email(),
    codeVerifier: z.string().min(43).max(128),
    codeChallenge: z.string().min(43).max(128),
    state: z.string().min(8).max(256),
    nonce: z.string().min(8).max(256),
  })
  .strict();

export const authRouter = Router();

authRouter.post(
  '/register',
  asyncHandler(async (req, res) => {
    const db = await connectToDatabase();
    const ipAddress = getClientIp(req);
    const userAgent = getUserAgent(req);

    const rl = checkRateLimit(`register:${ipAddress}`, 'auth');
    setRateLimitHeaders(res, buildRateLimitHeaders(rl));
    if (!rl.allowed) throw new RateLimitError(rl.retryAfterSeconds);

    const body = await parseValidatedBody(req, registerSchema);

    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, body.email))
      .limit(1);
    if (existing) {
      throw new ConflictError('An account with this email already exists', 'EMAIL_IN_USE');
    }

    const passwordHash = await hashPassword(body.password);
    const [user] = await db
      .insert(users)
      .values({
        name: body.name,
        email: body.email,
        passwordHash,
        status: 'ACTIVE',
        lastLoginAt: new Date(),
      })
      .returning();

    const suffix = generateSecureToken(3)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 4);
    const slug = `${slugify(body.organizationName)}-${suffix || 'org'}`;

    const [org] = await db
      .insert(organizations)
      .values({
        name: body.organizationName,
        slug,
        ownerId: user.id,
      })
      .returning();

    await db.insert(organizationMemberships).values({
      organizationId: org.id,
      userId: user.id,
      role: 'OWNER',
      joinedAt: new Date(),
    });

    const rawSessionToken = generateSecureToken(32);
    const csrfToken = createCsrfToken();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await db.insert(sessions).values({
      userId: user.id,
      activeOrganizationId: org.id,
      tokenHash: sha256Hex(rawSessionToken),
      csrfToken,
      authMethod: 'password',
      ipAddress,
      userAgent,
      expiresAt,
      lastActivityAt: new Date(),
    });

    await recordAuditLog({
      organizationId: org.id,
      actorId: user.id,
      actorEmail: user.email,
      actorType: 'USER',
      action: 'auth.register',
      resourceType: 'User',
      resourceId: user.id,
      outcome: 'SUCCESS',
      severity: 'INFO',
      ipAddress,
      userAgent,
      metadata: { organizationName: org.name, organizationSlug: org.slug },
    });

    setSessionCookies(res, rawSessionToken, csrfToken, expiresAt);
    res.status(201).json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        createdAt: user.createdAt.toISOString(),
      },
      organization: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        role: 'OWNER',
      },
      csrfToken,
    });
  })
);

authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const db = await connectToDatabase();
    const ipAddress = getClientIp(req);
    const userAgent = getUserAgent(req);

    const ipRl = checkRateLimit(`login-ip:${ipAddress}`, 'auth');
    setRateLimitHeaders(res, buildRateLimitHeaders(ipRl));
    if (!ipRl.allowed) {
      await recordSecurityEvent({
        organizationId: null,
        type: 'RATE_LIMIT_BREACH',
        severity: 'HIGH',
        ipAddress,
        userAgent,
        summary: 'Login rate limit exceeded from IP address',
        details: { ipAddress },
      });
      throw new RateLimitError(ipRl.retryAfterSeconds);
    }

    const body = await parseValidatedBody(req, loginSchema);

    const [user] = await db.select().from(users).where(eq(users.email, body.email)).limit(1);
    const [firstMembership] = user
      ? await db
          .select()
          .from(organizationMemberships)
          .where(eq(organizationMemberships.userId, user.id))
          .orderBy(asc(organizationMemberships.createdAt))
          .limit(1)
      : [];

    if (!user) {
      await verifyPassword(body.password, await getDummyHash());
      await recordAuditLog({
        organizationId: null,
        actorEmail: body.email,
        actorType: 'USER',
        action: 'auth.login.failed',
        resourceType: 'Session',
        outcome: 'FAILURE',
        severity: 'LOW',
        ipAddress,
        userAgent,
        metadata: { reason: 'invalid_credentials' },
      });
      throw new AuthenticationError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    if (user.status !== 'ACTIVE') {
      throw new AuthenticationError('Account is suspended', 'ACCOUNT_SUSPENDED');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await recordAuditLog({
        organizationId: firstMembership?.organizationId ?? null,
        actorId: user.id,
        actorEmail: user.email,
        actorType: 'USER',
        action: 'auth.login.locked',
        resourceType: 'User',
        resourceId: user.id,
        outcome: 'DENIED',
        severity: 'HIGH',
        ipAddress,
        userAgent,
      });
      throw new AuthenticationError(
        'Account temporarily locked due to repeated failed login attempts. Try again later.',
        'ACCOUNT_LOCKED'
      );
    }

    const valid = await verifyPassword(body.password, user.passwordHash);
    if (!valid) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;

      await db
        .update(users)
        .set({
          failedLoginAttempts: nextAttempts,
          ...(shouldLock ? { lockedUntil: new Date(Date.now() + LOCKOUT_MS) } : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id));

      await recordAuditLog({
        organizationId: firstMembership?.organizationId ?? null,
        actorId: user.id,
        actorEmail: user.email,
        actorType: 'USER',
        action: 'auth.login.failed',
        resourceType: 'Session',
        outcome: 'FAILURE',
        severity: shouldLock ? 'HIGH' : 'MEDIUM',
        ipAddress,
        userAgent,
        metadata: { failedAttempts: nextAttempts, locked: shouldLock },
      });

      if (nextAttempts >= 3) {
        await recordSecurityEvent({
          organizationId: firstMembership?.organizationId ?? null,
          type: shouldLock ? 'ACCOUNT_LOCKOUT' : 'FAILED_LOGIN_BURST',
          severity: shouldLock ? 'CRITICAL' : 'HIGH',
          actorId: user.id,
          actorEmail: user.email,
          ipAddress,
          userAgent,
          summary: shouldLock
            ? `Account ${user.email} locked after ${nextAttempts} failed login attempts`
            : `Detected ${nextAttempts} consecutive failed logins for ${user.email}`,
          details: { failedAttempts: nextAttempts },
        });
      }

      throw new AuthenticationError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    let activeOrgId = firstMembership?.organizationId;
    if (!activeOrgId) {
      const [createdOrg] = await db
        .insert(organizations)
        .values({
          name: `${user.name}'s Workspace`,
          slug: `workspace-${user.id.slice(0, 8)}`,
          ownerId: user.id,
        })
        .returning();
      await db.insert(organizationMemberships).values({
        organizationId: createdOrg.id,
        userId: user.id,
        role: 'OWNER',
      });
      activeOrgId = createdOrg.id;
    }

    await db
      .update(users)
      .set({
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));

    const rawSessionToken = generateSecureToken(32);
    const csrfToken = createCsrfToken();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await db.insert(sessions).values({
      userId: user.id,
      activeOrganizationId: activeOrgId,
      tokenHash: sha256Hex(rawSessionToken),
      csrfToken,
      authMethod: 'password',
      ipAddress,
      userAgent,
      expiresAt,
      lastActivityAt: new Date(),
    });

    await recordAuditLog({
      organizationId: activeOrgId,
      actorId: user.id,
      actorEmail: user.email,
      actorType: 'USER',
      action: 'auth.login.success',
      resourceType: 'Session',
      outcome: 'SUCCESS',
      severity: 'INFO',
      ipAddress,
      userAgent,
      metadata: { authMethod: 'password' },
    });

    setSessionCookies(res, rawSessionToken, csrfToken, expiresAt);
    res.json({
      user: { id: user.id, email: user.email, name: user.name },
      activeOrganizationId: activeOrgId,
      csrfToken,
    });
  })
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    try {
      const ctx = await authenticateRequest(req, { allowApiKey: false, allowOAuth: false });
      setRateLimitHeaders(res, ctx.rateLimitHeaders);
      if (ctx.sessionId) {
        await ctx.db
          .update(sessions)
          .set({ revokedAt: new Date() })
          .where(and(eq(sessions.id, ctx.sessionId), eq(sessions.userId, ctx.userId)));
      }
      await recordAuditLog({
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        actorType: 'USER',
        action: 'auth.logout',
        resourceType: 'Session',
        resourceId: ctx.sessionId ?? null,
        outcome: 'SUCCESS',
        severity: 'INFO',
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      });
      clearSessionCookies(res);
      res.json({ ok: true });
    } catch (err) {
      clearSessionCookies(res);
      throw err;
    }
  })
);

authRouter.get(
  '/me',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { requireCsrf: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);

    const [[user], memberships, sessionRows] = await Promise.all([
      ctx.db.select().from(users).where(eq(users.id, ctx.userId)).limit(1),
      ctx.db
        .select()
        .from(organizationMemberships)
        .where(eq(organizationMemberships.userId, ctx.userId)),
      ctx.sessionId
        ? ctx.db.select().from(sessions).where(eq(sessions.id, ctx.sessionId)).limit(1)
        : Promise.resolve([]),
    ]);

    const orgIds = memberships.map((m) => m.organizationId);
    const orgRows =
      orgIds.length > 0
        ? await ctx.db.select().from(organizations).where(inArray(organizations.id, orgIds))
        : [];
    const orgById = new Map(orgRows.map((o) => [o.id, o]));

    const orgList = memberships
      .map((m) => {
        const org = orgById.get(m.organizationId);
        if (!org) return null;
        return {
          id: org.id,
          name: org.name,
          slug: org.slug,
          role: m.role,
          securitySettings: org.securitySettings,
        };
      })
      .filter((o): o is NonNullable<typeof o> => o !== null);

    const activeOrganization = orgList.find((o) => o.id === ctx.organizationId) ?? orgList[0];

    res.json({
      user: {
        id: ctx.userId,
        email: ctx.userEmail,
        name: ctx.userName,
        createdAt: user?.createdAt.toISOString() ?? new Date().toISOString(),
      },
      activeOrganization,
      organizations: orgList,
      permissions: Array.from(ctx.effectivePermissions),
      authType: ctx.authType,
      csrfToken: sessionRows[0]?.csrfToken ?? '',
    });
  })
);

authRouter.post(
  '/change-password',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { allowApiKey: false, allowOAuth: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);

    const body = await parseValidatedBody(req, changePasswordSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const [user] = await ctx.db.select().from(users).where(eq(users.id, ctx.userId)).limit(1);
    if (!user) throw new AuthenticationError('User not found');

    const valid = await verifyPassword(body.currentPassword, user.passwordHash);
    if (!valid) {
      throw new AuthenticationError('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
    }

    const nextHash = await hashPassword(body.newPassword);
    await ctx.db
      .update(users)
      .set({ passwordHash: nextHash, updatedAt: new Date() })
      .where(eq(users.id, user.id));

    await ctx.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.userId, user.id), isNull(sessions.revokedAt)));

    const rawSessionToken = generateSecureToken(32);
    const csrfToken = createCsrfToken();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await ctx.db.insert(sessions).values({
      userId: user.id,
      activeOrganizationId: ctx.organizationId,
      tokenHash: sha256Hex(rawSessionToken),
      csrfToken,
      authMethod: 'password',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      expiresAt,
      lastActivityAt: new Date(),
    });

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: 'USER',
      action: 'auth.password_changed',
      resourceType: 'User',
      resourceId: ctx.userId,
      outcome: 'SUCCESS',
      severity: 'MEDIUM',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { rotatedSessions: true },
    });

    setSessionCookies(res, rawSessionToken, csrfToken, expiresAt);
    res.json({ ok: true, message: 'Password updated and other sessions revoked', csrfToken });
  })
);

authRouter.post(
  '/oidc',
  asyncHandler(async (req, res) => {
    const db = await connectToDatabase();
    const ipAddress = getClientIp(req);
    const userAgent = getUserAgent(req);

    const rl = checkRateLimit(`oidc:${ipAddress}`, 'auth');
    setRateLimitHeaders(res, buildRateLimitHeaders(rl));
    if (!rl.allowed) throw new RateLimitError(rl.retryAfterSeconds);

    const body = await parseValidatedBody(req, oidcDemoSchema);
    if (!verifyPkceS256(body.codeVerifier, body.codeChallenge)) {
      throw new AuthenticationError('PKCE S256 verification failed', 'PKCE_VERIFICATION_FAILED');
    }

    const [user] = await db
      .select()
      .from(users)
      .where(and(eq(users.email, body.email), eq(users.status, 'ACTIVE')))
      .limit(1);
    if (!user) {
      throw new AuthenticationError(
        'OIDC identity is not provisioned in SocialGuard',
        'OIDC_USER_NOT_FOUND'
      );
    }

    const [membership] = await db
      .select()
      .from(organizationMemberships)
      .where(eq(organizationMemberships.userId, user.id))
      .orderBy(asc(organizationMemberships.createdAt))
      .limit(1);
    if (!membership) {
      throw new AuthenticationError('No organization membership found for OIDC user');
    }

    const rawSessionToken = generateSecureToken(32);
    const csrfToken = createCsrfToken();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await db.insert(sessions).values({
      userId: user.id,
      activeOrganizationId: membership.organizationId,
      tokenHash: sha256Hex(rawSessionToken),
      csrfToken,
      authMethod: 'oidc',
      ipAddress,
      userAgent,
      expiresAt,
      lastActivityAt: new Date(),
    });

    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));

    await recordAuditLog({
      organizationId: membership.organizationId,
      actorId: user.id,
      actorEmail: user.email,
      actorType: 'USER',
      action: 'auth.oidc.login',
      resourceType: 'Session',
      outcome: 'SUCCESS',
      severity: 'INFO',
      ipAddress,
      userAgent,
      metadata: {
        authMethod: 'oidc',
        pkceMethod: 'S256',
        issuer: process.env.OIDC_ISSUER_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
      },
    });

    setSessionCookies(res, rawSessionToken, csrfToken, expiresAt);
    res.json({
      user: { id: user.id, email: user.email, name: user.name },
      activeOrganizationId: membership.organizationId,
      csrfToken,
    });
  })
);

authRouter.get(
  '/mfa/status',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { requireCsrf: false, allowApiKey: false, allowOAuth: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    const [u] = await ctx.db
      .select({ mfaEnabled: users.mfaEnabled, mfaRecoveryHashes: users.mfaRecoveryHashes })
      .from(users)
      .where(eq(users.id, ctx.userId))
      .limit(1);
    res.json({
      mfaEnabled: Boolean(u?.mfaEnabled),
      recoveryCodesRemaining: u?.mfaRecoveryHashes?.length ?? 0,
    });
  })
);

authRouter.post(
  '/mfa/setup',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { allowApiKey: false, allowOAuth: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);

    const secret = generateTotpSecret();
    const otpauthUri = buildTotpUri(secret, ctx.userEmail, 'SocialGuard');

    await ctx.db
      .update(users)
      .set({
        mfaSecretEncrypted: encryptSecret(secret),
        updatedAt: new Date(),
      })
      .where(eq(users.id, ctx.userId));

    res.json({ secret, otpauthUri });
  })
);

authRouter.post(
  '/mfa/enable',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { allowApiKey: false, allowOAuth: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    const body = await parseValidatedBody(req, mfaVerifyCodeSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const [u] = await ctx.db
      .select({ mfaSecretEncrypted: users.mfaSecretEncrypted })
      .from(users)
      .where(eq(users.id, ctx.userId))
      .limit(1);

    if (!u?.mfaSecretEncrypted) {
      throw new ValidationError('Run MFA setup first before verifying a TOTP code');
    }

    const secret = decryptSecret(u.mfaSecretEncrypted);
    if (!verifyTotpCode(secret, body.code)) {
      throw new AuthenticationError('Invalid 6-digit authenticator code', 'INVALID_MFA_CODE');
    }

    const recovery = generateRecoveryCodes(8);
    await ctx.db
      .update(users)
      .set({
        mfaEnabled: true,
        mfaRecoveryHashes: recovery.hashes,
        updatedAt: new Date(),
      })
      .where(eq(users.id, ctx.userId));

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: 'USER',
      action: 'auth.mfa.enabled',
      resourceType: 'User',
      resourceId: ctx.userId,
      outcome: 'SUCCESS',
      severity: 'MEDIUM',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    res.json({ mfaEnabled: true, recoveryCodes: recovery.plaintext });
  })
);

authRouter.post(
  '/mfa/disable',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { allowApiKey: false, allowOAuth: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    const body = await parseValidatedBody(req, mfaVerifyCodeSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const [u] = await ctx.db
      .select({ mfaEnabled: users.mfaEnabled, mfaSecretEncrypted: users.mfaSecretEncrypted })
      .from(users)
      .where(eq(users.id, ctx.userId))
      .limit(1);

    if (!u?.mfaEnabled || !u.mfaSecretEncrypted) {
      res.json({ mfaEnabled: false });
      return;
    }

    const secret = decryptSecret(u.mfaSecretEncrypted);
    if (!verifyTotpCode(secret, body.code)) {
      throw new AuthenticationError('Invalid 6-digit authenticator code', 'INVALID_MFA_CODE');
    }

    await ctx.db
      .update(users)
      .set({
        mfaEnabled: false,
        mfaSecretEncrypted: null,
        mfaRecoveryHashes: [],
        updatedAt: new Date(),
      })
      .where(eq(users.id, ctx.userId));

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: 'USER',
      action: 'auth.mfa.disabled',
      resourceType: 'User',
      resourceId: ctx.userId,
      outcome: 'SUCCESS',
      severity: 'HIGH',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    res.json({ mfaEnabled: false });
  })
);
