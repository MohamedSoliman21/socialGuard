import { Router } from 'express';
import {
  acceptInviteSchema,
  canAssignRole,
  inviteMemberSchema,
  updateMemberRoleSchema,
} from '@socialguard/shared';
import {
  AuthenticationError,
  AuthorizationError,
  buildRateLimitHeaders,
  checkRateLimit,
  ConflictError,
  createCsrfToken,
  generateSecureToken,
  hashPassword,
  NotFoundError,
  RateLimitError,
  sha256Hex,
  ValidationError,
} from '@socialguard/security';
import {
  and,
  asc,
  connectToDatabase,
  count,
  desc,
  eq,
  gt,
  inArray,
  invitations,
  isNull,
  organizationMemberships,
  organizations,
  recordAuditLog,
  recordSecurityEvent,
  sessions,
  users,
} from '@socialguard/db';
import {
  authenticateRequest,
  requirePermission,
  requireTenantResource,
} from '../lib/context';
import {
  asyncHandler,
  getClientIp,
  getUserAgent,
  parseValidatedBody,
  SESSION_COOKIE_NAME,
  setRateLimitHeaders,
  setSessionCookies,
} from '../lib/http';

export const membersRouter = Router();

membersRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { requireCsrf: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'members:read', 'OrganizationMembership');

    const memberships = await ctx.db
      .select()
      .from(organizationMemberships)
      .where(ctx.tenant.whereOrg(organizationMemberships))
      .orderBy(asc(organizationMemberships.createdAt));

    const userIds = memberships.map((m) => m.userId);
    const userRows =
      userIds.length > 0
        ? await ctx.db
            .select({
              id: users.id,
              name: users.name,
              email: users.email,
              status: users.status,
              lastLoginAt: users.lastLoginAt,
            })
            .from(users)
            .where(inArray(users.id, userIds))
        : [];
    const userMap = new Map(userRows.map((u) => [u.id, u]));

    const members = memberships.map((m) => {
      const u = userMap.get(m.userId);
      return {
        id: m.id,
        userId: m.userId,
        name: u?.name ?? 'Unknown User',
        email: u?.email ?? 'unknown',
        role: m.role,
        status: u?.status ?? 'ACTIVE',
        lastLoginAt: u?.lastLoginAt ? u.lastLoginAt.toISOString() : null,
        joinedAt: m.joinedAt.toISOString(),
      };
    });

    const pendingInvites = ctx.effectivePermissions.has('members:invite')
      ? await ctx.db
          .select()
          .from(invitations)
          .where(
            ctx.tenant.whereOrg(
              invitations,
              and(eq(invitations.status, 'PENDING'), gt(invitations.expiresAt, new Date()))
            )
          )
          .orderBy(desc(invitations.createdAt))
      : [];

    res.json({
      members,
      invitations: pendingInvites.map((inv) => ({
        id: inv.id,
        email: inv.email,
        role: inv.role,
        status: inv.status,
        expiresAt: inv.expiresAt.toISOString(),
        createdAt: inv.createdAt.toISOString(),
      })),
    });
  })
);

membersRouter.patch(
  '/:memberId',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req);
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'members:update_role', 'OrganizationMembership');

    const { memberId } = req.params;
    const body = await parseValidatedBody(req, updateMemberRoleSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const target = await requireTenantResource(
      ctx,
      organizationMemberships,
      memberId,
      'OrganizationMembership'
    );

    if (target.userId === ctx.userId && body.role !== ctx.role) {
      throw new AuthorizationError('You cannot modify your own organization role');
    }

    const check = canAssignRole(ctx.role, body.role, target.role);
    if (!check.allowed) {
      await recordSecurityEvent({
        organizationId: ctx.organizationId,
        type: 'PRIVILEGE_ESCALATION_ATTEMPT',
        severity: 'HIGH',
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        summary: `Blocked unauthorized role assignment (${target.role} -> ${body.role}) by ${ctx.role}`,
        details: { targetMemberId: memberId, currentRole: target.role, attemptedRole: body.role },
      });
      throw new AuthorizationError(check.reason || 'Role change denied');
    }

    if (target.role === 'OWNER' && body.role !== 'OWNER') {
      const [{ value: ownerCount }] = await ctx.db
        .select({ value: count() })
        .from(organizationMemberships)
        .where(
          ctx.tenant.whereOrg(
            organizationMemberships,
            eq(organizationMemberships.role, 'OWNER')
          )
        );
      if (ownerCount <= 1) {
        throw new ValidationError('Organization must retain at least one Owner');
      }
    }

    const previousRole = target.role;
    const [updated] = await ctx.db
      .update(organizationMemberships)
      .set({ role: body.role, updatedAt: new Date() })
      .where(ctx.tenant.whereIdInOrg(organizationMemberships, target.id)!)
      .returning();

    const [targetUser] = await ctx.db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, target.userId))
      .limit(1);

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'member.role_updated',
      resourceType: 'OrganizationMembership',
      resourceId: updated.id,
      outcome: 'SUCCESS',
      severity: 'MEDIUM',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: {
        targetEmail: targetUser?.email ?? 'unknown',
        previousRole,
        newRole: body.role,
      },
    });

    res.json({
      member: { id: updated.id, userId: updated.userId, role: updated.role },
    });
  })
);

