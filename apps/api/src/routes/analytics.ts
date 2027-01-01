import { Router } from 'express';
import { analyticsQuerySchema, sanitizeCsvCell } from '@socialguard/shared';
import {
  analyticsSnapshots,
  and,
  asc,
  eq,
  gte,
  posts,
  socialAccounts,
  sql,
} from '@socialguard/db';
import { authenticateRequest, requirePermission } from '../lib/context';
import { asyncHandler, setRateLimitHeaders } from '../lib/http';

export const analyticsRouter = Router();

analyticsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = await authenticateRequest(req, { requireCsrf: false });
    setRateLimitHeaders(res, ctx.rateLimitHeaders);
    await requirePermission(ctx, 'analytics:read', 'AnalyticsSnapshot');

    const query = analyticsQuerySchema.parse({
      days: req.query.days ?? undefined,
      platform: req.query.platform || undefined,
    });
    const format = typeof req.query.format === 'string' ? req.query.format : '';

    const since = new Date(Date.now() - query.days * 24 * 60 * 60 * 1000);
    const snapExtra = query.platform
      ? and(gte(analyticsSnapshots.date, since), eq(analyticsSnapshots.platform, query.platform))
      : gte(analyticsSnapshots.date, since);

    const postExtra = query.platform
      ? and(eq(posts.status, 'PUBLISHED'), eq(posts.platform, query.platform))
      : eq(posts.status, 'PUBLISHED');

    const [snapshots, topPosts, accounts] = await Promise.all([
      ctx.db
        .select()
        .from(analyticsSnapshots)
        .where(ctx.tenant.whereOrg(analyticsSnapshots, snapExtra))
        .orderBy(asc(analyticsSnapshots.date)),
      ctx.db
        .select()
        .from(posts)
        .where(ctx.tenant.whereOrg(posts, postExtra))
        .orderBy(sql`(${posts.metrics}->>'impressions')::int DESC`)
        .limit(10),
      ctx.db
        .select({ followerCount: socialAccounts.followerCount })
        .from(socialAccounts)
        .where(ctx.tenant.whereOrg(socialAccounts)),
    ]);

    if (format === 'csv') {
      const header = ['Date', 'Platform', 'Impressions', 'Reach', 'Likes', 'Comments', 'Shares', 'Clicks'];
      const rows = snapshots.map((s) =>
        [
          s.date.toISOString().slice(0, 10),
          s.platform,
          s.impressions,
          s.reach,
          s.likes,
          s.comments,
          s.shares,
          s.clicks,
        ]
          .map(sanitizeCsvCell)
          .join(',')
      );
      const csv = [header.join(','), ...rows].join('\n');
      res
        .status(200)
        .setHeader('Content-Type', 'text/csv; charset=utf-8')
        .setHeader('Content-Disposition', 'attachment; filename="socialguard-analytics.csv"')
        .setHeader('Cache-Control', 'no-store')
        .send(csv);
      return;
    }

    const byDate = new Map<
      string,
      { date: string; impressions: number; reach: number; engagements: number; clicks: number }
    >();
    const byPlatform = new Map<
      string,
      {
        platform: string;
        impressions: number;
        reach: number;
        likes: number;
        comments: number;
        shares: number;
        clicks: number;
      }
    >();

    let totalImpressions = 0,
      totalReach = 0,
      totalLikes = 0,
      totalComments = 0,
      totalShares = 0,
      totalClicks = 0;

    for (const s of snapshots) {
      const d = s.date.toISOString().slice(0, 10);
      const eng = s.likes + s.comments + s.shares;
      totalImpressions += s.impressions;
      totalReach += s.reach;
      totalLikes += s.likes;
      totalComments += s.comments;
      totalShares += s.shares;
      totalClicks += s.clicks;

      const day = byDate.get(d) ?? { date: d, impressions: 0, reach: 0, engagements: 0, clicks: 0 };
      day.impressions += s.impressions;
      day.reach += s.reach;
      day.engagements += eng;
      day.clicks += s.clicks;
      byDate.set(d, day);

      const plat = byPlatform.get(s.platform) ?? {
        platform: s.platform,
        impressions: 0,
        reach: 0,
        likes: 0,
        comments: 0,
        shares: 0,
        clicks: 0,
      };
      plat.impressions += s.impressions;
      plat.reach += s.reach;
      plat.likes += s.likes;
      plat.comments += s.comments;
      plat.shares += s.shares;
      plat.clicks += s.clicks;
      byPlatform.set(s.platform, plat);
    }

    const totalEngagements = totalLikes + totalComments + totalShares;
    const engagementRate =
      totalImpressions > 0 ? Number(((totalEngagements / totalImpressions) * 100).toFixed(2)) : 0;

    res.json({
      rangeDays: query.days,
      summary: {
        impressions: totalImpressions,
        reach: totalReach,
        engagements: totalEngagements,
        likes: totalLikes,
        comments: totalComments,
        shares: totalShares,
        clicks: totalClicks,
        engagementRate,
        totalFollowers: accounts.reduce((acc, a) => acc + a.followerCount, 0),
      },
      timeseries: Array.from(byDate.values()),
      platformBreakdown: Array.from(byPlatform.values()),
      topPosts: topPosts.map((p) => ({
        id: p.id,
        title: p.title,
        platform: p.platform,
        publishedAt: p.publishedAt ? p.publishedAt.toISOString() : null,
        metrics: p.metrics,
      })),
    });
  })
);
