'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { OAUTH_SCOPES, SCOPE_DESCRIPTIONS, type OAuthScope } from '@socialguard/shared';
import {
  CheckCircle2,
  Code2,
  Copy,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/use-session';
import { formatDate, formatDateTime } from '@/lib/utils';
import { usePreferences, useToast } from '@/components/providers';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input, Label, Textarea } from '@/components/ui/input';
import { SelectNative } from '@/components/ui/controls';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
import { EmptyState, PermissionNotice } from '@/components/ui/feedback';

interface ApiKeyItem {
  id: string;
  name: string;
  prefix: string;
  lastFour: string;
  keyType: 'api' | 'mcp_agent';
  scopes: OAuthScope[];
  status: 'ACTIVE' | 'REVOKED' | 'EXPIRED';
  usageCount: number;
  lastUsedAt: string | null;
  expiresAt: string;
  createdAt: string;
}

interface OAuthClientItem {
  id: string;
  name: string;
  clientId: string;
  redirectUris: string[];
  allowedScopes: OAuthScope[];
  status: 'ACTIVE' | 'REVOKED';
  createdAt: string;
}

const DEFAULT_GQL_QUERY = `query TenantOverview {
  viewer {
    email
    role
    authType
  }
  organization {
    name
    slug
    requireHumanApprovalForAiDrafts
  }
  posts(limit: 5) {
    id
    title
    platform
    status
    metrics {
      impressions
      likes
    }
  }
  analyticsSummary(days: 30) {
    impressions
    engagementRate
  }
}`;

const REST_DOCS = [
  { method: 'GET', path: '/api/v1/posts?limit=20', scope: 'posts:read', descKey: 'developers.restDocs.d1' as const },
  { method: 'POST', path: '/api/v1/posts', scope: 'posts:write', descKey: 'developers.restDocs.d2' as const },
  { method: 'GET', path: '/api/v1/social-accounts', scope: 'accounts:read', descKey: 'developers.restDocs.d3' as const },
  { method: 'GET', path: '/api/v1/analytics?days=30', scope: 'analytics:read', descKey: 'developers.restDocs.d4' as const },
  { method: 'POST', path: '/api/v1/mcp/tools/list_scheduled_posts', scope: 'posts:read', descKey: 'developers.restDocs.d5' as const },
  { method: 'POST', path: '/api/graphql', scope: 'per-resolver', descKey: 'developers.restDocs.d6' as const },
  { method: 'GET', path: '/.well-known/openid-configuration', scope: 'public', descKey: 'developers.restDocs.d7' as const },
];

