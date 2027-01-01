'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Eye, Heart, MousePointerClick, TrendingUp } from 'lucide-react';
import { SOCIAL_PLATFORMS } from '@socialguard/shared';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/use-session';
import { usePreferences } from '@/components/providers';
import { CHART_COLORS, formatDate, formatNumber, PLATFORM_META } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { SelectNative } from '@/components/ui/controls';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { EmptyState, ErrorBanner, LoadingCards } from '@/components/ui/feedback';

interface AnalyticsResponse {
  rangeDays: number;
  summary: {
    impressions: number;
    reach: number;
    engagements: number;
    likes: number;
    comments: number;
    shares: number;
    clicks: number;
    engagementRate: number;
    totalFollowers: number;
  };
  timeseries: Array<{
    date: string;
    impressions: number;
    reach: number;
    engagements: number;
    clicks: number;
  }>;
  platformBreakdown: Array<{
    platform: string;
    impressions: number;
    reach: number;
    likes: number;
    comments: number;
    shares: number;
    clicks: number;
  }>;
  topPosts: Array<{
    id: string;
    title: string;
    platform: string;
    publishedAt: string | null;
    metrics: { impressions: number; likes: number; comments: number; shares: number; clicks: number };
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

export default function AnalyticsPage() {
  const { session } = useSession();
  const { t } = usePreferences();
  const [days, setDays] = useState('30');
  const [platform, setPlatform] = useState('');

  const { data, isLoading, isError, error, refetch } = useQuery<AnalyticsResponse>({
    queryKey: ['analytics', session?.activeOrganization.id, days, platform],
    queryFn: () => {
      const qs = new URLSearchParams({ days });
      if (platform) qs.set('platform', platform);
      return apiFetch<AnalyticsResponse>(`/api/v1/analytics?${qs.toString()}`);
    },
    enabled: Boolean(session),
  });

  const exportUrl = `/api/v1/analytics?days=${days}${platform ? `&platform=${platform}` : ''}&format=csv`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 pb-3 border-b border-[#E5E2DC]">
        <div>
          <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#716E67]">
            {t('analytics.eyebrow')}
          </p>
          <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.025em] text-[#141413] mt-0.5">
            {t('analytics.title')}
          </h1>
          <p className="text-[13px] text-[#66635C] mt-0.5">{t('analytics.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SelectNative
            className="w-36"
            value={days}
            onChange={(e) => setDays(e.target.value)}
            aria-label="Date range"
          >
            <option value="7">{t('analytics.last7Days')}</option>
            <option value="30">{t('analytics.last30Days')}</option>
            <option value="90">{t('analytics.last90Days')}</option>
          </SelectNative>
          <SelectNative
            className="w-40"
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            aria-label="Platform filter"
          >
            <option value="">{t('posts.allPlatforms')}</option>
            {SOCIAL_PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {PLATFORM_META[p]?.label ?? p}
              </option>
            ))}
          </SelectNative>
          <Button variant="outline" size="sm" asChild>
            <a href={exportUrl} download="socialguard-analytics.csv">
              <Download className="h-3.5 w-3.5" />
              {t('analytics.exportCsv')}
            </a>
          </Button>
        </div>
      </div>

      {isLoading && <LoadingCards count={4} />}
      {isError && (
        <ErrorBanner
          message={error instanceof Error ? error.message : 'Unable to fetch analytics'}
          onRetry={() => refetch()}
        />
      )}

      {data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#66635C]">
                  Total Impressions
                </span>
                <Eye className="h-4 w-4 text-[#0F5C4D]" />
              </CardHeader>
              <CardContent>
                <div className="text-[28px] font-semibold tracking-[-0.02em] text-[#141413] tabular-nums leading-none">
                  {formatNumber(data.summary.impressions)}
                </div>
                <p className="text-xs text-[#66635C] mt-2 tabular-nums">
                  Reach: {formatNumber(data.summary.reach)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#66635C]">
                  Total Engagements
                </span>
                <Heart className="h-4 w-4 text-[#C47B2B]" />
              </CardHeader>
              <CardContent>
                <div className="text-[28px] font-semibold tracking-[-0.02em] text-[#141413] tabular-nums leading-none">
                  {formatNumber(data.summary.engagements)}
                </div>
                <p className="text-xs text-[#66635C] mt-2 tabular-nums">
                  {formatNumber(data.summary.likes)} likes · {formatNumber(data.summary.shares)} shares
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#66635C]">
                  Engagement Rate
                </span>
                <TrendingUp className="h-4 w-4 text-[#157F56]" />
              </CardHeader>
              <CardContent>
                <div className="text-[28px] font-semibold tracking-[-0.02em] text-[#141413] tabular-nums leading-none">
                  {data.summary.engagementRate}%
                </div>
                <p className="text-xs text-[#66635C] mt-2">Across {data.rangeDays} days</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#66635C]">
                  Link Clicks
                </span>
                <MousePointerClick className="h-4 w-4 text-[#3B6E8C]" />
              </CardHeader>
              <CardContent>
                <div className="text-[28px] font-semibold tracking-[-0.02em] text-[#141413] tabular-nums leading-none">
                  {formatNumber(data.summary.clicks)}
                </div>
                <p className="text-xs text-[#66635C] mt-2 tabular-nums">
                  {formatNumber(data.summary.totalFollowers)} audience size
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="border-b border-[#EFECE6] pb-4">
                <CardTitle>Impressions & Reach Over Time</CardTitle>
                <CardDescription>Daily organic reach trend</CardDescription>
              </CardHeader>
              <CardContent className="pt-5">
                {data.timeseries.length === 0 ? (
                  <EmptyState title="No data" description="No snapshots found for this period." />
                ) : (
                  <div className="h-[260px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={data.timeseries}>
                        <defs>
                          <linearGradient id="analyticsImp" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor={CHART_COLORS.primary} stopOpacity={0.18} />
                            <stop offset="95%" stopColor={CHART_COLORS.primary} stopOpacity={0} />
                          </linearGradient>
                          <linearGradient id="analyticsReach" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor={CHART_COLORS.secondary} stopOpacity={0.14} />
                            <stop offset="95%" stopColor={CHART_COLORS.secondary} stopOpacity={0} />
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
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Area
                          type="monotone"
                          dataKey="impressions"
                          stroke={CHART_COLORS.primary}
                          strokeWidth={2}
                          fill="url(#analyticsImp)"
                          animationDuration={300}
                          name="Impressions"
                        />
                        <Area
                          type="monotone"
                          dataKey="reach"
                          stroke={CHART_COLORS.secondary}
                          strokeWidth={2}
                          fill="url(#analyticsReach)"
                          animationDuration={300}
                          name="Reach"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b border-[#EFECE6] pb-4">
                <CardTitle>Engagement Breakdown by Platform</CardTitle>
                <CardDescription>Likes, comments, and shares comparison</CardDescription>
              </CardHeader>
              <CardContent className="pt-5">
                {data.platformBreakdown.length === 0 ? (
                  <EmptyState
                    title="No platform data"
                    description="Connect channels to track metrics."
                  />
                ) : (
                  <div className="h-[260px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.platformBreakdown}>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke={CHART_COLORS.grid}
                        />
                        <XAxis
                          dataKey="platform"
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
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Bar
                          dataKey="likes"
                          fill={CHART_COLORS.primary}
                          name="Likes"
                          animationDuration={300}
                          radius={[3, 3, 0, 0]}
                        />
                        <Bar
                          dataKey="comments"
                          fill={CHART_COLORS.secondary}
                          name="Comments"
                          animationDuration={300}
                          radius={[3, 3, 0, 0]}
                        />
                        <Bar
                          dataKey="shares"
                          fill={CHART_COLORS.tertiary}
                          name="Shares"
                          animationDuration={300}
                          radius={[3, 3, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card className="overflow-hidden">
            <CardHeader className="border-b border-[#EFECE6] pb-4">
              <CardTitle>Top Performing Published Posts</CardTitle>
              <CardDescription>
                Ranked by organic impressions inside this organization
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {data.topPosts.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No published posts yet"
                    description="Publish a post from the Posts page to view post-level attribution."
                  />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Post Title</TableHead>
                      <TableHead>Platform</TableHead>
                      <TableHead>Published</TableHead>
                      <TableHead className="text-right">Impressions</TableHead>
                      <TableHead className="text-right">Likes</TableHead>
                      <TableHead className="text-right">Comments</TableHead>
                      <TableHead className="text-right">Shares</TableHead>
                      <TableHead className="text-right">Clicks</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.topPosts.map((p) => {
                      const meta = PLATFORM_META[p.platform] ?? PLATFORM_META.twitter;
                      return (
                        <TableRow key={p.id}>
                          <TableCell className="font-medium text-[#141413]">{p.title}</TableCell>
                          <TableCell>
                            <Badge className={meta.badgeClass}>{meta.label}</Badge>
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[#66635C] tabular-nums">
                            {formatDate(p.publishedAt)}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums text-[#141413]">
                            {p.metrics.impressions.toLocaleString()}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums">
                            {p.metrics.likes}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums">
                            {p.metrics.comments}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums">
                            {p.metrics.shares}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums">
                            {p.metrics.clicks}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
