import { Router } from 'express';
import {
  createSecurityWebhookSchema,
  paginationQuerySchema,
  resolveSecurityEventSchema,
  sanitizeCsvCell,
} from '@socialguard/shared';
import {
  assertSafeWebhookUrl,
  decryptSecret,
  encryptSecret,
  escapeLikePattern,
  generateSecureToken,
  NotFoundError,
  signWebhookPayload,
  ValidationError,
} from '@socialguard/security';
import {
  and,
  apiKeys,
  auditLogs,
  count,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNull,
  isValidUuid,
  mcpToolInvocations,
  or,
  organizationMemberships,
  recordAuditLog,
  recordSecurityEvent,
  securityEvents,
  securityWebhooks,
  sessions,
  users,
  verifyAuditLogChain,
  type SQL,
} from '@socialguard/db';
import {
  authenticateRequest,
  requirePermission,
  requireTenantResource,
} from '../lib/context';
import { asyncHandler, parseValidatedBody, setRateLimitHeaders } from '../lib/http';

export const securityRouter = Router();

securityRouter.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { requireCsrf: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'security:read', 'SecurityCenter');

    const now = new Date();
    const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const last7d = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const [
      authLogs,
      permissionLogs,
      recentAuditLogs,
      eventRows,
      keyRows,
      mcpRows,
      memberships,
      chainStatus,
    ] = await Promise.all([
      ctx.db
        .select()
        .from(auditLogs)
        .where(
          ctx.tenant.whereOrg(
            auditLogs,
            and(ilike(auditLogs.action, 'auth.%'), gte(auditLogs.createdAt, last7d))
          )
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(50),
      ctx.db
        .select()
        .from(auditLogs)
        .where(
          ctx.tenant.whereOrg(
            auditLogs,
            inArray(auditLogs.action, [
              'member.role_updated',
              'member.removed',
              'invitation.created',
              'invitation.accepted',
              'organization.updated',
            ])
          )
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(30),
      ctx.db
        .select()
        .from(auditLogs)
        .where(ctx.tenant.whereOrg(auditLogs))
        .orderBy(desc(auditLogs.sequence))
        .limit(50),
      ctx.db
        .select()
        .from(securityEvents)
        .where(ctx.tenant.whereOrg(securityEvents))
        .orderBy(desc(securityEvents.createdAt))
        .limit(50),
      ctx.db
        .select()
        .from(apiKeys)
        .where(ctx.tenant.whereOrg(apiKeys))
        .orderBy(desc(apiKeys.createdAt)),
      ctx.db
        .select()
        .from(mcpToolInvocations)
        .where(ctx.tenant.whereOrg(mcpToolInvocations))
        .orderBy(desc(mcpToolInvocations.createdAt))
        .limit(40),
      ctx.db
        .select({ userId: organizationMemberships.userId, role: organizationMemberships.role })
        .from(organizationMemberships)
        .where(ctx.tenant.whereOrg(organizationMemberships)),
      verifyAuditLogChain(ctx.organizationId),
    ]);

    const memberUserIds = memberships.map((m) => m.userId);
    const [activeSessions, memberUsers] =
      memberUserIds.length > 0
        ? await Promise.all([
            ctx.db
              .select()
              .from(sessions)
              .where(
                and(
                  inArray(sessions.userId, memberUserIds),
                  eq(sessions.activeOrganizationId, ctx.organizationId),
                  isNull(sessions.revokedAt),
                  gt(sessions.expiresAt, now)
                )
              )
              .orderBy(desc(sessions.lastActivityAt))
              .limit(50),
            ctx.db
              .select({ id: users.id, name: users.name, email: users.email })
              .from(users)
              .where(inArray(users.id, memberUserIds)),
          ])
        : [[], []];

    const userMap = new Map(memberUsers.map((u) => [u.id, u]));
    const roleMap = new Map(memberships.map((m) => [m.userId, m.role]));

    const failedLogins24h = authLogs.filter(
      (l) => l.outcome !== 'SUCCESS' && l.createdAt >= last24h
    ).length;
    const successfulLogins24h = authLogs.filter(
      (l) => l.outcome === 'SUCCESS' && l.createdAt >= last24h
    ).length;
    const openSecurityAlerts = eventRows.filter((e) => e.status === 'OPEN').length;
    const activeApiKeyCount = keyRows.filter(
      (k) => k.status === 'ACTIVE' && k.expiresAt > now
    ).length;
    const totalApiUsage = keyRows.reduce((acc, k) => acc + (k.usageCount || 0), 0);

    const authSeriesMap = new Map<string, { date: string; success: number; failed: number }>();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      authSeriesMap.set(d, { date: d, success: 0, failed: 0 });
    }
    for (const log of authLogs) {
      const d = log.createdAt.toISOString().slice(0, 10);
      const bucket = authSeriesMap.get(d);
      if (bucket) {
        if (log.outcome === 'SUCCESS') bucket.success += 1;
        else bucket.failed += 1;
      }
    }

    res.json({
      summary: {
        successfulLogins24h,
        failedLogins24h,
        openSecurityAlerts,
        activeSessionsCount: activeSessions.length,
        activeApiKeyCount,
        totalApiUsage,
        mcpInvocationsCount: mcpRows.length,
        mcpBlockedCount: mcpRows.filter(
          (m) => m.outcome === 'BLOCKED_INJECTION' || m.outcome === 'DENIED'
        ).length,
        auditChainIntegrity: chainStatus,
      },
      authActivitySeries: Array.from(authSeriesMap.values()),
      authActivity: authLogs.map((l) => ({
        id: l.id,
        actorEmail: l.actorEmail,
        action: l.action,
        outcome: l.outcome,
        severity: l.severity,
        ipAddress: l.ipAddress,
        userAgent: l.userAgent,
        metadata: l.metadata,
        createdAt: l.createdAt.toISOString(),
      })),
      failedLogins: authLogs
        .filter((l) => l.outcome !== 'SUCCESS')
        .map((l) => ({
          id: l.id,
          actorEmail: l.actorEmail,
          action: l.action,
          ipAddress: l.ipAddress,
          userAgent: l.userAgent,
          metadata: l.metadata,
          createdAt: l.createdAt.toISOString(),
        })),
      suspiciousActivity: eventRows.map((e) => ({
        id: e.id,
        type: e.type,
        severity: e.severity,
        status: e.status,
        actorEmail: e.actorEmail,
        ipAddress: e.ipAddress,
        summary: e.summary,
        details: e.details,
        resolutionNote: e.resolutionNote,
        createdAt: e.createdAt.toISOString(),
      })),
      permissionChanges: permissionLogs.map((l) => ({
        id: l.id,
        actorEmail: l.actorEmail,
        action: l.action,
        outcome: l.outcome,
        metadata: l.metadata,
        ipAddress: l.ipAddress,
        createdAt: l.createdAt.toISOString(),
      })),
      activeSessions: activeSessions.map((s) => {
        const u = userMap.get(s.userId);
        return {
          id: s.id,
          userId: s.userId,
          userName: u?.name ?? 'Unknown',
          userEmail: u?.email ?? 'unknown',
          role: roleMap.get(s.userId) ?? 'VIEWER',
          authMethod: s.authMethod,
          ipAddress: s.ipAddress,
          userAgent: s.userAgent,
          isCurrent: s.id === ctx.sessionId,
          lastActivityAt: s.lastActivityAt.toISOString(),
          expiresAt: s.expiresAt.toISOString(),
          createdAt: s.createdAt.toISOString(),
        };
      }),
      apiKeyInventory: keyRows.map((k) => ({
        id: k.id,
        name: k.name,
        prefix: k.prefix,
        lastFour: k.lastFour,
        keyType: k.keyType,
        scopes: k.scopes,
        status: k.status === 'ACTIVE' && k.expiresAt <= now ? 'EXPIRED' : k.status,
        usageCount: k.usageCount,
        lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : null,
        lastUsedIp: k.lastUsedIp,
        expiresAt: k.expiresAt.toISOString(),
      })),
      mcpActivity: mcpRows.map((m) => ({
        id: m.id,
        toolName: m.toolName,
        actorEmail: m.actorEmail,
        outcome: m.outcome,
        requiredScope: m.requiredScope,
        redactionCount: m.redactionCount,
        redactionCategories: m.redactionCategories,
        injectionRiskScore: m.injectionRiskScore,
        durationMs: m.durationMs,
        resultSummary: m.resultSummary,
        createdAt: m.createdAt.toISOString(),
      })),
      auditHistory: recentAuditLogs.map((l) => ({
        id: l.id,
        sequence: l.sequence,
        actorEmail: l.actorEmail,
        actorType: l.actorType,
        action: l.action,
        resourceType: l.resourceType,
        resourceId: l.resourceId,
        outcome: l.outcome,
        severity: l.severity,
        ipAddress: l.ipAddress,
        metadata: l.metadata,
        entryHash: l.entryHash,
        previousHash: l.previousHash,
        createdAt: l.createdAt.toISOString(),
      })),
    });
  })
);

