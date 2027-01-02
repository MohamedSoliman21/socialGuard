'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowUpRight,
  Bot,
  CalendarClock,
  Eye,
  Plus,
  Share2,
  ShieldAlert,
} from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/use-session';
import { usePreferences } from '@/components/providers';
import { CHART_COLORS, formatDateTime, formatNumber, PLATFORM_META } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { EmptyState, ErrorBanner, LoadingCards } from '@/components/ui/feedback';

interface OverviewResponse {
  kpis: {
    scheduledPosts: number;
    publishedPosts: number;
    draftPosts: number;
    connectedAccounts: number;
    totalFollowers: number;
    impressions30d: number;
    engagements30d: number;
    engagementRate: number;
    pendingAiApprovals: number;
    activeApiKeys: number;
    openSecurityAlerts: number;
  };
  engagementSeries: Array<{ date: string; impressions: number; engagements: number }>;
  upcomingPosts: Array<{
    id: string;
    title: string;
    platform: string;
    handle: string;
    scheduledFor: string | null;
    aiGenerated: boolean;
  }>;
  recentAudit: Array<{
    id: string;
    action: string;
    actorEmail: string;
    outcome: string;
    severity: string;
    createdAt: string;
  }>;
}

const TOOLTIP_STYLE = {
  backgroundColor: '#151615',
  border: '1px solid #2A2C2A',
  borderRadius: '6px',
  color: '#F5F4F0',
  fontSize: '12px',
  boxShadow: '0 8px 24px rgba(0,0,0,0.22)',
};