membersRouter.delete(
  '/:memberId',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req);
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'members:remove', 'OrganizationMembership');

    const { memberId } = req.params;
    const target = await requireTenantResource(
      ctx,
      organizationMemberships,
      memberId,
      'OrganizationMembership'
    );

    if (target.role === 'OWNER' && ctx.role !== 'OWNER') {
      await recordSecurityEvent({
        organizationId: ctx.organizationId,
        type: 'PRIVILEGE_ESCALATION_ATTEMPT',
        severity: 'HIGH',
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        summary: `Non-owner (${ctx.role}) attempted to remove Organization Owner`,
        details: { targetMemberId: memberId },
      });
      throw new AuthorizationError('Only Organization Owners can remove an Owner');
    }

    if (target.role === 'OWNER') {
      const [{ value: ownerCount }] = await ctx.db
        .select({ value: count() })
        .from(organizationMemberships)
        .where(
          ctx.tenant.whereOrg(
            organizationMemberships,
            eq(organizationMemberships.role, 'OWNER')
          )
        );
      if (ownerCount <= 1) {
        throw new ValidationError('Cannot remove the last Organization Owner');
      }
    }

    const [targetUser] = await ctx.db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, target.userId))
      .limit(1);

    await ctx.db
      .delete(organizationMemberships)
      .where(ctx.tenant.whereIdInOrg(organizationMemberships, target.id)!);

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'member.removed',
      resourceType: 'OrganizationMembership',
      resourceId: target.id,
      outcome: 'SUCCESS',
      severity: 'MEDIUM',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { removedEmail: targetUser?.email ?? 'unknown', removedRole: target.role },
    });

    res.json({ removed: true });
  })
);

export const invitationsRouter = Router();

invitationsRouter.get(
  '/accept',
  asyncHandler(async (req, res) => {
    const db = await connectToDatabase();
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    if (!token || token.length < 24) {
      throw new NotFoundError('Invitation not found or expired');
    }

    const [inv] = await db
      .select()
      .from(invitations)
      .where(
        and(
          eq(invitations.tokenHash, sha256Hex(token)),
          eq(invitations.status, 'PENDING'),
          gt(invitations.expiresAt, new Date())
        )
      )
      .limit(1);

    if (!inv) {
      throw new NotFoundError('Invitation not found, already used, or expired');
    }

    const [[org], [existingUser]] = await Promise.all([
      db
        .select({ name: organizations.name })
        .from(organizations)
        .where(eq(organizations.id, inv.organizationId))
        .limit(1),
      db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, inv.email))
        .limit(1),
    ]);

    res.json({
      invitation: {
        email: inv.email,
        role: inv.role,
        organizationName: org?.name ?? 'Organization',
        expiresAt: inv.expiresAt.toISOString(),
        requiresRegistration: !existingUser,
      },
    });
  })
);