securityRouter.get(
  '/audit-logs',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { requireCsrf: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'security:read', 'AuditLog');

    const { page, limit } = paginationQuerySchema.parse({
      page: req.query.page ?? undefined,
      limit: req.query.limit ?? undefined,
    });
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const outcome = typeof req.query.outcome === 'string' ? req.query.outcome.trim() : '';
    const severity = typeof req.query.severity === 'string' ? req.query.severity.trim() : '';
    const verify = req.query.verify === 'true';
    const format = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : '';

    const conditions: SQL[] = [];
    if (outcome && ['SUCCESS', 'DENIED', 'FAILURE'].includes(outcome)) {
      conditions.push(eq(auditLogs.outcome, outcome as 'SUCCESS' | 'DENIED' | 'FAILURE'));
    }
    if (severity && ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(severity)) {
      conditions.push(
        eq(auditLogs.severity, severity as 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL')
      );
    }
    if (search) {
      const pattern = `%${escapeLikePattern(search)}%`;
      conditions.push(
        or(
          ilike(auditLogs.action, pattern),
          ilike(auditLogs.actorEmail, pattern),
          ilike(auditLogs.resourceType, pattern)
        )!
      );
    }

    const whereClause = ctx.tenant.whereOrg(
      auditLogs,
      conditions.length > 0 ? and(...conditions) : undefined
    );
    const offset = (page - 1) * limit;

    const [logs, [{ total }], integrity] = await Promise.all([
      ctx.db
        .select()
        .from(auditLogs)
        .where(whereClause)
        .orderBy(desc(auditLogs.sequence))
        .limit(limit)
        .offset(offset),
      ctx.db.select({ total: count() }).from(auditLogs).where(whereClause),
      verify ? verifyAuditLogChain(ctx.organizationId) : Promise.resolve(null),
    ]);

    const mappedLogs = logs.map((l) => ({
      id: l.id,
      sequence: l.sequence,
      actorEmail: l.actorEmail,
      actorType: l.actorType,
      action: l.action,
      resourceType: l.resourceType,
      resourceId: l.resourceId,
      outcome: l.outcome,
      severity: l.severity,
      ipAddress: l.ipAddress,
      userAgent: l.userAgent,
      metadata: l.metadata,
      entryHash: l.entryHash,
      previousHash: l.previousHash,
      createdAt: l.createdAt.toISOString(),
    }));

    if (format === 'csv') {
      const header = ['sequence', 'createdAt', 'action', 'actorEmail', 'outcome', 'severity', 'ipAddress', 'entryHash'];
      const csvRows = [
        header.join(','),
        ...mappedLogs.map((row) =>
          [
            row.sequence,
            row.createdAt,
            row.action,
            row.actorEmail,
            row.outcome,
            row.severity,
            row.ipAddress,
            row.entryHash,
          ]
            .map((v) => sanitizeCsvCell(v))
            .join(',')
        ),
      ];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="socialguard-audit-chain.csv"');
      res.send(csvRows.join('\n'));
      return;
    }

    if (format === 'json') {
      const fullIntegrity = integrity ?? (await verifyAuditLogChain(ctx.organizationId));
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="socialguard-audit-chain.json"');
      res.send(
        JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            organizationId: ctx.organizationId,
            integrity: fullIntegrity,
            logs: mappedLogs,
          },
          null,
          2
        )
      );
      return;
    }

    res.json({
      logs: mappedLogs,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      ...(integrity ? { integrity } : {}),
    });
  })
);

