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
import { useToast } from '@/components/providers';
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
  { method: 'GET', path: '/api/v1/posts?limit=20', scope: 'posts:read', desc: 'List paginated tenant posts (max limit=50)' },
  { method: 'POST', path: '/api/v1/posts', scope: 'posts:write', desc: 'Create draft, scheduled, or published post' },
  { method: 'GET', path: '/api/v1/social-accounts', scope: 'accounts:read', desc: 'List connected social accounts (tokens omitted)' },
  { method: 'GET', path: '/api/v1/analytics?days=30', scope: 'analytics:read', desc: 'Aggregated engagement analytics & CSV export' },
  { method: 'POST', path: '/api/v1/mcp/tools/list_scheduled_posts', scope: 'posts:read', desc: 'MCP tool endpoint for scheduled posts' },
  { method: 'POST', path: '/api/graphql', scope: 'per-resolver', desc: 'GraphQL API (max depth 5, complexity 150, aliases 10)' },
  { method: 'GET', path: '/.well-known/openid-configuration', scope: 'public', desc: 'OIDC & OAuth 2.0 PKCE discovery metadata' },
];

export default function DevelopersPage() {
  const { session, can } = useSession();
  const queryClient = useQueryClient();
  const { toast } = useToast();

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
        title: 'API key generated',
        description: 'Copy it now — only the SHA-256 hash is stored.',
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      toast({ title: 'Key creation failed', description: err.message, variant: 'error' });
    },
  });

  const rotateKeyMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ plaintextKey: string }>(`/api/v1/api-keys/${id}/rotate`, { method: 'POST' }),
    onSuccess: (res) => {
      setRevealedKey(res.plaintextKey);
      setCreateKeyOpen(true);
      queryClient.invalidateQueries({ queryKey: ['api-keys'] });
      toast({ title: 'Key rotated; previous key revoked immediately', variant: 'success' });
    },
    onError: (err: Error) => {
      toast({ title: 'Rotation failed', description: err.message, variant: 'error' });
    },
  });

  const revokeKeyMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/api-keys/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['api-keys'] });
      toast({ title: 'API key revoked', variant: 'default' });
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
      toast({ title: 'OAuth 2.0 client registered', variant: 'success' });
    },
    onError: (err: Error) => {
      toast({ title: 'Client creation failed', description: err.message, variant: 'error' });
    },
  });

  const revokeOAuthMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/oauth-clients/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['oauth-clients'] });
      toast({ title: 'OAuth client revoked', variant: 'default' });
    },
  });

  const runRestTest = async () => {
    try {
      const res = await apiFetch(restPath);
      setRestResult(JSON.stringify(res, null, 2));
    } catch (err) {
      setRestResult(
        JSON.stringify({ error: err instanceof Error ? err.message : 'Failed' }, null, 2)
      );
    }
  };

  const runGraphql = async () => {
    try {
      const res = await apiFetch('/api/graphql', { method: 'POST', json: { query: gqlQuery } });
      setGqlResult(JSON.stringify(res, null, 2));
    } catch (err) {
      setGqlResult(
        JSON.stringify({ error: err instanceof Error ? err.message : 'Failed' }, null, 2)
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
            Developer Platform · REST / GraphQL / OAuth 2.0
          </p>
          <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.025em] text-[#141413] mt-0.5">
            API & Developers
          </h1>
          <p className="text-[13px] text-[#66635C] mt-0.5">
            Scoped API credentials, OAuth 2.0/OIDC clients, REST API v1 docs, and hardened GraphQL
            explorer.
          </p>
        </div>
        {can('api_keys:write') && (
          <Button
            onClick={() => {
              setRevealedKey(null);
              setCreateKeyOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Create API Key
          </Button>
        )}
      </div>

      <Tabs defaultValue="keys">
        <TabsList>
          <TabsTrigger value="keys">API Credentials</TabsTrigger>
          <TabsTrigger value="oauth">OAuth 2.0 / OIDC Apps</TabsTrigger>
          <TabsTrigger value="rest">REST API Docs</TabsTrigger>
          <TabsTrigger value="graphql">GraphQL Explorer</TabsTrigger>
        </TabsList>

        {/* API Keys Tab */}
        <TabsContent value="keys" className="space-y-4">
          {!canManageKeys ? (
            <PermissionNotice requiredRole="Administrator or Owner" />
          ) : (
            <Card className="overflow-hidden">
              <CardHeader className="border-b border-[#EFECE6] pb-4">
                <CardTitle>Scoped API & MCP Agent Keys</CardTitle>
                <CardDescription>
                  Keys are SHA-256 hashed at rest and strictly intersected with the creator&apos;s
                  active organization role permissions.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {keysQuery.data?.apiKeys.length === 0 ? (
                  <div className="p-6">
                    <EmptyState
                      icon={<KeyRound className="h-5 w-5" />}
                      title="No API keys yet"
                      description="Create a least-privilege API key or MCP agent credential."
                    />
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Name & Token</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Scopes</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Usage / Last Used</TableHead>
                        <TableHead>Expires</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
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
                              {k.keyType === 'mcp_agent' ? 'MCP Agent' : 'REST / GQL'}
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
                              {k.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-[#66635C] tabular-nums">
                            <p className="font-mono text-[#141413]">{k.usageCount} calls</p>
                            <p>{formatDateTime(k.lastUsedAt)}</p>
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[#66635C] tabular-nums">
                            {formatDate(k.expiresAt)}
                          </TableCell>
                          <TableCell className="text-right">
                            {k.status === 'ACTIVE' && can('api_keys:write') && (
                              <div className="flex justify-end gap-1">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => rotateKeyMutation.mutate(k.id)}
                                >
                                  <RefreshCw className="h-3 w-3" />
                                  Rotate
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8 text-[#716E67] hover:text-[#B91C1C]"
                                  onClick={() => revokeKeyMutation.mutate(k.id)}
                                  aria-label={`Revoke ${k.name}`}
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
            <PermissionNotice requiredRole="Administrator or Owner" />
          ) : (
            <Card className="overflow-hidden">
              <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#EFECE6] pb-4">
                <div>
                  <CardTitle>OAuth 2.0 & OIDC Applications</CardTitle>
                  <CardDescription>
                    Enforces PKCE (S256), exact redirect URI allowlisting, single-use auth codes,
                    and rotating refresh tokens with reuse detection.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" asChild>
                    <a href="/.well-known/openid-configuration" target="_blank" rel="noreferrer">
                      OIDC Discovery JSON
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
                      Register OAuth App
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Application</TableHead>
                      <TableHead>Client ID</TableHead>
                      <TableHead>Allowed Scopes</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Action</TableHead>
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
                            {c.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {c.status === 'ACTIVE' && can('oauth:write') && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => revokeOAuthMutation.mutate(c.id)}
                            >
                              Revoke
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
                <CardTitle>REST API v1 Reference</CardTitle>
                <CardDescription>
                  Authenticate via Bearer API key, OAuth JWT, or HttpOnly session + CSRF token.
                </CardDescription>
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
                      <p className="text-[#66635C]">{ep.desc}</p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b border-[#EFECE6] pb-4">
                <CardTitle>Live REST Endpoint Tester</CardTitle>
                <CardDescription>
                  Executes an authenticated GET request inside your current organization context.
                </CardDescription>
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
                    Send
                  </Button>
                </div>
                <pre className="h-[340px] overflow-auto rounded-md border border-[#262826] bg-[#151615] p-3.5 text-[11px] font-mono text-[#E8E6E0]">
                  {restResult || '// Click Send to inspect the live JSON response'}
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
              <strong>GraphQL Security Controls Active:</strong> Max Depth = 5 · Max Complexity =
              150 · Max Aliases = 10 · Max Pagination Limit = 50 · Per-Resolver RBAC & Tenant
              Isolation.
            </span>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between border-b border-[#EFECE6] pb-4">
                <div>
                  <CardTitle className="flex items-center gap-1.5">
                    <Code2 className="h-4 w-4 text-[#0F5C4D]" />
                    GraphQL Query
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
                    Test Alias Limit
                  </Button>
                  <Button size="sm" onClick={runGraphql}>
                    <Play className="h-3.5 w-3.5" />
                    Execute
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
                <CardTitle>GraphQL Response</CardTitle>
                <CardDescription>Sanitized errors with request correlation ID</CardDescription>
              </CardHeader>
              <CardContent className="pt-4">
                <pre className="h-[340px] overflow-auto rounded-md border border-[#262826] bg-[#151615] p-3.5 text-[11px] font-mono text-[#5EEAD4]">
                  {gqlResult || '// Click Execute to run query against /api/graphql'}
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
              {revealedKey ? 'Save Your New Credential' : 'Create Scoped API Key'}
            </DialogTitle>
            <DialogDescription>
              {revealedKey
                ? 'For your security, this secret is displayed once and never retrievable again.'
                : 'Grant only the minimum OAuth scopes required for your integration or MCP AI agent.'}
            </DialogDescription>
          </DialogHeader>

          {revealedKey ? (
            <div className="space-y-4">
              <div className="rounded-md border border-[#BCE5D1] bg-[#ECF8F2] p-4 space-y-2">
                <p className="text-xs font-semibold text-[#126645] flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-[#0F5C4D]" />
                  One-Time Secret Key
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
                    toast({ title: 'API key copied to clipboard', variant: 'success' });
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Key
                </Button>
                <Button onClick={() => setCreateKeyOpen(false)}>Done</Button>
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
                  <Label htmlFor="key-name">Key Name</Label>
                  <Input
                    id="key-name"
                    required
                    placeholder="CI Analytics Sync / MCP Agent"
                    value={keyName}
                    onChange={(e) => setKeyName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="key-type">Credential Type</Label>
                  <SelectNative
                    id="key-type"
                    value={keyType}
                    onChange={(e) => setKeyType(e.target.value as 'api' | 'mcp_agent')}
                  >
                    <option value="api">Standard REST/GraphQL API Key (sg_live_)</option>
                    <option value="mcp_agent">MCP AI Agent Key (sg_agent_)</option>
                  </SelectNative>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="key-expiry">Expiration (Days)</Label>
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
                <Label>Least-Privilege Scopes ({selectedScopes.length} selected)</Label>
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
                              {SCOPE_DESCRIPTIONS[scope]}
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
                  Cancel
                </Button>
                <Button type="submit" disabled={createKeyMutation.isPending}>
                  {createKeyMutation.isPending ? 'Generating...' : 'Generate Key'}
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
            <DialogTitle>Register OAuth 2.0 / OIDC Client</DialogTitle>
            <DialogDescription>
              Issues a client_id and hashed client_secret enforcing PKCE S256.
            </DialogDescription>
          </DialogHeader>
          {revealedClientSecret ? (
            <div className="space-y-3 text-xs">
              <div className="rounded-md border border-[#BCE5D1] bg-[#ECF8F2] p-3.5 space-y-2">
                <p className="font-semibold text-[#126645]">Save OAuth Client Credentials Now</p>
                <p className="font-mono break-all text-[#141413]">
                  client_id: {revealedClientSecret.clientId}
                </p>
                <p className="font-mono break-all text-[#141413]">
                  client_secret: {revealedClientSecret.secret}
                </p>
              </div>
              <DialogFooter>
                <Button onClick={() => setCreateClientOpen(false)}>Done</Button>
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
                <Label htmlFor="oauth-name">App Name</Label>
                <Input
                  id="oauth-name"
                  required
                  placeholder="SocialGuard CLI / Partner App"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="oauth-redirect">Redirect URI (HTTPS or localhost)</Label>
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
                  Cancel
                </Button>
                <Button type="submit" disabled={createOAuthMutation.isPending}>
                  Register App
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
