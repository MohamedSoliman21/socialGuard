'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  connectSocialAccountSchema,
  SOCIAL_PLATFORMS,
  type SocialAccountDTO,
} from '@socialguard/shared';
import type { z } from 'zod';
import {
  CheckCircle2,
  Lock,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Share2,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/use-session';
import { formatDate, formatNumber, PLATFORM_META } from '@/lib/utils';
import { usePreferences, useToast } from '@/components/providers';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input, Label } from '@/components/ui/input';
import { SelectNative } from '@/components/ui/controls';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState, ErrorBanner, LoadingCards } from '@/components/ui/feedback';

type ConnectFormInput = z.input<typeof connectSocialAccountSchema>;
type ConnectFormOutput = z.output<typeof connectSocialAccountSchema>;

export default function SocialAccountsPage() {
  const { session, can } = useSession();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = usePreferences();
  const [connectOpen, setConnectOpen] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery<{ accounts: SocialAccountDTO[] }>({
    queryKey: ['social-accounts', session?.activeOrganization.id],
    queryFn: () => apiFetch('/api/v1/social-accounts'),
    enabled: Boolean(session),
  });

  const form = useForm<ConnectFormInput, unknown, ConnectFormOutput>({
    resolver: zodResolver(connectSocialAccountSchema),
    defaultValues: {
      platform: 'linkedin',
      handle: '',
      displayName: '',
      oauthScopes: ['read', 'write', 'analytics'],
    },
  });

  const connectMutation = useMutation({
    mutationFn: (values: ConnectFormOutput) =>
      apiFetch('/api/v1/social-accounts', { method: 'POST', json: values }),
    onSuccess: () => {
      setConnectOpen(false);
      form.reset();
      queryClient.invalidateQueries({ queryKey: ['social-accounts'] });
      toast({
        title: 'Social account connected',
        description: 'Simulated OAuth tokens encrypted at rest via AES-256-GCM.',
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      toast({ title: 'Connection failed', description: err.message, variant: 'error' });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: { status?: 'CONNECTED' | 'PAUSED'; refreshToken?: boolean };
    }) => apiFetch(`/api/v1/social-accounts/${id}`, { method: 'PATCH', json: payload }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['social-accounts'] });
      toast({ title: 'Account updated', variant: 'success' });
    },
    onError: (err: Error) => {
      toast({ title: 'Update failed', description: err.message, variant: 'error' });
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/social-accounts/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['social-accounts'] });
      toast({ title: 'Social account disconnected', variant: 'default' });
    },
    onError: (err: Error) => {
      toast({ title: 'Disconnect failed', description: err.message, variant: 'error' });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 pb-3 border-b border-[#E5E2DC]">
        <div>
          <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#716E67]">
            {t('accounts.eyebrow')}
          </p>
          <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.025em] text-[#141413] mt-0.5">
            {t('accounts.title')}
          </h1>
          <p className="text-[13px] text-[#66635C] mt-0.5">{t('accounts.subtitle')}</p>
        </div>
        {can('accounts:write') && (
          <Button onClick={() => setConnectOpen(true)}>
            <Plus className="h-4 w-4" />
            {t('accounts.connectBtn')}
          </Button>
        )}
      </div>

      {isLoading && <LoadingCards count={3} />}
      {isError && (
        <ErrorBanner
          message={error instanceof Error ? error.message : 'Failed to load accounts'}
          onRetry={() => refetch()}
        />
      )}

      {data && data.accounts.length === 0 && (
        <EmptyState
          icon={<Share2 className="h-5 w-5" />}
          title="No connected social accounts"
          description="Connect a simulated X, LinkedIn, Instagram, YouTube, or Threads channel to start scheduling posts."
          action={
            can('accounts:write') && (
              <Button onClick={() => setConnectOpen(true)}>Connect First Account</Button>
            )
          }
        />
      )}

      {data && data.accounts.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {data.accounts.map((acc) => {
            const meta = PLATFORM_META[acc.platform] ?? PLATFORM_META.twitter;
            return (
              <Card key={acc.id} className="flex flex-col justify-between">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <Badge className={meta.badgeClass}>{meta.label}</Badge>
                    <Badge
                      variant={
                        acc.status === 'CONNECTED'
                          ? 'success'
                          : acc.status === 'PAUSED'
                            ? 'warning'
                            : 'destructive'
                      }
                      className="font-mono text-[10px]"
                    >
                      {acc.status}
                    </Badge>
                  </div>
                  <CardTitle className="mt-2.5">{acc.displayName}</CardTitle>
                  <CardDescription className="font-mono text-[#57554F]">
                    {acc.handle}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-2 gap-px rounded-md bg-[#E5E2DC] border border-[#E5E2DC] overflow-hidden text-xs">
                    <div className="bg-[#FAF9F6] p-3">
                      <p className="font-mono text-[10px] uppercase tracking-[0.05em] text-[#716E67]">
                        Followers
                      </p>
                      <p className="font-semibold text-sm text-[#141413] mt-0.5 tabular-nums">
                        {formatNumber(acc.followerCount)}
                      </p>
                    </div>
                    <div className="bg-[#FAF9F6] p-3">
                      <p className="font-mono text-[10px] uppercase tracking-[0.05em] text-[#716E67]">
                        Token Expires
                      </p>
                      <p className="font-semibold text-sm text-[#141413] mt-0.5 tabular-nums">
                        {formatDate(acc.tokenExpiresAt)}
                      </p>
                    </div>
                  </div>

                  <div>
                    <p className="text-[11px] font-medium text-[#57554F] mb-1.5 flex items-center gap-1.5">
                      <Lock className="h-3 w-3 text-[#0F5C4D]" />
                      AES-256-GCM Encrypted OAuth Scopes
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {acc.oauthScopes.map((scope) => (
                        <Badge key={scope} variant="outline" className="font-mono text-[10px]">
                          {scope}
                        </Badge>
                      ))}
                    </div>
                  </div>

                  {can('accounts:write') && (
                    <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#EFECE6]">
                      <div className="flex gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            updateMutation.mutate({
                              id: acc.id,
                              payload: { refreshToken: true },
                            })
                          }
                          title="Rotate simulated OAuth token"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Rotate
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            updateMutation.mutate({
                              id: acc.id,
                              payload: {
                                status: acc.status === 'CONNECTED' ? 'PAUSED' : 'CONNECTED',
                              },
                            })
                          }
                        >
                          {acc.status === 'CONNECTED' ? (
                            <>
                              <PauseCircle className="h-3.5 w-3.5" /> Pause
                            </>
                          ) : (
                            <>
                              <PlayCircle className="h-3.5 w-3.5" /> Resume
                            </>
                          )}
                        </Button>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-[#716E67] hover:text-[#B91C1C]"
                        onClick={() => disconnectMutation.mutate(acc.id)}
                        aria-label={`Disconnect ${acc.handle}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Connect Dialog */}
      <Dialog open={connectOpen} onOpenChange={setConnectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Connect Simulated Social Account</DialogTitle>
            <DialogDescription>
              Authorizes a simulated OAuth 2.0 channel inside your organization and encrypts its
              access/refresh tokens with AES-256-GCM.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={form.handleSubmit((vals) => connectMutation.mutate(vals))}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="platform">Platform</Label>
              <SelectNative
                id="platform"
                value={form.watch('platform')}
                onChange={(e) =>
                  form.setValue('platform', e.target.value as ConnectFormOutput['platform'])
                }
              >
                {SOCIAL_PLATFORMS.map((p) => (
                  <option key={p} value={p}>
                    {PLATFORM_META[p]?.label ?? p}
                  </option>
                ))}
              </SelectNative>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="displayName">Account Display Name</Label>
              <Input
                id="displayName"
                placeholder="Acme Cloud Engineering"
                {...form.register('displayName')}
              />
              {form.formState.errors.displayName && (
                <p className="text-xs text-[#B91C1C]">
                  {form.formState.errors.displayName.message}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="handle">Handle</Label>
              <Input id="handle" placeholder="@acmecloud_eng" {...form.register('handle')} />
              {form.formState.errors.handle && (
                <p className="text-xs text-[#B91C1C]">{form.formState.errors.handle.message}</p>
              )}
            </div>
            <div className="rounded-md bg-[#ECF8F2] border border-[#BCE5D1] p-3 text-xs text-[#126645] flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#0F5C4D]" />
              <span>
                Least-privilege simulated OAuth consent: grants{' '}
                <code className="font-mono">read</code>, <code className="font-mono">write</code>,
                and <code className="font-mono">analytics</code> scopes bound exclusively to this
                organization.
              </span>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConnectOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={connectMutation.isPending}>
                {connectMutation.isPending ? 'Connecting...' : 'Authorize & Connect'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