securityRouter.get(
  '/webhooks',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { requireCsrf: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'security:read', 'SecurityWebhook');

    const rows = await ctx.db
      .select()
      .from(securityWebhooks)
      .where(ctx.tenant.whereOrg(securityWebhooks))
      .orderBy(desc(securityWebhooks.createdAt));

    res.json({
      webhooks: rows.map((w) => ({
        id: w.id,
        name: w.name,
        url: w.url,
        events: w.events,
        active: w.active,
        lastDeliveredAt: w.lastDeliveredAt ? w.lastDeliveredAt.toISOString() : null,
        lastStatusCode: w.lastStatusCode,
        createdAt: w.createdAt.toISOString(),
      })),
    });
  })
);

securityRouter.post(
  '/webhooks',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { allowApiKey: false, allowOAuth: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'security:manage', 'SecurityWebhook');

    const body = await parseValidatedBody(req, createSecurityWebhookSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    try {
      assertSafeWebhookUrl(body.url);
    } catch (err) {
      throw new ValidationError(err instanceof Error ? err.message : 'Blocked webhook URL');
    }

    const signingSecret = `whsec_${generateSecureToken(24)}`;
    const [created] = await ctx.db
      .insert(securityWebhooks)
      .values({
        organizationId: ctx.organizationId,
        name: body.name,
        url: body.url,
        encryptedSecret: encryptSecret(signingSecret),
        events: body.events,
        active: true,
        createdBy: ctx.userId,
      })
      .returning();

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'security.webhook.created',
      resourceType: 'SecurityWebhook',
      resourceId: created.id,
      outcome: 'SUCCESS',
      severity: 'MEDIUM',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { name: created.name, url: created.url, events: created.events },
    });

    res.status(201).json({
      webhook: {
        id: created.id,
        name: created.name,
        url: created.url,
        events: created.events,
        active: created.active,
        createdAt: created.createdAt.toISOString(),
      },
      signingSecret,
    });
  })
);

