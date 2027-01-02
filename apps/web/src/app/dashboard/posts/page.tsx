'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  POST_STATUSES,
  SOCIAL_PLATFORMS,
  type PostDTO,
  type SocialAccountDTO,
} from '@socialguard/shared';
import { Bot, Calendar, Cpu, FileText, LayoutGrid, List, Plus, Search, Send, Trash2 } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/use-session';
import { formatDateTime, PLATFORM_META } from '@/lib/utils';
import { usePreferences, useToast } from '@/components/providers';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input, Label, Textarea } from '@/components/ui/input';
import { SelectNative } from '@/components/ui/controls';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState, ErrorBanner, Skeleton } from '@/components/ui/feedback';

interface PostsListResponse {
  posts: PostDTO[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

interface AiSuggestionResponse {
  data: {
    readabilityScore: number;
    recommendations: string[];
    suggestedHashtags: string[];
    improvedDraft: string;
  };
  redactionCount: number;
}

export default function PostsPage() {
  const { session, can } = useSession();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t, tEnum } = usePreferences();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [platformFilter, setPlatformFilter] = useState('');
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<'table' | 'calendar'>('table');

  const [composerOpen, setComposerOpen] = useState(false);
  const [brief, setBrief] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [socialAccountId, setSocialAccountId] = useState('');
  const [status, setStatus] = useState<'DRAFT' | 'SCHEDULED' | 'PUBLISHED'>('SCHEDULED');
  const [scheduledFor, setScheduledFor] = useState(() => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 16);
  });
  const [tagsStr, setTagsStr] = useState('security, product');
  const [aiSuggestions, setAiSuggestions] = useState<AiSuggestionResponse['data'] | null>(null);

  const accountsQuery = useQuery<{ accounts: SocialAccountDTO[] }>({
    queryKey: ['social-accounts', session?.activeOrganization.id],
    queryFn: () => apiFetch('/api/v1/social-accounts'),
    enabled: Boolean(session),
  });

  const postsQuery = useQuery<PostsListResponse>({
    queryKey: ['posts', session?.activeOrganization.id, search, statusFilter, platformFilter, page],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '15' });
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (platformFilter) params.set('platform', platformFilter);
      return apiFetch<PostsListResponse>(`/api/v1/posts?${params.toString()}`);
    },
    enabled: Boolean(session),
  });

  const selectedAccount =
    accountsQuery.data?.accounts.find((a) => a.id === socialAccountId) ??
    accountsQuery.data?.accounts[0];

  const charLimit = PLATFORM_META[selectedAccount?.platform ?? 'linkedin']?.charLimit ?? 2800;
  const charRatio = Math.min(100, Math.round((content.length / charLimit) * 100));

  const createMutation = useMutation({
    mutationFn: () => {
      const acc = selectedAccount;
      if (!acc) throw new Error(t('posts.connectAccountFirst'));
      return apiFetch('/api/v1/posts', {
        method: 'POST',
        json: {
          title: title.trim(),
          content: content.trim(),
          platform: acc.platform,
          socialAccountId: acc.id,
          status,
          scheduledFor: status === 'SCHEDULED' ? new Date(scheduledFor).toISOString() : null,
          tags: tagsStr
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 10),
        },
      });
    },
    onSuccess: () => {
      setComposerOpen(false);
      setTitle('');
      setContent('');
      setAiSuggestions(null);
      queryClient.invalidateQueries({ queryKey: ['posts'] });
      queryClient.invalidateQueries({ queryKey: ['overview'] });
      toast({ title: t('posts.toastSaved'), variant: 'success' });
    },
    onError: (err: Error) => {
      toast({ title: t('posts.toastSaveFail'), description: err.message, variant: 'error' });
    },
  });

  const publishNowMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/posts/${id}`, { method: 'PATCH', json: { status: 'PUBLISHED' } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['posts'] });
      toast({ title: t('posts.toastPublished'), variant: 'success' });
    },
    onError: (err: Error) => {
      toast({ title: t('posts.toastPublishFail'), description: err.message, variant: 'error' });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/posts/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['posts'] });
      toast({ title: t('posts.toastDeleted'), variant: 'default' });
    },
    onError: (err: Error) => {
      toast({ title: t('posts.toastDeleteFail'), description: err.message, variant: 'error' });
    },
  });

  const suggestMutation = useMutation({
    mutationFn: () =>
      apiFetch<AiSuggestionResponse>('/api/v1/mcp/tools/suggest_post_improvements', {
        method: 'POST',
        json: {
          draftContent: content,
          platform: selectedAccount?.platform ?? 'linkedin',
          goal: 'engagement',
        },
      }),
    onSuccess: (res) => {
      setAiSuggestions(res.data);
      toast({
        title: t('posts.toastSuggestionsOk'),
        description:
          res.redactionCount > 0
            ? t('posts.toastSuggestionsRedacted', { count: res.redactionCount })
            : t('posts.toastSuggestionsScreened'),
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      toast({ title: t('posts.toastFirewallTitle'), description: err.message, variant: 'error' });
    },
  });

  const generateDraftMutation = useMutation({
    mutationFn: () =>
      apiFetch<{
        engine: string;
        draft: { title: string; content: string; tags: string[] };
      }>('/api/v1/ai/provider/generate-draft', {
        method: 'POST',
        json: {
          brief: brief.trim(),
          platform: selectedAccount?.platform ?? 'linkedin',
          tone: 'professional',
        },
      }),
    onSuccess: (res) => {
      setTitle(res.draft.title);
      setContent(res.draft.content);
      setTagsStr(res.draft.tags.join(', '));
      toast({
        title: t('posts.toastDraftGenerated'),
        description: t('posts.toastDraftEngine', { engine: res.engine }),
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      toast({ title: t('posts.toastDraftBlocked'), description: err.message, variant: 'error' });
    },
  });

  const statusBadgeVariant = (s: string) => {
    if (s === 'PUBLISHED') return 'success';
    if (s === 'SCHEDULED') return 'default';
    if (s === 'PENDING_APPROVAL') return 'warning';
    if (s === 'FAILED') return 'destructive';
    return 'secondary';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 pb-3 border-b border-[#E5E2DC]">
        <div>
          <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#716E67]">
            {t('posts.eyebrow')}
          </p>
          <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.025em] text-[#141413] mt-0.5">
            {t('posts.title')}
          </h1>
          <p className="text-[13px] text-[#66635C] mt-0.5">{t('posts.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-md border border-[#DCD8CF] bg-[#EFECE6] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                viewMode === 'table' ? 'bg-white text-[#141413] shadow-card' : 'text-[#57554F]'
              }`}
            >
              <List className="h-3.5 w-3.5" /> {t('posts.listView')}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                viewMode === 'calendar' ? 'bg-white text-[#141413] shadow-card' : 'text-[#57554F]'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" /> {t('posts.calendarView')}
            </button>
          </div>
          {can('posts:write') && (
            <Button
              onClick={() => {
                if (!socialAccountId && accountsQuery.data?.accounts[0]) {
                  setSocialAccountId(accountsQuery.data.accounts[0].id);
                }
                setComposerOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              {t('posts.createBtn')}
            </Button>
          )}
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-3.5 flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-[#716E67] absolute start-3 top-2.5" />
            <Input
              className="ps-9"
              placeholder={t('posts.searchPlaceholder')}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <SelectNative
            className="sm:w-44"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            aria-label={t('posts.filterStatusAria')}
          >
            <option value="">{t('posts.allStatuses')}</option>
            {POST_STATUSES.map((s) => (
              <option key={s} value={s}>
                {tEnum('statuses', s)}
              </option>
            ))}
          </SelectNative>
          <SelectNative
            className="sm:w-44"
            value={platformFilter}
            onChange={(e) => {
              setPlatformFilter(e.target.value);
              setPage(1);
            }}
            aria-label={t('posts.filterPlatformAria')}
          >
            <option value="">{t('posts.allPlatforms')}</option>
            {SOCIAL_PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {PLATFORM_META[p]?.label ?? p}
              </option>
            ))}
          </SelectNative>
        </CardContent>
      </Card>

      {postsQuery.isLoading && (
        <div className="space-y-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      )}

      {postsQuery.isError && (
        <ErrorBanner
          message={
            postsQuery.error instanceof Error ? postsQuery.error.message : t('posts.loadError')
          }
          onRetry={() => postsQuery.refetch()}
        />
      )}

      {postsQuery.data && postsQuery.data.posts.length === 0 && (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title={t('posts.emptyTitle')}
          description={t('posts.emptyDesc')}
        />
      )}

      {postsQuery.data && postsQuery.data.posts.length > 0 && viewMode === 'calendar' && (
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#141413]">{t('posts.calendarTitle')}</h2>
              <p className="text-xs text-[#66635C]">{t('posts.calendarDesc')}</p>
            </div>
            <Badge variant="outline" className="font-mono text-[10px]">
              {t('posts.postsCount', { count: postsQuery.data.posts.length })}
            </Badge>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {postsQuery.data.posts.map((post) => {
              const meta = PLATFORM_META[post.platform] ?? PLATFORM_META.twitter;
              return (
                <div
                  key={post.id}
                  className="rounded-md border border-[#E5E2DC] bg-[#FAF9F6] p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <Badge className={meta.badgeClass}>{meta.label}</Badge>
                    <Badge
                      variant={statusBadgeVariant(post.status)}
                      className="font-mono text-[9.5px]"
                    >
                      {tEnum('statuses', post.status)}
                    </Badge>
                  </div>
                  <p className="text-[13px] font-semibold text-[#141413] line-clamp-2">
                    {post.title}
                  </p>
                  <p className="font-mono text-[11px] text-[#66635C] flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    {formatDateTime(post.publishedAt || post.scheduledFor || post.createdAt)}
                  </p>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {postsQuery.data && postsQuery.data.posts.length > 0 && viewMode === 'table' && (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('posts.colPost')}</TableHead>
                <TableHead>{t('posts.colChannel')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('posts.colSchedule')}</TableHead>
                <TableHead>{t('posts.colMetrics')}</TableHead>
                <TableHead className="text-end">{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {postsQuery.data.posts.map((post) => {
                const meta = PLATFORM_META[post.platform] ?? PLATFORM_META.twitter;
                return (
                  <TableRow key={post.id}>
                    <TableCell className="max-w-md">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-[#141413]">{post.title}</span>
                        {post.aiGenerated && (
                          <Badge variant="default" className="text-[10px] font-mono">
                            <Bot className="h-2.5 w-2.5" /> MCP
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-[#66635C] line-clamp-2 mt-0.5 leading-relaxed">
                        {post.content}
                      </p>
                    </TableCell>
                    <TableCell>
                      <Badge className={meta.badgeClass}>{meta.label}</Badge>
                      <p className="text-[11px] font-mono text-[#66635C] mt-1">
                        {post.socialAccountHandle}
                      </p>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={statusBadgeVariant(post.status)}
                        className="font-mono text-[10px]"
                      >
                        {tEnum('statuses', post.status)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-[#57554F] tabular-nums whitespace-nowrap">
                      <div className="flex items-center gap-1.5 font-mono text-[11px]">
                        <Calendar className="h-3.5 w-3.5 text-[#8C8A82] shrink-0" />
                        {formatDateTime(post.publishedAt || post.scheduledFor || post.createdAt)}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs font-mono text-[#57554F] tabular-nums whitespace-nowrap">
                      {post.metrics.impressions > 0
                        ? t('posts.metricsSummary', {
                            impressions: post.metrics.impressions.toLocaleString(),
                            likes: post.metrics.likes,
                          })
                        : '—'}
                    </TableCell>
                    <TableCell className="text-end">
                      <div className="flex justify-end gap-1.5">
                        {can('posts:publish') && post.status !== 'PUBLISHED' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => publishNowMutation.mutate(post.id)}
                          >
                            <Send className="h-3 w-3" />
                            {t('common.publish')}
                          </Button>
                        )}
                        {can('posts:delete') && (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 text-[#716E67] hover:text-[#B91C1C]"
                            onClick={() => deleteMutation.mutate(post.id)}
                            aria-label={t('posts.deleteAria', { title: post.title })}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>

          {postsQuery.data.pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-[#EFECE6] bg-[#FAF9F6] px-4 py-3 text-xs text-[#57554F] tabular-nums">
              <span>
                {t('posts.pagination', {
                  page: postsQuery.data.pagination.page,
                  totalPages: postsQuery.data.pagination.totalPages,
                  total: postsQuery.data.pagination.total,
                })}
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  {t('common.previous')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= postsQuery.data.pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  {t('common.next')}
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Composer Dialog */}
      <Dialog open={composerOpen} onOpenChange={setComposerOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('posts.composerTitle')}</DialogTitle>
            <DialogDescription>{t('posts.composerDesc')}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="post-account">{t('posts.socialAccountLabel')}</Label>
                <SelectNative
                  id="post-account"
                  value={selectedAccount?.id ?? ''}
                  onChange={(e) => setSocialAccountId(e.target.value)}
                >
                  {(accountsQuery.data?.accounts ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {PLATFORM_META[a.platform]?.label} — {a.handle}
                    </option>
                  ))}
                </SelectNative>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="post-status">{t('posts.actionLabel')}</Label>
                <SelectNative
                  id="post-status"
                  value={status}
                  onChange={(e) =>
                    setStatus(e.target.value as 'DRAFT' | 'SCHEDULED' | 'PUBLISHED')
                  }
                >
                  <option value="DRAFT">{t('posts.saveDraftOpt')}</option>
                  <option value="SCHEDULED">{t('posts.scheduleOpt')}</option>
                  {can('posts:publish') && (
                    <option value="PUBLISHED">{t('posts.publishNowOpt')}</option>
                  )}
                </SelectNative>
              </div>
            </div>

            {can('ai:invoke') && (
              <div className="rounded-md border border-[#E5E2DC] bg-[#FAF9F6] p-3 space-y-2">
                <Label htmlFor="post-brief">{t('posts.briefLabel')}</Label>
                <div className="flex gap-2">
                  <Input
                    id="post-brief"
                    placeholder={t('posts.briefPlaceholder')}
                    value={brief}
                    onChange={(e) => setBrief(e.target.value)}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={brief.trim().length < 5 || generateDraftMutation.isPending}
                    onClick={() => generateDraftMutation.mutate()}
                  >
                    <Cpu className="h-3.5 w-3.5 text-[#0F5C4D]" />
                    {generateDraftMutation.isPending
                      ? t('common.generating')
                      : t('posts.generateBtn')}
                  </Button>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="post-title">{t('posts.campaignTitleLabel')}</Label>
              <Input
                id="post-title"
                required
                placeholder={t('posts.campaignTitlePlaceholder')}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="post-content">{t('posts.contentLabel')}</Label>
                <span className="text-[11px] font-mono text-[#716E67] tabular-nums">
                  {content.length} / {charLimit}
                </span>
              </div>
              <Textarea
                id="post-content"
                required
                rows={4}
                placeholder={t('posts.contentPlaceholder')}
                value={content}
                onChange={(e) => setContent(e.target.value)}
              />
              <div className="h-1 w-full rounded-full bg-[#EFECE6] overflow-hidden">
                <div
                  className={
                    content.length > charLimit
                      ? 'h-full bg-[#B91C1C] transition-all'
                      : 'h-full bg-[#0F5C4D] transition-all'
                  }
                  style={{ width: `${charRatio}%` }}
                />
              </div>
              {can('ai:invoke') && (
                <div className="flex justify-end pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={content.trim().length < 5 || suggestMutation.isPending}
                    onClick={() => suggestMutation.mutate()}
                  >
                    <Cpu className="h-3.5 w-3.5 text-[#0F5C4D]" />
                    {suggestMutation.isPending
                      ? t('posts.analyzingSafely')
                      : t('posts.aiSuggestBtn')}
                  </Button>
                </div>
              )}
            </div>

            {aiSuggestions && (
              <div className="rounded-md border border-[#B8DBD0] bg-[#EAF3F0]/70 p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#0B463B]">
                    {t('posts.mcpAnalysisTitle', { score: aiSuggestions.readabilityScore })}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 bg-white"
                    onClick={() => setContent(aiSuggestions.improvedDraft)}
                  >
                    {t('posts.applyDraft')}
                  </Button>
                </div>
                <ul className="list-disc ps-4 space-y-1 text-[#1B4A3E]">
                  {aiSuggestions.recommendations.map((rec, idx) => (
                    <li key={idx}>{rec}</li>
                  ))}
                </ul>
              </div>
            )}

            {content.trim().length > 0 && (
              <div className="rounded-md border border-[#E5E2DC] bg-[#FAF9F6] p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#716E67]">
                    {t('posts.livePreviewLabel', {
                      platform: PLATFORM_META[selectedAccount?.platform ?? 'linkedin']?.label ?? '',
                    })}
                  </span>
                  <span className="font-mono text-[11px] text-[#57554F]">
                    {selectedAccount?.handle ?? '@workspace'}
                  </span>
                </div>
                <p className="text-xs font-semibold text-[#141413]">
                  {title || t('posts.untitledPost')}
                </p>
                <p className="text-xs text-[#3B3A36] whitespace-pre-wrap leading-relaxed">
                  {content}
                </p>
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-3">
              {status === 'SCHEDULED' && (
                <div className="space-y-1.5">
                  <Label htmlFor="post-schedule">{t('posts.scheduleTimeLabel')}</Label>
                  <Input
                    id="post-schedule"
                    type="datetime-local"
                    required
                    value={scheduledFor}
                    onChange={(e) => setScheduledFor(e.target.value)}
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="post-tags">{t('posts.tagsLabel')}</Label>
                <Input
                  id="post-tags"
                  value={tagsStr}
                  onChange={(e) => setTagsStr(e.target.value)}
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setComposerOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={createMutation.isPending || !selectedAccount}>
                {createMutation.isPending ? t('common.saving') : t('posts.savePostBtn')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