export default function OverviewPage() {
  const { session, can } = useSession();
  const { t, tEnum } = usePreferences();
  const { data, isLoading, isError, error, refetch } = useQuery<OverviewResponse>({
    queryKey: ['overview', session?.activeOrganization.id],
    queryFn: () => apiFetch<OverviewResponse>('/api/v1/overview'),
    enabled: Boolean(session),
  });

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 pb-1 border-b border-[#E5E2DC]">
        <div className="pb-3">
          <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#716E67]">
            {session?.activeOrganization.name ?? t('shell.workspaceFallback')}
          </p>
          <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.025em] text-[#141413] mt-0.5">
            {t('overview.title')}
          </h1>
          <p className="text-[13px] text-[#66635C] mt-0.5">{t('overview.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 pb-3">
          {can('accounts:write') && (
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/accounts">
                <Share2 className="h-3.5 w-3.5" />
                {t('overview.connectAccount')}
              </Link>
            </Button>
          )}
          {can('posts:write') && (
            <Button size="sm" asChild>
              <Link href="/dashboard/posts">
                <Plus className="h-3.5 w-3.5" />
                {t('overview.createPost')}
              </Link>
            </Button>
          )}
        </div>
      </div>

      {isLoading && <LoadingCards count={4} />}
      {isError && (
        <ErrorBanner
          message={error instanceof Error ? error.message : t('overview.loadError')}
          onRetry={() => refetch()}
        />
      )}

      {data && (
        <>
          {/* KPI Metric Strip */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#66635C]">
                  {t('overview.kpiScheduled')}
                </span>
                <CalendarClock className="h-4 w-4 text-[#0F5C4D]" />
              </CardHeader>
              <CardContent>
                <div className="text-[28px] font-semibold tracking-[-0.02em] text-[#141413] tabular-nums leading-none">
                  {data.kpis.scheduledPosts}
                </div>
                <p className="text-xs text-[#66635C] mt-2 tabular-nums">
                  {t('overview.kpiScheduledSub', {
                    published: data.kpis.publishedPosts,
                    drafts: data.kpis.draftPosts,
                  })}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#66635C]">
                  {t('overview.kpiImpressions')}
                </span>
                <Eye className="h-4 w-4 text-[#0F5C4D]" />
              </CardHeader>
              <CardContent>
                <div className="text-[28px] font-semibold tracking-[-0.02em] text-[#141413] tabular-nums leading-none">
                  {formatNumber(data.kpis.impressions30d)}
                </div>
                <p className="text-xs text-[#126645] font-medium mt-2 tabular-nums">
                  {t('overview.kpiImpressionsSub', {
                    rate: data.kpis.engagementRate,
                    engagements: formatNumber(data.kpis.engagements30d),
                  })}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#66635C]">
                  {t('overview.kpiChannels')}
                </span>
                <Share2 className="h-4 w-4 text-[#3B6E8C]" />
              </CardHeader>
              <CardContent>
                <div className="text-[28px] font-semibold tracking-[-0.02em] text-[#141413] tabular-nums leading-none">
                  {data.kpis.connectedAccounts}
                </div>
                <p className="text-xs text-[#66635C] mt-2 tabular-nums">
                  {t('overview.kpiChannelsSub', {
                    followers: formatNumber(data.kpis.totalFollowers),
                  })}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#66635C]">
                  {t('overview.kpiSecurity')}
                </span>
                <ShieldAlert
                  className={
                    data.kpis.openSecurityAlerts > 0
                      ? 'h-4 w-4 text-[#B45309]'
                      : 'h-4 w-4 text-[#157F56]'
                  }
                />
              </CardHeader>
              <CardContent>
                <div className="text-[28px] font-semibold tracking-[-0.02em] text-[#141413] tabular-nums leading-none">
                  {data.kpis.openSecurityAlerts}{' '}
                  <span className="text-sm font-medium text-[#66635C]">
                    {t('overview.alertsSuffix')}
                  </span>
                </div>
                <p className="text-xs text-[#66635C] mt-2 tabular-nums">
                  {t('overview.kpiSecuritySub', { count: data.kpis.pendingAiApprovals })}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Chart & Upcoming Queue */}
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader className="flex flex-row items-center justify-between border-b border-[#EFECE6] pb-4">
                <div>
                  <CardTitle>{t('overview.chartTitle')}</CardTitle>
                  <CardDescription>{t('overview.chartDesc')}</CardDescription>
                </div>
                <Button variant="ghost" size="sm" asChild>
                  <Link href="/dashboard/analytics">
                    {t('overview.fullAnalytics')} <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </CardHeader>
              <CardContent className="pt-5">
                {data.engagementSeries.length === 0 ? (
                  <EmptyState
                    title={t('overview.noAnalyticsTitle')}
                    description={t('overview.noAnalyticsDesc')}
                  />
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center gap-5 text-xs text-[#57554F]">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-[#0F5C4D]" />
                        {t('overview.impressions')}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-[#C47B2B]" />
                        {t('overview.engagements')}
                      </span>
                    </div>
                    <div className="h-[250px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={data.engagementSeries}>
                          <defs>
                            <linearGradient id="impGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor={CHART_COLORS.primary} stopOpacity={0.18} />
                              <stop offset="95%" stopColor={CHART_COLORS.primary} stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid
                            strokeDasharray="3 3"
                            vertical={false}
                            stroke={CHART_COLORS.grid}
                          />
                          <XAxis
                            dataKey="date"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fontSize: 11, fill: CHART_COLORS.axis }}
                          />
                          <YAxis
                            axisLine={false}
                            tickLine={false}
                            tick={{ fontSize: 11, fill: CHART_COLORS.axis }}
                          />
                          <Tooltip contentStyle={TOOLTIP_STYLE} />
                          <Area
                            type="monotone"
                            dataKey="impressions"
                            stroke={CHART_COLORS.primary}
                            strokeWidth={2}
                            fill="url(#impGrad)"
                            animationDuration={300}
                            name={t('overview.impressions')}
                          />
                          <Area
                            type="monotone"
                            dataKey="engagements"
                            stroke={CHART_COLORS.secondary}
                            strokeWidth={2}
                            fill="transparent"
                            animationDuration={300}
                            name={t('overview.engagements')}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="flex flex-col">
              <CardHeader className="flex flex-row items-center justify-between border-b border-[#EFECE6] pb-4">
                <div>
                  <CardTitle>{t('overview.upcomingTitle')}</CardTitle>
                  <CardDescription>{t('overview.upcomingDesc')}</CardDescription>
                </div>
                <Button variant="ghost" size="sm" asChild>
                  <Link href="/dashboard/posts">{t('overview.viewAll')}</Link>
                </Button>
              </CardHeader>
              <CardContent className="p-0 flex-1">
                {data.upcomingPosts.length === 0 ? (
                  <div className="p-5">
                    <EmptyState
                      title={t('overview.queueEmptyTitle')}
                      description={t('overview.queueEmptyDesc')}
                    />
                  </div>
                ) : (
                  <div className="divide-y divide-[#EFECE6]">
                    {data.upcomingPosts.map((post) => {
                      const meta = PLATFORM_META[post.platform] ?? PLATFORM_META.twitter;
                      return (
                        <div
                          key={post.id}
                          className="px-5 py-3.5 hover:bg-[#FAF9F6] transition-colors space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <Badge className={meta.badgeClass}>{meta.label}</Badge>
                            <span className="font-mono text-[11px] text-[#716E67] tabular-nums">
                              {formatDateTime(post.scheduledFor)}
                            </span>
                          </div>
                          <p className="text-[13px] font-medium text-[#141413] line-clamp-1">
                            {post.title}
                          </p>
                          <div className="flex items-center justify-between text-[11px] text-[#66635C]">
                            <span className="font-mono">{post.handle}</span>
                            {post.aiGenerated && (
                              <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[#0F5C4D] font-medium">
                                <Bot className="h-3 w-3" /> {t('overview.mcpDraft')}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Security & Audit Feed (visible to Admin/Owner) */}
          {can('security:read') && (
            <Card>
              <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#EFECE6] pb-4">
                <div>
                  <CardTitle>{t('overview.auditTitle')}</CardTitle>
                  <CardDescription>{t('overview.auditDesc')}</CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" asChild>
                    <Link href="/dashboard/ai-agents">
                      <Bot className="h-3.5 w-3.5" />{' '}
                      {t('overview.aiApprovalsBtn', { count: data.kpis.pendingAiApprovals })}
                    </Link>
                  </Button>
                  <Button variant="outline" size="sm" asChild>
                    <Link href="/dashboard/security">{t('overview.openSecurityCenter')}</Link>
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                {data.recentAudit.length === 0 ? (
                  <p className="p-5 text-xs text-[#716E67]">{t('overview.noAuditLogs')}</p>
                ) : (
                  <div className="divide-y divide-[#EFECE6]">
                    {data.recentAudit.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-xs hover:bg-[#FAF9F6] transition-colors"
                      >
                        <div className="flex flex-wrap items-center gap-2.5">
                          <Badge
                            variant={
                              item.outcome === 'SUCCESS'
                                ? 'success'
                                : item.outcome === 'DENIED'
                                  ? 'destructive'
                                  : 'warning'
                            }
                            className="font-mono text-[10px]"
                          >
                            {tEnum('outcomes', item.outcome)}
                          </Badge>
                          <span className="font-mono font-medium text-[#141413]">
                            {item.action}
                          </span>
                          <span className="text-[#66635C]">
                            {t('overview.byActor')}{' '}
                            <span className="font-mono text-[#3B3A36]">{item.actorEmail}</span>
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-[#716E67] tabular-nums">
                          {formatDateTime(item.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