securityRouter.delete(
  '/webhooks/:id',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { allowApiKey: false, allowOAuth: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'security:manage', 'SecurityWebhook');

    const webhook = await requireTenantResource(
      ctx,
      securityWebhooks,
      req.params.id,
      'SecurityWebhook'
    );

    await ctx.db
      .delete(securityWebhooks)
      .where(ctx.tenant.whereIdInOrg(securityWebhooks, webhook.id)!);

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'security.webhook.deleted',
      resourceType: 'SecurityWebhook',
      resourceId: webhook.id,
      outcome: 'SUCCESS',
      severity: 'MEDIUM',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { name: webhook.name },
    });

    res.json({ deleted: true });
  })
);

securityRouter.post(
  '/webhooks/:id/test',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { allowApiKey: false, allowOAuth: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'security:manage', 'SecurityWebhook');

    const webhook = await requireTenantResource(
      ctx,
      securityWebhooks,
      req.params.id,
      'SecurityWebhook'
    );

    assertSafeWebhookUrl(webhook.url);
    const secret = decryptSecret(webhook.encryptedSecret);
    const ts = Math.floor(Date.now() / 1000);
    const payload = JSON.stringify({
      event: 'security.webhook.test',
      organizationId: ctx.organizationId,
      timestamp: new Date().toISOString(),
      message: 'SocialGuard HMAC-SHA256 signed SIEM webhook connectivity test',
    });
    const signature = signWebhookPayload(payload, secret, ts);

    let statusCode = 0;
    try {
      const delivery = await fetch(webhook.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-SocialGuard-Signature': signature,
          'X-SocialGuard-Event': 'security.webhook.test',
        },
        body: payload,
        signal: AbortSignal.timeout(8_000),
      });
      statusCode = delivery.status;
    } catch {
      statusCode = 0;
    }

    await ctx.db
      .update(securityWebhooks)
      .set({ lastDeliveredAt: new Date(), lastStatusCode: statusCode, updatedAt: new Date() })
      .where(ctx.tenant.whereIdInOrg(securityWebhooks, webhook.id)!);

    res.json({ delivered: statusCode >= 200 && statusCode < 300, statusCode, signatureHeader: signature });
  })
);

securityRouter.patch(
  '/events/:id',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req);
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'security:manage', 'SecurityEvent');

    const body = await parseValidatedBody(req, resolveSecurityEventSchema, {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
    });

    const event = await requireTenantResource(ctx, securityEvents, req.params.id, 'SecurityEvent');

    const [updated] = await ctx.db
      .update(securityEvents)
      .set({
        status: body.status,
        resolutionNote: body.resolutionNote ?? null,
        resolvedBy: ctx.userId,
        resolvedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(ctx.tenant.whereIdInOrg(securityEvents, event.id)!)
      .returning();

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'security_event.updated',
      resourceType: 'SecurityEvent',
      resourceId: updated.id,
      outcome: 'SUCCESS',
      severity: 'INFO',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { status: body.status, type: updated.type },
    });

    res.json({
      event: {
        id: updated.id,
        status: updated.status,
        resolutionNote: updated.resolutionNote,
        resolvedAt: updated.resolvedAt?.toISOString() ?? null,
      },
    });
  })
);