invitationsRouter.post(
  '/accept',
  asyncHandler(async (req, res) => {
    const db = await connectToDatabase();
    const ipAddress = getClientIp(req);
    const userAgent = getUserAgent(req);

    const rl = checkRateLimit(`accept-invite:${ipAddress}`, 'auth');
    setRateLimitHeaders(res, buildRateLimitHeaders(rl));
    if (!rl.allowed) throw new RateLimitError(rl.retryAfterSeconds);

    const body = await parseValidatedBody(req, acceptInviteSchema);

    const [inv] = await db
      .select()
      .from(invitations)
      .where(
        and(
          eq(invitations.tokenHash, sha256Hex(body.token)),
          eq(invitations.status, 'PENDING'),
          gt(invitations.expiresAt, new Date())
        )
      )
      .limit(1);

    if (!inv) {
      throw new NotFoundError('Invitation is invalid, revoked, or expired');
    }

    let [user] = await db.select().from(users).where(eq(users.email, inv.email)).limit(1);

    if (user) {
      const rawSession = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      if (!rawSession) {
        throw new AuthenticationError(
          'Please sign in with the invited email address to accept this invitation',
          'LOGIN_REQUIRED_FOR_INVITE'
        );
      }
      const [session] = await db
        .select()
        .from(sessions)
        .where(
          and(
            eq(sessions.tokenHash, sha256Hex(rawSession)),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, new Date())
          )
        )
        .limit(1);
      if (!session || session.userId !== user.id) {
        throw new AuthenticationError(
          'Signed-in user does not match the invited email address',
          'INVITE_EMAIL_MISMATCH'
        );
      }
    } else {
      if (!body.name || !body.password) {
        throw new ValidationError('Name and password are required to create your account');
      }
      const passwordHash = await hashPassword(body.password);
      [user] = await db
        .insert(users)
        .values({
          name: body.name,
          email: inv.email,
          passwordHash,
          status: 'ACTIVE',
          lastLoginAt: new Date(),
        })
        .returning();
    }

    await db
      .insert(organizationMemberships)
      .values({
        organizationId: inv.organizationId,
        userId: user.id,
        role: inv.role,
        invitedBy: inv.invitedBy,
        joinedAt: new Date(),
      })
      .onConflictDoNothing();

    await db
      .update(invitations)
      .set({ status: 'ACCEPTED', acceptedBy: user.id, acceptedAt: new Date(), updatedAt: new Date() })
      .where(eq(invitations.id, inv.id));

    const rawSessionToken = generateSecureToken(32);
    const csrfToken = createCsrfToken();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await db.insert(sessions).values({
      userId: user.id,
      activeOrganizationId: inv.organizationId,
      tokenHash: sha256Hex(rawSessionToken),
      csrfToken,
      authMethod: 'password',
      ipAddress,
      userAgent,
      expiresAt,
      lastActivityAt: new Date(),
    });

    await recordAuditLog({
      organizationId: inv.organizationId,
      actorId: user.id,
      actorEmail: user.email,
      actorType: 'USER',
      action: 'invitation.accepted',
      resourceType: 'Invitation',
      resourceId: inv.id,
      outcome: 'SUCCESS',
      severity: 'INFO',
      ipAddress,
      userAgent,
      metadata: { role: inv.role },
    });

    setSessionCookies(res, rawSessionToken, csrfToken, expiresAt);
    res.json({
      accepted: true,
      organizationId: inv.organizationId,
      role: inv.role,
      csrfToken,
    });
  })
);

invitationsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { rateLimitPolicy: 'invite' });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'members:invite', 'Invitation');

    const body = await parseValidatedBody(req, inviteMemberSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const roleCheck = canAssignRole(ctx.role, body.role);
    if (!roleCheck.allowed) {
      await recordSecurityEvent({
        organizationId: ctx.organizationId,
        type: 'PRIVILEGE_ESCALATION_ATTEMPT',
        severity: 'HIGH',
        actorId: ctx.userId,
        actorEmail: ctx.userEmail,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        summary: `Blocked invitation with elevated role '${body.role}' by '${ctx.role}'`,
        details: { invitedEmail: body.email, attemptedRole: body.role },
      });
      throw new AuthorizationError(roleCheck.reason || 'Cannot invite user with this role');
    }

    const [existingUser] = await ctx.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, body.email))
      .limit(1);

    if (existingUser) {
      const [existingMember] = await ctx.db
        .select({ id: organizationMemberships.id })
        .from(organizationMemberships)
        .where(
          ctx.tenant.whereOrg(
            organizationMemberships,
            eq(organizationMemberships.userId, existingUser.id)
          )
        )
        .limit(1);
      if (existingMember) {
        throw new ConflictError('User is already a member of this organization');
      }
    }

    await ctx.db
      .update(invitations)
      .set({ status: 'REVOKED', updatedAt: new Date() })
      .where(
        ctx.tenant.whereOrg(
          invitations,
          and(eq(invitations.email, body.email), eq(invitations.status, 'PENDING'))
        )
      );

    const rawToken = generateSecureToken(32);
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

    const [invitation] = await ctx.db
      .insert(invitations)
      .values({
        organizationId: ctx.organizationId,
        email: body.email,
        role: body.role,
        tokenHash: sha256Hex(rawToken),
        invitedBy: ctx.userId,
        status: 'PENDING',
        expiresAt,
      })
      .returning();

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'invitation.created',
      resourceType: 'Invitation',
      resourceId: invitation.id,
      outcome: 'SUCCESS',
      severity: 'INFO',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { invitedEmail: body.email, role: body.role },
    });

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
    res.status(201).json({
      invitation: {
        id: invitation.id,
        email: invitation.email,
        role: invitation.role,
        status: invitation.status,
        expiresAt: invitation.expiresAt.toISOString(),
      },
      inviteLink: `${appUrl}/invite/${rawToken}`,
      inviteToken: rawToken,
    });
  })
);

invitationsRouter.delete(
  '/:invitationId',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req);
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'members:invite', 'Invitation');

    const { invitationId } = req.params;
    const inv = await requireTenantResource(ctx, invitations, invitationId, 'Invitation');

    await ctx.db
      .update(invitations)
      .set({ status: 'REVOKED', updatedAt: new Date() })
      .where(ctx.tenant.whereIdInOrg(invitations, inv.id)!);

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'invitation.revoked',
      resourceType: 'Invitation',
      resourceId: inv.id,
      outcome: 'SUCCESS',
      severity: 'INFO',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { invitedEmail: inv.email },
    });

    res.json({ revoked: true });
  })
);
