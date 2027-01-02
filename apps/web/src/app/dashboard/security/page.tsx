'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CheckCircle2,
  Download,
  KeyRound,
  Lock,
  Monitor,
  Plus,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/use-session';
import { CHART_COLORS, formatDate, formatDateTime } from '@/lib/utils';
import { usePreferences, useToast } from '@/components/providers';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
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
  EmptyState,
  ErrorBanner,
  LoadingCards,
  PermissionNotice,
} from '@/components/ui/feedback';

interface SecurityOverviewResponse {
  summary: {
    successfulLogins24h: number;
    failedLogins24h: number;
    openSecurityAlerts: number;
    activeSessionsCount: number;
    activeApiKeyCount: number;
    totalApiUsage: number;
    mcpInvocationsCount: number;
    mcpBlockedCount: number;
    auditChainIntegrity: {
      valid: boolean;
      checkedCount: number;
      brokenAtSequence: number | null;
      reason?: string;
    };
  };
  authActivitySeries: Array<{ date: string; success: number; failed: number }>;
  authActivity: Array<{
    id: string;
    actorEmail: string;
    action: string;
    outcome: string;
    ipAddress: string;
    userAgent: string;
    createdAt: string;
  }>;
  failedLogins: Array<{
    id: string;
    actorEmail: string;
    action: string;
    ipAddress: string;
    userAgent: string;
    createdAt: string;
  }>;
  suspiciousActivity: Array<{
    id: string;
    type: string;
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED' | 'FALSE_POSITIVE';
    actorEmail: string;
    ipAddress: string;
    summary: string;
    createdAt: string;
  }>;
  permissionChanges: Array<{
    id: string;
    actorEmail: string;
    action: string;
    outcome: string;
    metadata: Record<string, unknown>;
    createdAt: string;
  }>;
  activeSessions: Array<{
    id: string;
    userName: string;
    userEmail: string;
    role: string;
    authMethod: string;
    ipAddress: string;
    userAgent: string;
    isCurrent: boolean;
    lastActivityAt: string;
    expiresAt: string;
  }>;
  apiKeyInventory: Array<{
    id: string;
    name: string;
    prefix: string;
    lastFour: string;
    keyType: string;
    scopes: string[];
    status: string;
    usageCount: number;
    lastUsedAt: string | null;
    expiresAt: string;
  }>;
  mcpActivity: Array<{
    id: string;
    toolName: string;
    actorEmail: string;
    outcome: string;
    redactionCount: number;
    injectionRiskScore: number;
    durationMs: number;
    resultSummary: string;
    createdAt: string;
  }>;
  auditHistory: Array<{
    id: string;
    sequence: number;
    actorEmail: string;
    actorType: string;
    action: string;
    resourceType: string;
    outcome: string;
    severity: string;
    ipAddress: string;
    entryHash: string;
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

export default function SecurityCenterPage() {
  const { session, can } = useSession();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t, tEnum } = usePreferences();
  const [auditSearch, setAuditSearch] = useState('');
  const [whName, setWhName] = useState('');
  const [whUrl, setWhUrl] = useState('');
  const [createdWhSecret, setCreatedWhSecret] = useState<string | null>(null);

  const canReadSecurity = can('security:read');

  const { data, isLoading, isError, error, refetch } = useQuery<SecurityOverviewResponse>({
    queryKey: ['security-overview', session?.activeOrganization.id],
    queryFn: () => apiFetch('/api/v1/security/overview'),
    enabled: Boolean(session && canReadSecurity),
  });

  const webhooksQuery = useQuery<{
    webhooks: Array<{
      id: string;
      name: string;
      url: string;
      events: string[];
      active: boolean;
      lastDeliveredAt: string | null;
      lastStatusCode: number | null;
    }>;
  }>({
    queryKey: ['security-webhooks', session?.activeOrganization.id],
    queryFn: () => apiFetch('/api/v1/security/webhooks'),
    enabled: Boolean(session && canReadSecurity),
  });

  const createWebhookMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ signingSecret: string }>('/api/v1/security/webhooks', {
        method: 'POST',
        json: { name: whName.trim(), url: whUrl.trim(), events: ['CRITICAL', 'HIGH'] },
      }),
    onSuccess: (res) => {
      setCreatedWhSecret(res.signingSecret);
      setWhName('');
      setWhUrl('');
      queryClient.invalidateQueries({ queryKey: ['security-webhooks'] });
      toast({ title: t('security.toastWebhookAdded'), variant: 'success' });
    },
    onError: (err: Error) => {
      toast({ title: t('security.toastWebhookRejected'), description: err.message, variant: 'error' });
    },
  });

  const deleteWebhookMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/security/webhooks/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['security-webhooks'] });
      toast({ title: t('security.toastWebhookRemoved'), variant: 'default' });
    },
  });

  const testWebhookMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ delivered: boolean; statusCode: number }>(`/api/v1/security/webhooks/${id}/test`, {
        method: 'POST',
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['security-webhooks'] });
      toast({
        title: res.delivered
          ? t('security.toastWebhookDelivered', { code: res.statusCode })
          : t('security.toastWebhookFailed', { code: res.statusCode }),
        variant: res.delivered ? 'success' : 'error',
      });
    },
  });

  const resolveEventMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACKNOWLEDGED' | 'RESOLVED' }) =>
      apiFetch(`/api/v1/security/events/${id}`, { method: 'PATCH', json: { status } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['security-overview'] });
      toast({ title: t('security.toastAlertUpdated'), variant: 'success' });
    },
  });

  const revokeSessionMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['security-overview'] });
      toast({ title: t('security.toastSessionTerminated'), variant: 'success' });
    },
  });

  const revokeKeyMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/api-keys/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['security-overview'] });
      toast({ title: t('security.toastKeyRevoked'), variant: 'success' });
    },
  });

  const verifyChainMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ integrity: { valid: boolean; checkedCount: number; reason?: string } }>(
        '/api/v1/security/audit-logs?verify=true&limit=10'
      ),
    onSuccess: (res) => {
      toast({
        title: res.integrity.valid
          ? t('security.toastChainVerified', { count: res.integrity.checkedCount })
          : t('security.toastChainWarning'),
        description: res.integrity.valid
          ? t('security.toastChainVerifiedDesc')
          : res.integrity.reason,
        variant: res.integrity.valid ? 'success' : 'error',
      });
    },
  });

  if (session && !canReadSecurity) {
    return (
      <div className="space-y-6">
        <div className="pb-3 border-b border-[#E5E2DC]">
          <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#716E67]">
            {t('security.eyebrowRestricted')}
          </p>
          <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.025em] text-[#141413] mt-0.5">
            {t('security.title')}
          </h1>
        </div>
        <PermissionNotice requiredRole={t('common.adminOrOrgOwner')} />
      </div>
    );
  }

  const filteredAudit = (data?.auditHistory ?? []).filter(
    (row) =>
      !auditSearch.trim() ||
      row.action.toLowerCase().includes(auditSearch.toLowerCase()) ||
      row.actorEmail.toLowerCase().includes(auditSearch.toLowerCase()) ||
      row.resourceType.toLowerCase().includes(auditSearch.toLowerCase())
  );

  const severityVariant = (sev: string) => {
    if (sev === 'CRITICAL' || sev === 'HIGH') return 'destructive';
    if (sev === 'MEDIUM') return 'warning';
    return 'secondary';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 pb-3 border-b border-[#E5E2DC]">
        <div>
          <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#716E67]">
            {t('security.eyebrow')}
          </p>
          <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.025em] text-[#141413] mt-0.5">
            {t('security.title')}
          </h1>
          <p className="text-[13px] text-[#66635C] mt-0.5">{t('security.subtitle')}</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => verifyChainMutation.mutate()}
          disabled={verifyChainMutation.isPending}
        >
          <ShieldCheck className="h-4 w-4 text-[#0F5C4D]" />
          {verifyChainMutation.isPending ? t('security.verifyingChain') : t('security.verifyChain')}
        </Button>
      </div>

      {isLoading && <LoadingCards count={4} />}
      {isError && (
        <ErrorBanner
          message={error instanceof Error ? error.message : t('security.loadError')}
          onRetry={() => refetch()}
        />
      )}

      {data && (
        <>
          {/* Summary KPI Row */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#66635C]">
                  {t('security.kpiAlerts')}
                </span>
                <ShieldAlert className="h-4 w-4 text-[#B91C1C]" />
              </CardHeader>
              <CardContent>
                <div className="text-[28px] font-semibold tracking-[-0.02em] text-[#141413] tabular-nums leading-none">
                  {data.summary.openSecurityAlerts}
                </div>
                <p className="text-xs text-[#66635C] mt-2 tabular-nums">
                  {t('security.kpiAlertsSub', { count: data.summary.mcpBlockedCount })}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#66635C]">
                  {t('security.kpiFailedLogins')}
                </span>
                <Lock className="h-4 w-4 text-[#B45309]" />
              </CardHeader>
              <CardContent>
                <div className="text-[28px] font-semibold tracking-[-0.02em] text-[#141413] tabular-nums leading-none">
                  {data.summary.failedLogins24h}
                </div>
                <p className="text-xs text-[#126645] font-medium mt-2 tabular-nums">
                  {t('security.kpiFailedLoginsSub', { count: data.summary.successfulLogins24h })}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#66635C]">
                  {t('security.kpiSessionsKeys')}
                </span>
                <KeyRound className="h-4 w-4 text-[#0F5C4D]" />
              </CardHeader>
              <CardContent>
                <div className="text-[28px] font-semibold tracking-[-0.02em] text-[#141413] tabular-nums leading-none">
                  {data.summary.activeSessionsCount} / {data.summary.activeApiKeyCount}
                </div>
                <p className="text-xs text-[#66635C] mt-2 tabular-nums">
                  {t('security.kpiSessionsKeysSub', {
                    calls: data.summary.totalApiUsage.toLocaleString(),
                  })}
                </p>
              </CardContent>
            </Card>

            <Card
              className={
                data.summary.auditChainIntegrity.valid
                  ? 'border-[#BCE5D1] bg-[#F4FAF7]'
                  : 'border-[#F0C7C7] bg-[#FDF4F4]'
              }
            >
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#57554F]">
                  {t('security.kpiAuditChain')}
                </span>
                <CheckCircle2
                  className={
                    data.summary.auditChainIntegrity.valid
                      ? 'h-4 w-4 text-[#0F5C4D]'
                      : 'h-4 w-4 text-[#B91C1C]'
                  }
                />
              </CardHeader>
              <CardContent>
                <div
                  className={
                    data.summary.auditChainIntegrity.valid
                      ? 'font-mono text-[26px] font-semibold tracking-[-0.02em] text-[#0B463B] leading-none'
                      : 'font-mono text-[26px] font-semibold tracking-[-0.02em] text-[#9E1F1F] leading-none'
                  }
                >
                  {data.summary.auditChainIntegrity.valid
                    ? t('security.intact')
                    : t('security.broken')}
                </div>
                <p className="text-xs text-[#57554F] mt-2 tabular-nums">
                  {t('security.kpiAuditChainSub', {
                    count: data.summary.auditChainIntegrity.checkedCount,
                  })}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Auth Activity Chart */}
          <Card>
            <CardHeader className="border-b border-[#EFECE6] pb-4">
              <CardTitle>{t('security.authChartTitle')}</CardTitle>
              <CardDescription>{t('security.authChartDesc')}</CardDescription>
            </CardHeader>
            <CardContent className="pt-5">
              <div className="h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.authActivitySeries}>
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
                      allowDecimals={false}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: CHART_COLORS.axis }}
                    />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar
                      dataKey="success"
                      fill={CHART_COLORS.primary}
                      name={t('security.successfulAuth')}
                      animationDuration={300}
                      radius={[3, 3, 0, 0]}
                    />
                    <Bar
                      dataKey="failed"
                      fill={CHART_COLORS.danger}
                      name={t('security.failedBlocked')}
                      animationDuration={300}
                      radius={[3, 3, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          {/* Security Telemetry Tabs */}
          <Tabs defaultValue="suspicious">
            <TabsList>
              <TabsTrigger value="suspicious">
                {t('security.tabSuspicious', { count: data.suspiciousActivity.length })}
              </TabsTrigger>
              <TabsTrigger value="auth">
                {t('security.tabAuth', { count: data.authActivity.length })}
              </TabsTrigger>
              <TabsTrigger value="sessions">
                {t('security.tabSessions', { count: data.activeSessions.length })}
              </TabsTrigger>
              <TabsTrigger value="apikeys">
                {t('security.tabApiKeys', { count: data.apiKeyInventory.length })}
              </TabsTrigger>
              <TabsTrigger value="permissions">{t('security.tabPermissions')}</TabsTrigger>
              <TabsTrigger value="mcp">
                {t('security.tabMcp', { count: data.mcpActivity.length })}
              </TabsTrigger>
              <TabsTrigger value="audit">{t('security.tabAudit')}</TabsTrigger>
              <TabsTrigger value="webhooks">
                {t('security.tabWebhooks', { count: webhooksQuery.data?.webhooks.length ?? 0 })}
              </TabsTrigger>
            </TabsList>

            {/* 1. Suspicious Activity */}
            <TabsContent value="suspicious">
              <Card className="overflow-hidden">
                <CardContent className="p-0">
                  {data.suspiciousActivity.length === 0 ? (
                    <div className="p-6">
                      <EmptyState
                        title={t('security.emptySuspiciousTitle')}
                        description={t('security.emptySuspiciousDesc')}
                      />
                    </div>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t('security.colEventType')}</TableHead>
                          <TableHead>{t('security.colSeverity')}</TableHead>
                          <TableHead>{t('common.summary')}</TableHead>
                          <TableHead>{t('security.colActorIp')}</TableHead>
                          <TableHead>{t('common.status')}</TableHead>
                          <TableHead className="text-end">{t('common.action')}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.suspiciousActivity.map((ev) => (
                          <TableRow key={ev.id}>
                            <TableCell className="font-mono text-xs font-semibold text-[#141413]">
                              {ev.type}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={severityVariant(ev.severity)}
                                className="font-mono text-[10px]"
                              >
                                {tEnum('severities', ev.severity)}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs max-w-md text-[#3B3A36]">
                              {ev.summary}
                            </TableCell>
                            <TableCell className="text-xs font-mono text-[#66635C]">
                              <p className="text-[#141413]">{ev.actorEmail}</p>
                              <p>{ev.ipAddress}</p>
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={ev.status === 'OPEN' ? 'warning' : 'success'}
                                className="font-mono text-[10px]"
                              >
                                {tEnum('statuses', ev.status)}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-end">
                              {ev.status === 'OPEN' && can('security:manage') && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    resolveEventMutation.mutate({ id: ev.id, status: 'RESOLVED' })
                                  }
                                >
                                  {t('common.resolve')}
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* 2. Auth & Failed Logins */}
            <TabsContent value="auth">
              <Card className="overflow-hidden">
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('security.colEvent')}</TableHead>
                        <TableHead>{t('security.colActor')}</TableHead>
                        <TableHead>{t('security.colOutcome')}</TableHead>
                        <TableHead>{t('security.colIpAddress')}</TableHead>
                        <TableHead>{t('security.colTimestamp')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.authActivity.map((a) => (
                        <TableRow key={a.id}>
                          <TableCell className="font-mono text-xs font-medium text-[#141413]">
                            {a.action}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[#3B3A36]">
                            {a.actorEmail}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={a.outcome === 'SUCCESS' ? 'success' : 'destructive'}
                              className="font-mono text-[10px]"
                            >
                              {tEnum('outcomes', a.outcome)}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[#66635C]">
                            {a.ipAddress}
                          </TableCell>
                          <TableCell className="font-mono text-[11px] text-[#716E67] tabular-nums">
                            {formatDateTime(a.createdAt)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </TabsContent>

            {/* 3. Active Sessions */}
            <TabsContent value="sessions">
              <Card className="overflow-hidden">
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('security.colUser')}</TableHead>
                        <TableHead>{t('security.colAuthMethod')}</TableHead>
                        <TableHead>{t('security.colIpClient')}</TableHead>
                        <TableHead>{t('security.colLastActive')}</TableHead>
                        <TableHead className="text-end">{t('common.action')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.activeSessions.map((s) => (
                        <TableRow key={s.id}>
                          <TableCell>
                            <p className="font-medium text-[#141413]">
                              {s.userName}{' '}
                              {s.isCurrent && (
                                <Badge variant="success" className="ms-1 text-[10px]">
                                  {t('common.current')}
                                </Badge>
                              )}
                            </p>
                            <p className="text-xs font-mono text-[#66635C]">
                              {s.userEmail} ({tEnum('roles', s.role)})
                            </p>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="font-mono uppercase text-[10px]">
                              {tEnum('authMethods', s.authMethod)}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-[#66635C] max-w-xs truncate">
                            <div className="flex items-center gap-1.5 font-mono text-[#141413]">
                              <Monitor className="h-3.5 w-3.5 shrink-0 text-[#716E67]" />
                              {s.ipAddress}
                            </div>
                            <p className="truncate text-[11px]">{s.userAgent}</p>
                          </TableCell>
                          <TableCell className="font-mono text-[11px] text-[#716E67] tabular-nums">
                            {formatDateTime(s.lastActivityAt)}
                          </TableCell>
                          <TableCell className="text-end">
                            {!s.isCurrent && can('sessions:revoke') && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => revokeSessionMutation.mutate(s.id)}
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
            </TabsContent>

            {/* 4. API Keys & Usage */}
            <TabsContent value="apikeys">
              <Card className="overflow-hidden">
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('security.colKey')}</TableHead>
                        <TableHead>{t('developers.colScopes')}</TableHead>
                        <TableHead>{t('security.colApiCalls')}</TableHead>
                        <TableHead>{t('common.status')}</TableHead>
                        <TableHead>{t('developers.colExpires')}</TableHead>
                        <TableHead className="text-end">{t('common.action')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.apiKeyInventory.map((k) => (
                        <TableRow key={k.id}>
                          <TableCell>
                            <p className="font-medium text-[#141413]">{k.name}</p>
                            <p className="font-mono text-xs text-[#66635C]">
                              {k.prefix}••••{k.lastFour}
                            </p>
                          </TableCell>
                          <TableCell className="font-mono text-[11px] text-[#57554F]">
                            {k.scopes.join(', ')}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums">
                            {k.usageCount}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={k.status === 'ACTIVE' ? 'success' : 'destructive'}
                              className="font-mono text-[10px]"
                            >
                              {tEnum('statuses', k.status)}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[#66635C] tabular-nums">
                            {formatDate(k.expiresAt)}
                          </TableCell>
                          <TableCell className="text-end">
                            {k.status === 'ACTIVE' && can('api_keys:revoke') && (
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 text-[#716E67] hover:text-[#B91C1C]"
                                onClick={() => revokeKeyMutation.mutate(k.id)}
                                aria-label={t('developers.revokeAria', { name: k.name })}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </TabsContent>

            {/* 5. Permission Changes */}
            <TabsContent value="permissions">
              <Card className="overflow-hidden">
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('common.action')}</TableHead>
                        <TableHead>{t('security.colActor')}</TableHead>
                        <TableHead>{t('security.colDetails')}</TableHead>
                        <TableHead>{t('common.time')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.permissionChanges.map((p) => (
                        <TableRow key={p.id}>
                          <TableCell className="font-mono text-xs font-medium text-[#141413]">
                            {p.action}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[#3B3A36]">
                            {p.actorEmail}
                          </TableCell>
                          <TableCell className="font-mono text-[11px] text-[#57554F] max-w-md truncate">
                            {JSON.stringify(p.metadata)}
                          </TableCell>
                          <TableCell className="font-mono text-[11px] text-[#716E67] tabular-nums">
                            {formatDateTime(p.createdAt)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </TabsContent>

            {/* 6. MCP Tool Activity */}
            <TabsContent value="mcp">
              <Card className="overflow-hidden">
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('aiAgents.colTool')}</TableHead>
                        <TableHead>{t('security.colOutcome')}</TableHead>
                        <TableHead>{t('security.colActor')}</TableHead>
                        <TableHead>{t('security.colRiskRedactions')}</TableHead>
                        <TableHead>{t('common.summary')}</TableHead>
                        <TableHead>{t('common.time')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.mcpActivity.map((m) => (
                        <TableRow key={m.id}>
                          <TableCell className="font-mono text-xs font-semibold text-[#141413]">
                            {m.toolName}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                m.outcome === 'ALLOWED'
                                  ? 'success'
                                  : m.outcome === 'PENDING_APPROVAL'
                                    ? 'warning'
                                    : 'destructive'
                              }
                              className="font-mono text-[10px]"
                            >
                              {tEnum('outcomes', m.outcome)}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[#3B3A36]">
                            {m.actorEmail}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums">
                            {t('security.riskRedactionsCell', {
                              risk: m.injectionRiskScore,
                              redactions: m.redactionCount,
                            })}
                          </TableCell>
                          <TableCell className="text-xs text-[#57554F] max-w-xs truncate">
                            {m.resultSummary}
                          </TableCell>
                          <TableCell className="font-mono text-[11px] text-[#716E67] tabular-nums">
                            {formatDateTime(m.createdAt)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </TabsContent>

            {/* 7. Immutable Audit History */}
            <TabsContent value="audit" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative max-w-sm flex-1">
                  <Search className="h-4 w-4 text-[#716E67] absolute start-3 top-2.5" />
                  <Input
                    className="ps-9"
                    placeholder={t('security.auditFilterPlaceholder')}
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                  />
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" asChild>
                    <a
                      href="/api/v1/security/audit-logs?limit=50&format=json"
                      download="socialguard-audit-chain.json"
                    >
                      <Download className="h-3.5 w-3.5" /> {t('security.exportJson')}
                    </a>
                  </Button>
                  <Button variant="outline" size="sm" asChild>
                    <a
                      href="/api/v1/security/audit-logs?limit=50&format=csv"
                      download="socialguard-audit-chain.csv"
                    >
                      <Download className="h-3.5 w-3.5" /> {t('security.exportCsv')}
                    </a>
                  </Button>
                </div>
              </div>
              <Card className="overflow-hidden">
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>#</TableHead>
                        <TableHead>{t('common.action')}</TableHead>
                        <TableHead>{t('security.colActor')}</TableHead>
                        <TableHead>{t('security.colOutcome')}</TableHead>
                        <TableHead>{t('security.colChainHash')}</TableHead>
                        <TableHead>{t('common.time')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredAudit.map((row) => (
                        <TableRow key={row.id}>
                          <TableCell className="font-mono text-xs text-[#716E67] tabular-nums">
                            {row.sequence}
                          </TableCell>
                          <TableCell className="font-mono text-xs font-medium text-[#141413]">
                            {row.action}
                          </TableCell>
                          <TableCell className="text-xs font-mono text-[#57554F]">
                            {row.actorEmail}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                row.outcome === 'SUCCESS'
                                  ? 'success'
                                  : row.outcome === 'DENIED'
                                    ? 'destructive'
                                    : 'warning'
                              }
                              className="font-mono text-[10px]"
                            >
                              {tEnum('outcomes', row.outcome)}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-mono text-[11px] text-[#66635C]">
                            {row.entryHash.slice(0, 18)}…
                          </TableCell>
                          <TableCell className="font-mono text-[11px] text-[#716E67] tabular-nums">
                            {formatDateTime(row.createdAt)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </TabsContent>

            {/* 8. Signed Outbound SIEM Webhooks */}
            <TabsContent value="webhooks" className="space-y-4">
              {createdWhSecret && (
                <div className="rounded-md border border-[#BCE5D1] bg-[#ECF8F2] p-3.5 text-xs space-y-1">
                  <p className="font-semibold text-[#126645]">
                    {t('security.webhookSecretBanner')}
                  </p>
                  <code className="block font-mono text-[#141413] break-all">{createdWhSecret}</code>
                </div>
              )}

              {can('security:manage') && (
                <Card>
                  <CardContent className="p-4">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        createWebhookMutation.mutate();
                      }}
                      className="flex flex-col sm:flex-row gap-2.5"
                    >
                      <Input
                        placeholder={t('security.webhookNamePlaceholder')}
                        value={whName}
                        onChange={(e) => setWhName(e.target.value)}
                        required
                        className="sm:w-56"
                      />
                      <Input
                        placeholder={t('security.webhookUrlPlaceholder')}
                        value={whUrl}
                        onChange={(e) => setWhUrl(e.target.value)}
                        required
                        type="url"
                        className="flex-1 font-mono text-xs"
                      />
                      <Button type="submit" disabled={createWebhookMutation.isPending}>
                        <Plus className="h-3.5 w-3.5" /> {t('security.addWebhookBtn')}
                      </Button>
                    </form>
                  </CardContent>
                </Card>
              )}

              <Card className="overflow-hidden">
                <CardContent className="p-0">
                  {(webhooksQuery.data?.webhooks.length ?? 0) === 0 ? (
                    <div className="p-6">
                      <EmptyState
                        title={t('security.emptyWebhooksTitle')}
                        description={t('security.emptyWebhooksDesc')}
                      />
                    </div>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t('common.name')}</TableHead>
                          <TableHead>{t('security.colHttpsEndpoint')}</TableHead>
                          <TableHead>{t('security.colLastDelivery')}</TableHead>
                          <TableHead className="text-end">{t('common.actions')}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(webhooksQuery.data?.webhooks ?? []).map((w) => (
                          <TableRow key={w.id}>
                            <TableCell className="font-medium text-[#141413]">{w.name}</TableCell>
                            <TableCell className="font-mono text-xs text-[#57554F]">
                              {w.url}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-[#66635C]">
                              {w.lastDeliveredAt
                                ? t('security.httpDelivery', {
                                    code: w.lastStatusCode ?? 0,
                                    time: formatDateTime(w.lastDeliveredAt),
                                  })
                                : t('common.never')}
                            </TableCell>
                            <TableCell className="text-end">
                              {can('security:manage') && (
                                <div className="flex justify-end gap-1.5">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => testWebhookMutation.mutate(w.id)}
                                  >
                                    <Send className="h-3 w-3" /> {t('common.test')}
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-8 w-8 text-[#716E67] hover:text-[#B91C1C]"
                                    onClick={() => deleteWebhookMutation.mutate(w.id)}
                                    aria-label={t('security.deleteWebhookAria', { name: w.name })}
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
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}
