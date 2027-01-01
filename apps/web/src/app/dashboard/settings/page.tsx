'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Cpu, KeyRound, Lock, Monitor, Save, ShieldCheck, Trash2 } from 'lucide-react';
import { DEFAULT_LLM_MODELS, type LlmProvider } from '@socialguard/shared';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/use-session';
import { formatDateTime } from '@/lib/utils';
import { useToast } from '@/components/providers';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input, Label } from '@/components/ui/input';
import { SelectNative, Switch } from '@/components/ui/controls';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface MySessionsResponse {
  sessions: Array<{
    id: string;
    authMethod: string;
    ipAddress: string;
    userAgent: string;
    isCurrent: boolean;
    lastActivityAt: string;
  }>;
}

interface AiProviderStatusResponse {
  configured: boolean;
  config: {
    provider: LlmProvider;
    model: string;
    keyPrefix: string;
    keyLastFour: string;
    updatedAt: string;
  } | null;
  quota?: { usedToday: number; dailyLimit: number };
}

interface MfaStatusResponse {
  mfaEnabled: boolean;
  recoveryCodesRemaining: number;
}

export default function SettingsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { session, can } = useSession();

  const [orgNameDraft, setOrgNameDraft] = useState<string | null>(null);
  const [requireAiApprovalDraft, setRequireAiApprovalDraft] = useState<boolean | null>(null);
  const [maxKeyDaysDraft, setMaxKeyDaysDraft] = useState<number | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState('');

  const [byokProvider, setByokProvider] = useState<LlmProvider>('gemini');
  const [byokModel, setByokModel] = useState<string>(DEFAULT_LLM_MODELS.gemini);
  const [byokApiKey, setByokApiKey] = useState('');

  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  const orgName = orgNameDraft ?? session?.activeOrganization.name ?? '';
  const requireAiApproval =
    requireAiApprovalDraft ??
    session?.activeOrganization.securitySettings.requireHumanApprovalForAiDrafts ??
    true;
  const maxKeyDays =
    maxKeyDaysDraft ??
    session?.activeOrganization.securitySettings.maxApiKeyLifetimeDays ??
    90;

  const sessionsQuery = useQuery<MySessionsResponse>({
    queryKey: ['my-sessions'],
    queryFn: () => apiFetch('/api/v1/sessions?scope=self'),
    enabled: Boolean(session),
  });

  const aiProviderQuery = useQuery<AiProviderStatusResponse>({
    queryKey: ['ai-provider', session?.activeOrganization.id],
    queryFn: () => apiFetch('/api/v1/ai/provider'),
    enabled: Boolean(session),
  });

  const mfaQuery = useQuery<MfaStatusResponse>({
    queryKey: ['mfa-status'],
    queryFn: () => apiFetch('/api/auth/mfa/status'),
    enabled: Boolean(session),
  });

  const testByokMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ ok: boolean; latencyMs?: number; error?: string }>('/api/v1/ai/provider/test', {
        method: 'POST',
        json: {
          provider: byokProvider,
          model: byokModel.trim() || DEFAULT_LLM_MODELS[byokProvider],
          apiKey: byokApiKey.trim(),
        },
      }),
    onSuccess: (res) => {
      toast({
        title: `Connection verified (${res.latencyMs ?? 0}ms)`,
        description: `${byokProvider} responded cleanly.`,
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      toast({ title: 'Connection test failed', description: err.message, variant: 'error' });
    },
  });

  const mfaSetupMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ secret: string; otpauthUri: string }>('/api/auth/mfa/setup', { method: 'POST' }),
    onSuccess: (res) => {
      setMfaSetup(res);
      setRecoveryCodes(null);
    },
    onError: (err: Error) => {
      toast({ title: 'MFA setup failed', description: err.message, variant: 'error' });
    },
  });

  const mfaEnableMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ mfaEnabled: boolean; recoveryCodes: string[] }>('/api/auth/mfa/enable', {
        method: 'POST',
        json: { code: mfaCode.trim() },
      }),
    onSuccess: (res) => {
      setMfaSetup(null);
      setMfaCode('');
      setRecoveryCodes(res.recoveryCodes);
      queryClient.invalidateQueries({ queryKey: ['mfa-status'] });
      toast({ title: 'TOTP MFA enabled', variant: 'success' });
    },
    onError: (err: Error) => {
      toast({ title: 'Verification failed', description: err.message, variant: 'error' });
    },
  });

  const mfaDisableMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/auth/mfa/disable', { method: 'POST', json: { code: mfaCode.trim() } }),
    onSuccess: () => {
      setMfaCode('');
      setRecoveryCodes(null);
      queryClient.invalidateQueries({ queryKey: ['mfa-status'] });
      toast({ title: 'TOTP MFA disabled', variant: 'default' });
    },
    onError: (err: Error) => {
      toast({ title: 'Could not disable MFA', description: err.message, variant: 'error' });
    },
  });

  const saveByokMutation = useMutation({
    mutationFn: () =>
      apiFetch<AiProviderStatusResponse>('/api/v1/ai/provider', {
        method: 'PUT',
        json: {
          provider: byokProvider,
          model: byokModel.trim() || DEFAULT_LLM_MODELS[byokProvider],
          apiKey: byokApiKey.trim(),
        },
      }),
    onSuccess: () => {
      setByokApiKey('');
      queryClient.invalidateQueries({ queryKey: ['ai-provider'] });
      toast({
        title: 'AI provider key saved',
        description: 'Encrypted at rest via AES-256-GCM and scoped to this organization.',
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      toast({ title: 'Could not save AI key', description: err.message, variant: 'error' });
    },
  });

  const removeByokMutation = useMutation({
    mutationFn: () => apiFetch('/api/v1/ai/provider', { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ai-provider'] });
      toast({ title: 'BYOK provider key removed', variant: 'default' });
    },
    onError: (err: Error) => {
      toast({ title: 'Removal failed', description: err.message, variant: 'error' });
    },
  });

  const updateOrgMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/organizations/current', {
        method: 'PATCH',
        json: {
          name: orgName,
          securitySettings: {
            requireHumanApprovalForAiDrafts: requireAiApproval,
            maxApiKeyLifetimeDays: Number(maxKeyDays),
          },
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['auth-session'] });
      toast({ title: 'Organization security policy updated', variant: 'success' });
    },
    onError: (err: Error) => {
      toast({ title: 'Update failed', description: err.message, variant: 'error' });
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/auth/change-password', {
        method: 'POST',
        json: { currentPassword, newPassword },
      }),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      queryClient.invalidateQueries({ queryKey: ['my-sessions'] });
      toast({
        title: 'Password changed',
        description: 'All other active sessions have been revoked.',
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      toast({ title: 'Password update failed', description: err.message, variant: 'error' });
    },
  });

  const revokeSessionMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my-sessions'] });
      toast({ title: 'Session revoked', variant: 'default' });
    },
  });

  const deleteOrgMutation = useMutation({
    mutationFn: () => apiFetch('/api/v1/organizations/current', { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.clear();
      toast({ title: 'Organization deleted permanently', variant: 'default' });
      router.push('/login');
    },
    onError: (err: Error) => {
      toast({ title: 'Delete failed', description: err.message, variant: 'error' });
    },
  });

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="pb-3 border-b border-[#E5E2DC]">
        <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#716E67]">
          Workspace Governance
        </p>
        <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.025em] text-[#141413] mt-0.5">
          Settings
        </h1>
        <p className="text-[13px] text-[#66635C] mt-0.5">
          Manage organization security policies, personal credentials, and active browser sessions.
        </p>
      </div>

      {/* Organization Security Policies */}
      <Card>
        <CardHeader className="border-b border-[#EFECE6] pb-4">
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#0F5C4D]" />
            Organization Security Policy
          </CardTitle>
          <CardDescription>
            Editable by Administrators and Organization Owners. Changes are recorded in the audit
            chain.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-5 space-y-5">
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="settings-org-name">Organization Name</Label>
              <Input
                id="settings-org-name"
                value={orgName}
                onChange={(e) => setOrgNameDraft(e.target.value)}
                disabled={!can('org:update')}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="settings-max-days">Max API Key Lifetime (Days)</Label>
              <Input
                id="settings-max-days"
                type="number"
                min={7}
                max={365}
                value={maxKeyDays}
                onChange={(e) => setMaxKeyDaysDraft(Number(e.target.value))}
                disabled={!can('org:update')}
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-md border border-[#E5E2DC] bg-[#FAF9F6] p-4">
            <div>
              <p className="text-[13px] font-medium text-[#141413]">
                Require Human Approval for AI Draft Posts
              </p>
              <p className="text-xs text-[#66635C] mt-0.5 leading-relaxed">
                When enabled, MCP <code className="font-mono">create_draft_post</code> calls are
                queued for Admin/Owner review before creating records.
              </p>
            </div>
            <Switch
              checked={requireAiApproval}
              onCheckedChange={setRequireAiApprovalDraft}
              disabled={!can('org:update')}
              aria-label="Require human approval for AI drafts"
            />
          </div>

          {can('org:update') && (
            <Button
              onClick={() => updateOrgMutation.mutate()}
              disabled={updateOrgMutation.isPending}
            >
              <Save className="h-4 w-4" />
              {updateOrgMutation.isPending ? 'Saving...' : 'Save Security Policy'}
            </Button>
          )}
        </CardContent>
      </Card>

      {/* AI Provider (BYOK — Bring Your Own Key) */}
      <Card>
        <CardHeader className="border-b border-[#EFECE6] pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-[#0F5C4D]" />
                AI Provider (BYOK — Bring Your Own Key)
              </CardTitle>
              <CardDescription>
                Connect your organization&apos;s Gemini, OpenAI, or Anthropic API key to power
                live AI post suggestions. Keys are AES-256-GCM encrypted and never returned to
                browsers.
              </CardDescription>
            </div>
            <Badge
              variant={aiProviderQuery.data?.configured ? 'success' : 'secondary'}
              className="font-mono text-[10px]"
            >
              {aiProviderQuery.data?.configured
                ? `ACTIVE · ${aiProviderQuery.data.config?.provider.toUpperCase()}`
                : 'LOCAL HEURISTIC'}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="pt-5 space-y-4">
          {aiProviderQuery.data?.configured && aiProviderQuery.data.config && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#BCE5D1] bg-[#ECF8F2] px-4 py-3 text-xs">
              <div className="space-y-0.5">
                <p className="font-semibold text-[#126645]">
                  Encrypted Key Stored ({aiProviderQuery.data.config.provider} ·{' '}
                  <span className="font-mono">{aiProviderQuery.data.config.model}</span>)
                </p>
                <p className="font-mono text-[11px] text-[#3B6E5C]">
                  Key: {aiProviderQuery.data.config.keyPrefix}••••••••
                  {aiProviderQuery.data.config.keyLastFour} · Updated{' '}
                  {formatDateTime(aiProviderQuery.data.config.updatedAt)}
                </p>
              </div>
              {can('org:update') && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="bg-white"
                  disabled={removeByokMutation.isPending}
                  onClick={() => removeByokMutation.mutate()}
                >
                  <Trash2 className="h-3.5 w-3.5 text-[#B91C1C]" />
                  Remove Key
                </Button>
              )}
            </div>
          )}

          {can('org:update') ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveByokMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="byok-provider">LLM Provider</Label>
                  <SelectNative
                    id="byok-provider"
                    value={byokProvider}
                    onChange={(e) => {
                      const next = e.target.value as LlmProvider;
                      setByokProvider(next);
                      setByokModel(DEFAULT_LLM_MODELS[next]);
                    }}
                  >
                    <option value="gemini">Google Gemini</option>
                    <option value="openai">OpenAI</option>
                    <option value="anthropic">Anthropic Claude</option>
                  </SelectNative>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="byok-model">Model</Label>
                  <Input
                    id="byok-model"
                    value={byokModel}
                    onChange={(e) => setByokModel(e.target.value)}
                    placeholder={DEFAULT_LLM_MODELS[byokProvider]}
                    className="font-mono text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="byok-api-key">Provider API Key</Label>
                <Input
                  id="byok-api-key"
                  type="password"
                  required
                  minLength={10}
                  value={byokApiKey}
                  onChange={(e) => setByokApiKey(e.target.value)}
                  placeholder={
                    byokProvider === 'gemini'
                      ? 'AIzaSy...'
                      : byokProvider === 'openai'
                        ? 'sk-...'
                        : 'sk-ant-...'
                  }
                  className="font-mono text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="submit"
                  disabled={saveByokMutation.isPending || byokApiKey.trim().length < 10}
                >
                  <Save className="h-4 w-4" />
                  {saveByokMutation.isPending
                    ? 'Encrypting & Saving...'
                    : aiProviderQuery.data?.configured
                      ? 'Replace Encrypted API Key'
                      : 'Save Encrypted API Key'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={testByokMutation.isPending || byokApiKey.trim().length < 10}
                  onClick={() => testByokMutation.mutate()}
                >
                  <CheckCircle2 className="h-4 w-4 text-[#0F5C4D]" />
                  {testByokMutation.isPending ? 'Testing...' : 'Test Connection'}
                </Button>
                {aiProviderQuery.data?.quota && (
                  <span className="ml-auto font-mono text-[11px] text-[#66635C] tabular-nums">
                    Daily AI quota: {aiProviderQuery.data.quota.usedToday} /{' '}
                    {aiProviderQuery.data.quota.dailyLimit}
                  </span>
                )}
              </div>
            </form>
          ) : (
            <p className="text-xs text-[#66635C]">
              Administrator or Organization Owner role is required to configure BYOK LLM keys.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Two-Factor Authentication (TOTP MFA) */}
      <Card>
        <CardHeader className="border-b border-[#EFECE6] pb-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-[#0F5C4D]" />
                Two-Factor Authentication (RFC 6238 TOTP)
              </CardTitle>
              <CardDescription>
                Protect your account with an authenticator app and one-time SHA-256 hashed recovery
                codes.
              </CardDescription>
            </div>
            <Badge
              variant={mfaQuery.data?.mfaEnabled ? 'success' : 'secondary'}
              className="font-mono text-[10px]"
            >
              {mfaQuery.data?.mfaEnabled ? 'MFA ENABLED' : 'NOT ENROLLED'}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="pt-5 space-y-4">
          {recoveryCodes && (
            <div className="rounded-md border border-[#BCE5D1] bg-[#ECF8F2] p-4 space-y-2 text-xs">
              <p className="font-semibold text-[#126645]">
                Save these one-time recovery codes now (only SHA-256 hashes are stored):
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 font-mono text-[11px] text-[#141413]">
                {recoveryCodes.map((c) => (
                  <span key={c} className="rounded bg-white border border-[#BCE5D1] px-2 py-1">
                    {c}
                  </span>
                ))}
              </div>
            </div>
          )}

          {!mfaQuery.data?.mfaEnabled ? (
            mfaSetup ? (
              <div className="space-y-3 rounded-md border border-[#E5E2DC] bg-[#FAF9F6] p-4 text-xs">
                <p className="font-medium text-[#141413]">
                  Add this secret to Google Authenticator, 1Password, or Authy:
                </p>
                <code className="block rounded border border-[#E5E2DC] bg-white p-2.5 font-mono text-xs text-[#0F5C4D] break-all">
                  {mfaSetup.secret}
                </code>
                <div className="flex flex-wrap gap-2 items-end">
                  <div className="space-y-1">
                    <Label htmlFor="mfa-code">6-Digit Authenticator Code</Label>
                    <Input
                      id="mfa-code"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="123456"
                      maxLength={6}
                      className="w-40 font-mono"
                    />
                  </div>
                  <Button
                    type="button"
                    disabled={mfaCode.trim().length !== 6 || mfaEnableMutation.isPending}
                    onClick={() => mfaEnableMutation.mutate()}
                  >
                    Verify & Enable MFA
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                disabled={mfaSetupMutation.isPending}
                onClick={() => mfaSetupMutation.mutate()}
              >
                <Lock className="h-3.5 w-3.5 text-[#0F5C4D]" />
                {mfaSetupMutation.isPending ? 'Generating secret...' : 'Set Up Authenticator App'}
              </Button>
            )
          ) : (
            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-1">
                <Label htmlFor="mfa-disable-code">Enter 6-digit TOTP code to disable MFA</Label>
                <Input
                  id="mfa-disable-code"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="123456"
                  maxLength={6}
                  className="w-44 font-mono"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={mfaCode.trim().length !== 6 || mfaDisableMutation.isPending}
                onClick={() => mfaDisableMutation.mutate()}
              >
                Disable MFA
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Change Password */}
      <Card>
        <CardHeader className="border-b border-[#EFECE6] pb-4">
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#0F5C4D]" />
            Change Password
          </CardTitle>
          <CardDescription>
            Updating your password immediately revokes all other sessions and rotates your session
            cookie.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              changePasswordMutation.mutate();
            }}
            className="grid sm:grid-cols-2 gap-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="cur-pw">Current Password</Label>
              <Input
                id="cur-pw"
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-pw">New Strong Password (12+ chars)</Label>
              <Input
                id="new-pw"
                type="password"
                required
                minLength={12}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={changePasswordMutation.isPending}>
                {changePasswordMutation.isPending
                  ? 'Updating...'
                  : 'Update Password & Rotate Sessions'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Personal Active Sessions */}
      <Card className="overflow-hidden">
        <CardHeader className="border-b border-[#EFECE6] pb-4">
          <CardTitle className="flex items-center gap-2">
            <Monitor className="h-4 w-4 text-[#0F5C4D]" />
            Your Active Sessions
          </CardTitle>
          <CardDescription>Database-backed opaque sessions hashed with SHA-256</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Method</TableHead>
                <TableHead>IP & User Agent</TableHead>
                <TableHead>Last Activity</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(sessionsQuery.data?.sessions ?? []).map((s) => (
                <TableRow key={s.id}>
                  <TableCell>
                    <Badge variant="outline" className="font-mono uppercase text-[10px]">
                      {s.authMethod}
                    </Badge>
                    {s.isCurrent && (
                      <Badge variant="success" className="ml-1.5 text-[10px]">
                        Current
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-[#57554F] max-w-sm truncate">
                    <span className="font-mono text-[#141413]">{s.ipAddress}</span> — {s.userAgent}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-[#66635C] tabular-nums">
                    {formatDateTime(s.lastActivityAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    {!s.isCurrent && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => revokeSessionMutation.mutate(s.id)}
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

      {/* Danger Zone (Owner Only) */}
      {can('org:delete') && (
        <Card className="border-[#F0C7C7] bg-[#FDF6F6]">
          <CardHeader className="border-b border-[#F3D2D2] pb-4">
            <CardTitle className="text-[#9E1F1F] flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              Danger Zone — Delete Organization
            </CardTitle>
            <CardDescription className="text-[#9E1F1F]/80">
              Permanently deletes this organization and all tenant-owned posts, accounts, API keys,
              and analytics. Only Organization Owners can perform this action.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5 flex flex-col sm:flex-row gap-3 items-start sm:items-end">
            <div className="space-y-1.5 flex-1 w-full">
              <Label htmlFor="delete-confirm" className="text-[#7F1D1D]">
                Type <strong>{session?.activeOrganization.name}</strong> to confirm
              </Label>
              <Input
                id="delete-confirm"
                value={deleteConfirm}
                onChange={(e) => setDeleteConfirm(e.target.value)}
                placeholder={session?.activeOrganization.name}
                className="bg-white"
              />
            </div>
            <Button
              variant="destructive"
              disabled={
                deleteConfirm !== session?.activeOrganization.name || deleteOrgMutation.isPending
              }
              onClick={() => deleteOrgMutation.mutate()}
            >
              Delete Organization
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