export const sessionsRouter = Router();

sessionsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { requireCsrf: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    const scope = typeof req.query.scope === 'string' ? req.query.scope : 'self';
    const now = new Date();

    if (scope === 'org') {
      await requirePermission(ctx, 'sessions:read', 'Session');
      const memberships = await ctx.db
        .select({ userId: organizationMemberships.userId })
        .from(organizationMemberships)
        .where(ctx.tenant.whereOrg(organizationMemberships));
      const userIds = memberships.map((m) => m.userId);
      const [rows, userRows] =
        userIds.length > 0
          ? await Promise.all([
              ctx.db
                .select()
                .from(sessions)
                .where(
                  and(
                    inArray(sessions.userId, userIds),
                    eq(sessions.activeOrganizationId, ctx.organizationId),
                    isNull(sessions.revokedAt),
                    gt(sessions.expiresAt, now)
                  )
                )
                .orderBy(desc(sessions.lastActivityAt))
                .limit(50),
              ctx.db
                .select({ id: users.id, name: users.name, email: users.email })
                .from(users)
                .where(inArray(users.id, userIds)),
            ])
          : [[], []];
      const userMap = new Map(userRows.map((u) => [u.id, u]));

      res.json({
        sessions: rows.map((s) => ({
          id: s.id,
          userId: s.userId,
          userName: userMap.get(s.userId)?.name ?? 'Unknown',
          userEmail: userMap.get(s.userId)?.email ?? 'unknown',
          authMethod: s.authMethod,
          ipAddress: s.ipAddress,
          userAgent: s.userAgent,
          isCurrent: s.id === ctx.sessionId,
          lastActivityAt: s.lastActivityAt.toISOString(),
          expiresAt: s.expiresAt.toISOString(),
          createdAt: s.createdAt.toISOString(),
        })),
      });
      return;
    }

    const mySessions = await ctx.db
      .select()
      .from(sessions)
      .where(
        and(eq(sessions.userId, ctx.userId), isNull(sessions.revokedAt), gt(sessions.expiresAt, now))
      )
      .orderBy(desc(sessions.lastActivityAt))
      .limit(20);

    res.json({
      sessions: mySessions.map((s) => ({
        id: s.id,
        userId: s.userId,
        userName: ctx.userName,
        userEmail: ctx.userEmail,
        authMethod: s.authMethod,
        ipAddress: s.ipAddress,
        userAgent: s.userAgent,
        isCurrent: s.id === ctx.sessionId,
        lastActivityAt: s.lastActivityAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
        createdAt: s.createdAt.toISOString(),
      })),
    });
  })
);

sessionsRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req);
    setRateLimitHeaders(res, ctx.rateLimitHeaders);

    const { id } = req.params;
    if (!isValidUuid(id)) throw new NotFoundError('Session not found');

    const [target] = await ctx.db.select().from(sessions).where(eq(sessions.id, id)).limit(1);
    if (!target) throw new NotFoundError('Session not found');

    const isOwnSession = target.userId === ctx.userId;
    if (!isOwnSession) {
      await requirePermission(ctx, 'sessions:revoke', 'Session');
      if (target.activeOrganizationId !== ctx.organizationId) {
        await recordSecurityEvent({
          organizationId: ctx.organizationId,
          type: 'CROSS_TENANT_ACCESS_ATTEMPT',
          severity: 'CRITICAL',
          actorId: ctx.userId,
          actorEmail: ctx.userEmail,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
          summary: `Cross-tenant session revocation attempt (${id})`,
          details: { targetSessionId: id },
        });
        throw new NotFoundError('Session not found');
      }
    }

    await ctx.db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, target.id));

    await recordAuditLog({
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorEmail: ctx.userEmail,
      actorType: ctx.actorType,
      action: 'session.revoked',
      resourceType: 'Session',
      resourceId: target.id,
      outcome: 'SUCCESS',
      severity: isOwnSession ? 'INFO' : 'MEDIUM',
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      metadata: { revokedOwnSession: isOwnSession, targetUserId: target.userId },
    });

    res.json({ revoked: true });
  })
);