export default function DevelopersPage() {
  const { session, can } = useSession();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t, tEnum } = usePreferences();

  // API Key creation state
  const [createKeyOpen, setCreateKeyOpen] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [keyType, setKeyType] = useState<'api' | 'mcp_agent'>('api');
  const [expiresInDays, setExpiresInDays] = useState(90);
  const [selectedScopes, setSelectedScopes] = useState<OAuthScope[]>(['posts:read', 'analytics:read']);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);

  // OAuth client creation state
  const [createClientOpen, setCreateClientOpen] = useState(false);
  const [clientName, setClientName] = useState('');
  const [redirectUri, setRedirectUri] = useState('http://localhost:3000/callback');
  const [clientScopes, setClientScopes] = useState<OAuthScope[]>(['openid', 'profile', 'posts:read']);
  const [revealedClientSecret, setRevealedClientSecret] = useState<{
    clientId: string;
    secret: string;
  } | null>(null);

  // Interactive Playground state
  const [restPath, setRestPath] = useState('/api/v1/posts?limit=5');
  const [restResult, setRestResult] = useState<string>('');
  const [gqlQuery, setGqlQuery] = useState(DEFAULT_GQL_QUERY);
  const [gqlResult, setGqlResult] = useState<string>('');

  const canManageKeys = can('api_keys:read');

  const keysQuery = useQuery<{ apiKeys: ApiKeyItem[] }>({
    queryKey: ['api-keys', session?.activeOrganization.id],
    queryFn: () => apiFetch('/api/v1/api-keys'),
    enabled: Boolean(session && canManageKeys),
  });

  const oauthQuery = useQuery<{ clients: OAuthClientItem[] }>({
    queryKey: ['oauth-clients', session?.activeOrganization.id],
    queryFn: () => apiFetch('/api/v1/oauth-clients'),
    enabled: Boolean(session && can('oauth:read')),
  });

  const createKeyMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ plaintextKey: string }>('/api/v1/api-keys', {
        method: 'POST',
        json: { name: keyName, keyType, scopes: selectedScopes, expiresInDays },
      }),
    onSuccess: (res) => {
      setRevealedKey(res.plaintextKey);
      setKeyName('');
      queryClient.invalidateQueries({ queryKey: ['api-keys'] });
      toast({
        title: t('developers.toastKeyCreated'),
        description: t('developers.toastKeyCreatedDesc'),
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      toast({
        title: t('developers.toastKeyCreateFail'),
        description: err.message,
        variant: 'error',
      });
    },
  });

  const rotateKeyMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ plaintextKey: string }>(`/api/v1/api-keys/${id}/rotate`, { method: 'POST' }),
    onSuccess: (res) => {
      setRevealedKey(res.plaintextKey);
      setCreateKeyOpen(true);
      queryClient.invalidateQueries({ queryKey: ['api-keys'] });
      toast({ title: t('developers.toastKeyRotated'), variant: 'success' });
    },
    onError: (err: Error) => {
      toast({ title: t('developers.toastRotateFail'), description: err.message, variant: 'error' });
    },
  });

  const revokeKeyMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/api-keys/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['api-keys'] });
      toast({ title: t('developers.toastKeyRevoked'), variant: 'default' });
    },
  });

  const createOAuthMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ client: OAuthClientItem; clientSecret: string }>('/api/v1/oauth-clients', {
        method: 'POST',
        json: { name: clientName, redirectUris: [redirectUri], allowedScopes: clientScopes },
      }),
    onSuccess: (res) => {
      setRevealedClientSecret({ clientId: res.client.clientId, secret: res.clientSecret });
      setClientName('');
      queryClient.invalidateQueries({ queryKey: ['oauth-clients'] });
      toast({ title: t('developers.toastOauthCreated'), variant: 'success' });
    },
    onError: (err: Error) => {
      toast({ title: t('developers.toastOauthFail'), description: err.message, variant: 'error' });
    },
  });

  const revokeOAuthMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/oauth-clients/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['oauth-clients'] });
      toast({ title: t('developers.toastOauthRevoked'), variant: 'default' });
    },
  });

  const runRestTest = async () => {
    try {
      const res = await apiFetch(restPath);
      setRestResult(JSON.stringify(res, null, 2));
    } catch (err) {
      setRestResult(
        JSON.stringify(
          { error: err instanceof Error ? err.message : t('common.unableToLoad') },
          null,
          2
        )
      );
    }
  };

  const runGraphql = async () => {
    try {
      const res = await apiFetch('/api/graphql', { method: 'POST', json: { query: gqlQuery } });
      setGqlResult(JSON.stringify(res, null, 2));
    } catch (err) {
      setGqlResult(
        JSON.stringify(
          { error: err instanceof Error ? err.message : t('common.unableToLoad') },
          null,
          2
        )
      );
    }
  };

  const toggleScope = (
    scope: OAuthScope,
    list: OAuthScope[],
    setList: (v: OAuthScope[]) => void
  ) => {
    if (list.includes(scope)) {
      if (list.length > 1) setList(list.filter((s) => s !== scope));
    } else {
      setList([...list, scope]);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 pb-3 border-b border-[#E5E2DC]">
        <div>
          <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#716E67]">
            {t('developers.eyebrow')}
          </p>
          <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.025em] text-[#141413] mt-0.5">
            {t('developers.title')}
          </h1>
          <p className="text-[13px] text-[#66635C] mt-0.5">{t('developers.subtitle')}</p>
        </div>
        {can('api_keys:write') && (
          <Button
            onClick={() => {
              setRevealedKey(null);
              setCreateKeyOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            {t('developers.createKeyBtn')}
          </Button>
        )}
      </div>

      <Tabs defaultValue="keys">
        <TabsList>
          <TabsTrigger value="keys">{t('developers.tabKeys')}</TabsTrigger>
          <TabsTrigger value="oauth">{t('developers.tabOauth')}</TabsTrigger>
          <TabsTrigger value="rest">{t('developers.tabRest')}</TabsTrigger>
          <TabsTrigger value="graphql">{t('developers.tabGraphql')}</TabsTrigger>
        </TabsList>

        {/* API Keys Tab */}
        <TabsContent value="keys" className="space-y-4">
          {!canManageKeys ? (
            <PermissionNotice requiredRole={t('common.adminOrOwner')} />
          ) : (
            <Card className="overflow-hidden">
              <CardHeader className="border-b border-[#EFECE6] pb-4">
                <CardTitle>{t('developers.keysCardTitle')}</CardTitle>
                <CardDescription>{t('developers.keysCardDesc')}</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {keysQuery.data?.apiKeys.length === 0 ? (
                  <div className="p-6">
                    <EmptyState
                      icon={<KeyRound className="h-5 w-5" />}
                      title={t('developers.emptyKeysTitle')}
                      description={t('developers.emptyKeysDesc')}
                    />
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('developers.colNameToken')}</TableHead>
                        <TableHead>{t('developers.colType')}</TableHead>
                        <TableHead>{t('developers.colScopes')}</TableHead>
                        <TableHead>{t('common.status')}</TableHead>
                        <TableHead>{t('developers.colUsage')}</TableHead>
                        <TableHead>{t('developers.colExpires')}</TableHead>
                        <TableHead className="text-end">{t('common.actions')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(keysQuery.data?.apiKeys ?? []).map((k) => (
                        <TableRow key={k.id}>
                          <TableCell>
                            <p className="font-semibold text-[#141413]">{k.name}</p>
                            <p className="font-mono text-xs text-[#66635C]">
                              {k.prefix}••••••••{k.lastFour}
                            </p>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={k.keyType === 'mcp_agent' ? 'default' : 'secondary'}
                              className="font-mono text-[10px]"
                            >
                              {k.keyType === 'mcp_agent'
                                ? t('developers.mcpAgent')
                                : t('developers.restGql')}
                            </Badge>
                          </TableCell>
                          <TableCell className="max-w-xs">
                            <div className="flex flex-wrap gap-1">
                              {k.scopes.map((s) => (
                                <Badge key={s} variant="outline" className="font-mono text-[10px]">
                                  {s}
                                </Badge>
                              ))}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                k.status === 'ACTIVE'
                                  ? 'success'
                                  : k.status === 'REVOKED'
                                    ? 'destructive'
                                    : 'warning'
                              }
                              className="font-mono text-[10px]"
                            >
                              {tEnum('statuses', k.status)}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-[#66635C] tabular-nums">
                            <p className="font-mono text-[#141413]">
                              {t('developers.callsCount', { count: k.usageCount })}
                            </p>
                            <p>{formatDateTime(k.lastUsedAt)}</p>
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[#66635C] tabular-nums">
                            {formatDate(k.expiresAt)}
                          </TableCell>
                          <TableCell className="text-end">
                            {k.status === 'ACTIVE' && can('api_keys:write') && (
                              <div className="flex justify-end gap-1">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => rotateKeyMutation.mutate(k.id)}
                                >
                                  <RefreshCw className="h-3 w-3" />
                                  {t('common.rotate')}
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8 text-[#716E67] hover:text-[#B91C1C]"
                                  onClick={() => revokeKeyMutation.mutate(k.id)}
                                  aria-label={t('developers.revokeAria', { name: k.name })}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* OAuth 2.0 / OIDC Tab */}
        <TabsContent value="oauth" className="space-y-4">
          {!can('oauth:read') ? (
            <PermissionNotice requiredRole={t('common.adminOrOwner')} />
          ) : (
            <Card className="overflow-hidden">
              <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#EFECE6] pb-4">
                <div>
                  <CardTitle>{t('developers.oauthCardTitle')}</CardTitle>
                  <CardDescription>{t('developers.oauthCardDesc')}</CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" asChild>
                    <a href="/.well-known/openid-configuration" target="_blank" rel="noreferrer">
                      {t('developers.oidcDiscoveryBtn')}
                    </a>
                  </Button>
                  {can('oauth:write') && (
                    <Button
                      size="sm"
                      onClick={() => {
                        setRevealedClientSecret(null);
                        setCreateClientOpen(true);
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t('developers.registerOauthBtn')}
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('developers.colApplication')}</TableHead>
                      <TableHead>{t('developers.colClientId')}</TableHead>
                      <TableHead>{t('developers.colAllowedScopes')}</TableHead>
                      <TableHead>{t('common.status')}</TableHead>
                      <TableHead className="text-end">{t('common.action')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(oauthQuery.data?.clients ?? []).map((c) => (
                      <TableRow key={c.id}>
                        <TableCell className="font-medium text-[#141413]">{c.name}</TableCell>
                        <TableCell className="font-mono text-xs text-[#3B3A36]">
                          {c.clientId}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            {c.allowedScopes.map((s) => (
                              <Badge key={s} variant="outline" className="font-mono text-[10px]">
                                {s}
                              </Badge>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={c.status === 'ACTIVE' ? 'success' : 'destructive'}
                            className="font-mono text-[10px]"
                          >
                            {tEnum('statuses', c.status)}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-end">
                          {c.status === 'ACTIVE' && can('oauth:write') && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => revokeOAuthMutation.mutate(c.id)}
                            >
                              {t('common.revoke')}
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* REST Docs Tab */}
        <TabsContent value="rest" className="space-y-4">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="border-b border-[#EFECE6] pb-4">
                <CardTitle>{t('developers.restCardTitle')}</CardTitle>
                <CardDescription>{t('developers.restCardDesc')}</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="divide-y divide-[#EFECE6]">
                  {REST_DOCS.map((ep) => (
                    <div
                      key={`${ep.method}-${ep.path}`}
                      className="px-5 py-3 text-xs space-y-1 hover:bg-[#FAF9F6] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-mono min-w-0">
                          <Badge
                            variant={ep.method === 'GET' ? 'success' : 'default'}
                            className="font-mono text-[10px]"
                          >
                            {ep.method}
                          </Badge>
                          <span className="font-semibold text-[#141413] truncate">{ep.path}</span>
                        </div>
                        <Badge variant="outline" className="font-mono text-[10px] shrink-0">
                          {ep.scope}
                        </Badge>
                      </div>
                      <p className="text-[#66635C]">{t(ep.descKey)}</p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b border-[#EFECE6] pb-4">
                <CardTitle>{t('developers.restTesterTitle')}</CardTitle>
                <CardDescription>{t('developers.restTesterDesc')}</CardDescription>
              </CardHeader>
              <CardContent className="pt-4 space-y-3">
                <div className="flex gap-2">
                  <Input
                    value={restPath}
                    onChange={(e) => setRestPath(e.target.value)}
                    className="font-mono text-xs"
                  />
                  <Button onClick={runRestTest}>
                    <Play className="h-3.5 w-3.5" />
                    {t('common.send')}
                  </Button>
                </div>
                <pre className="h-[340px] overflow-auto rounded-md border border-[#262826] bg-[#151615] p-3.5 text-[11px] font-mono text-[#E8E6E0]">
                  {restResult || t('developers.restPlaceholder')}
                </pre>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* GraphQL Explorer Tab */}
        <TabsContent value="graphql" className="space-y-4">
          <div className="rounded-md border border-[#B8DBD0] bg-[#EAF3F0] p-3.5 text-xs text-[#0B463B] flex items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 text-[#0F5C4D] shrink-0" />
            <span>
              <strong>{t('developers.gqlBannerStrong')}</strong> {t('developers.gqlBannerBody')}
            </span>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between border-b border-[#EFECE6] pb-4">
                <div>
                  <CardTitle className="flex items-center gap-1.5">
                    <Code2 className="h-4 w-4 text-[#0F5C4D]" />
                    {t('developers.gqlQueryTitle')}
                  </CardTitle>
                  <CardDescription className="font-mono">POST /api/graphql</CardDescription>
                </div>
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setGqlQuery(
                        `query AliasAbuseTest {\n  a1: viewer { email } a2: viewer { email } a3: viewer { email } a4: viewer { email }\n  a5: viewer { email } a6: viewer { email } a7: viewer { email } a8: viewer { email }\n  a9: viewer { email } a10: viewer { email } a11: viewer { email }\n}`
                      )
                    }
                  >
                    {t('developers.testAliasBtn')}
                  </Button>
                  <Button size="sm" onClick={runGraphql}>
                    <Play className="h-3.5 w-3.5" />
                    {t('developers.executeBtn')}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="pt-4">
                <Textarea
                  rows={16}
                  className="font-mono text-xs"
                  value={gqlQuery}
                  onChange={(e) => setGqlQuery(e.target.value)}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b border-[#EFECE6] pb-4">
                <CardTitle>{t('developers.gqlResponseTitle')}</CardTitle>
                <CardDescription>{t('developers.gqlResponseDesc')}</CardDescription>
              </CardHeader>
              <CardContent className="pt-4">
                <pre className="h-[340px] overflow-auto rounded-md border border-[#262826] bg-[#151615] p-3.5 text-[11px] font-mono text-[#5EEAD4]">
                  {gqlResult || t('developers.gqlPlaceholder')}
                </pre>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* Create API Key Dialog */}
      <Dialog open={createKeyOpen} onOpenChange={setCreateKeyOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {revealedKey
                ? t('developers.keyDialogSaveTitle')
                : t('developers.keyDialogCreateTitle')}
            </DialogTitle>
            <DialogDescription>
              {revealedKey
                ? t('developers.keyDialogSaveDesc')
                : t('developers.keyDialogCreateDesc')}
            </DialogDescription>
          </DialogHeader>

          {revealedKey ? (
            <div className="space-y-4">
              <div className="rounded-md border border-[#BCE5D1] bg-[#ECF8F2] p-4 space-y-2">
                <p className="text-xs font-semibold text-[#126645] flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-[#0F5C4D]" />
                  {t('developers.oneTimeSecret')}
                </p>
                <code className="block break-all rounded bg-white border border-[#BCE5D1] p-2.5 text-xs font-mono text-[#141413]">
                  {revealedKey}
                </code>
              </div>
              <DialogFooter>
                <Button
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard.writeText(revealedKey);
                    toast({ title: t('developers.toastKeyCopied'), variant: 'success' });
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                  {t('developers.copyKey')}
                </Button>
                <Button onClick={() => setCreateKeyOpen(false)}>{t('common.done')}</Button>
              </DialogFooter>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createKeyMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="key-name">{t('developers.keyNameLabel')}</Label>
                  <Input
                    id="key-name"
                    required
                    placeholder={t('developers.keyNamePlaceholder')}
                    value={keyName}
                    onChange={(e) => setKeyName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="key-type">{t('developers.keyTypeLabel')}</Label>
                  <SelectNative
                    id="key-type"
                    value={keyType}
                    onChange={(e) => setKeyType(e.target.value as 'api' | 'mcp_agent')}
                  >
                    <option value="api">{t('developers.keyTypeApi')}</option>
                    <option value="mcp_agent">{t('developers.keyTypeMcp')}</option>
                  </SelectNative>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="key-expiry">{t('developers.keyExpiryLabel')}</Label>
                <Input
                  id="key-expiry"
                  type="number"
                  min={1}
                  max={session?.activeOrganization.securitySettings.maxApiKeyLifetimeDays ?? 365}
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(Number(e.target.value))}
                />
              </div>

              <div className="space-y-2">
                <Label>{t('developers.scopesSelected', { count: selectedScopes.length })}</Label>
                <div className="grid sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto rounded-md border border-[#E5E2DC] p-2.5 bg-[#FAF9F6]">
                  {OAUTH_SCOPES.filter((s) => !['openid', 'profile', 'email'].includes(s)).map(
                    (scope) => {
                      const active = selectedScopes.includes(scope);
                      return (
                        <label
                          key={scope}
                          className="flex items-start gap-2 rounded p-1.5 text-xs hover:bg-white cursor-pointer transition-colors"
                        >
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={() => toggleScope(scope, selectedScopes, setSelectedScopes)}
                            className="mt-0.5 rounded border-[#CFCBC2] accent-[#0F5C4D]"
                          />
                          <span>
                            <span className="font-mono font-medium text-[#141413]">{scope}</span>
                            <span className="block text-[10px] text-[#66635C]">
                              {tEnum('scopes', scope, SCOPE_DESCRIPTIONS[scope])}
                            </span>
                          </span>
                        </label>
                      );
                    }
                  )}
                </div>
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setCreateKeyOpen(false)}>
                  {t('common.cancel')}
                </Button>
                <Button type="submit" disabled={createKeyMutation.isPending}>
                  {createKeyMutation.isPending
                    ? t('common.generating')
                    : t('developers.generateKeyBtn')}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Register OAuth Client Dialog */}
      <Dialog open={createClientOpen} onOpenChange={setCreateClientOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('developers.oauthDialogTitle')}</DialogTitle>
            <DialogDescription>{t('developers.oauthDialogDesc')}</DialogDescription>
          </DialogHeader>
          {revealedClientSecret ? (
            <div className="space-y-3 text-xs">
              <div className="rounded-md border border-[#BCE5D1] bg-[#ECF8F2] p-3.5 space-y-2">
                <p className="font-semibold text-[#126645]">{t('developers.saveOauthCreds')}</p>
                <p className="font-mono break-all text-[#141413]">
                  client_id: {revealedClientSecret.clientId}
                </p>
                <p className="font-mono break-all text-[#141413]">
                  client_secret: {revealedClientSecret.secret}
                </p>
              </div>
              <DialogFooter>
                <Button onClick={() => setCreateClientOpen(false)}>{t('common.done')}</Button>
              </DialogFooter>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createOAuthMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="space-y-1.5">
                <Label htmlFor="oauth-name">{t('developers.appNameLabel')}</Label>
                <Input
                  id="oauth-name"
                  required
                  placeholder={t('developers.appNamePlaceholder')}
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="oauth-redirect">{t('developers.redirectUriLabel')}</Label>
                <Input
                  id="oauth-redirect"
                  required
                  value={redirectUri}
                  onChange={(e) => setRedirectUri(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(['openid', 'profile', 'email', 'posts:read', 'analytics:read'] as OAuthScope[]).map(
                  (s) => (
                    <Badge
                      key={s}
                      variant={clientScopes.includes(s) ? 'default' : 'outline'}
                      className="cursor-pointer font-mono"
                      onClick={() => toggleScope(s, clientScopes, setClientScopes)}
                    >
                      {s}
                    </Badge>
                  )
                )}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setCreateClientOpen(false)}>
                  {t('common.cancel')}
                </Button>
                <Button type="submit" disabled={createOAuthMutation.isPending}>
                  {t('developers.registerAppBtn')}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
