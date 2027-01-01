import { Router } from 'express';
import {
  aiApprovalRequests,
  analyticsSnapshots,
  and,
  apiKeys,
  asc,
  auditLogs,
  checkDatabaseHealth,
  count,
  desc,
  eq,
  gt,
  gte,
  posts,
  securityEvents,
  socialAccounts,
} from '@socialguard/db';
import { authenticateRequest, requirePermission } from '../lib/context';
import { asyncHandler, setRateLimitHeaders } from '../lib/http';

export const overviewRouter = Router();

overviewRouter.get(
  '/health',
  asyncHandler(async (_req, res) => {
    const dbReady = await checkDatabaseHealth();
    res.status(dbReady ? 200 : 503).json({
      status: dbReady ? 'healthy' : 'degraded',
      service: 'socialguard-api-express',
      database: dbReady ? 'postgresql-connected' : 'disconnected',
      timestamp: new Date().toISOString(),
    });
  })
);

overviewRouter.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { requireCsrf: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'org:read', 'Overview');

    const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const canReadSecurity = ctx.effectivePermissions.has('security:read');

    const [
      [{ value: scheduledCount }],
      [{ value: publishedCount }],
      [{ value: draftCount }],
      upcomingPosts,
      accounts,
      snapshots,
      [{ value: pendingApprovalsCount }],
      activeKeysCount,
      openAlertsCount,
      recentAudit,
    ] = await Promise.all([
      ctx.db
        .select({ value: count() })
        .from(posts)
        .where(ctx.tenant.whereOrg(posts, eq(posts.status, 'SCHEDULED'))),
      ctx.db
        .select({ value: count() })
        .from(posts)
        .where(ctx.tenant.whereOrg(posts, eq(posts.status, 'PUBLISHED'))),
      ctx.db
        .select({ value: count() })
        .from(posts)
        .where(ctx.tenant.whereOrg(posts, eq(posts.status, 'DRAFT'))),
      ctx.db
        .select()
        .from(posts)
        .where(ctx.tenant.whereOrg(posts, eq(posts.status, 'SCHEDULED')))
        .orderBy(asc(posts.scheduledFor))
        .limit(5),
      ctx.db.select().from(socialAccounts).where(ctx.tenant.whereOrg(socialAccounts)),
      ctx.db
        .select()
        .from(analyticsSnapshots)
        .where(ctx.tenant.whereOrg(analyticsSnapshots, gte(analyticsSnapshots.date, since30d)))
        .orderBy(asc(analyticsSnapshots.date)),
      ctx.db
        .select({ value: count() })
        .from(aiApprovalRequests)
        .where(ctx.tenant.whereOrg(aiApprovalRequests, eq(aiApprovalRequests.status, 'PENDING'))),
      canReadSecurity
        ? ctx.db
            .select({ value: count() })
            .from(apiKeys)
            .where(
              ctx.tenant.whereOrg(
                apiKeys,
                and(eq(apiKeys.status, 'ACTIVE'), gt(apiKeys.expiresAt, new Date()))
              )
            )
            .then((r) => r[0].value)
        : Promise.resolve(0),
      canReadSecurity
        ? ctx.db
            .select({ value: count() })
            .from(securityEvents)
            .where(ctx.tenant.whereOrg(securityEvents, eq(securityEvents.status, 'OPEN')))
            .then((r) => r[0].value)
        : Promise.resolve(0),
      canReadSecurity
        ? ctx.db
            .select()
            .from(auditLogs)
            .where(ctx.tenant.whereOrg(auditLogs))
            .orderBy(desc(auditLogs.sequence))
            .limit(8)
        : Promise.resolve([]),
    ]);

    const dailyMap = new Map<string, { date: string; impressions: number; engagements: number }>();
    let totalImpressions = 0;
    let totalEngagements = 0;

    for (const s of snapshots) {
      const dateStr = s.date.toISOString().slice(0, 10);
      const eng = s.likes + s.comments + s.shares;
      totalImpressions += s.impressions;
      totalEngagements += eng;
      const entry = dailyMap.get(dateStr) ?? { date: dateStr, impressions: 0, engagements: 0 };
      entry.impressions += s.impressions;
      entry.engagements += eng;
      dailyMap.set(dateStr, entry);
    }

    const accountMap = new Map(accounts.map((a) => [a.id, a.handle]));

    res.json({
      kpis: {
        scheduledPosts: scheduledCount,
        publishedPosts: publishedCount,
        draftPosts: draftCount,
        connectedAccounts: accounts.filter((a) => a.status === 'CONNECTED').length,
        totalFollowers: accounts.reduce((acc, a) => acc + a.followerCount, 0),
        impressions30d: totalImpressions,
        engagements30d: totalEngagements,
        engagementRate:
          totalImpressions > 0
            ? Number(((totalEngagements / totalImpressions) * 100).toFixed(2))
            : 0,
        pendingAiApprovals: pendingApprovalsCount,
        activeApiKeys: activeKeysCount,
        openSecurityAlerts: openAlertsCount,
      },
      engagementSeries: Array.from(dailyMap.values()).slice(-14),
      upcomingPosts: upcomingPosts.map((p) => ({
        id: p.id,
        title: p.title,
        platform: p.platform,
        handle: accountMap.get(p.socialAccountId) ?? '@account',
        scheduledFor: p.scheduledFor ? p.scheduledFor.toISOString() : null,
        aiGenerated: p.aiGenerated,
      })),
      recentAudit: recentAudit.map((l) => ({
        id: l.id,
        action: l.action,
        actorEmail: l.actorEmail,
        outcome: l.outcome,
        severity: l.severity,
        createdAt: l.createdAt.toISOString(),
      })),
    });
  })
);
