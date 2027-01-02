'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ROLE_PERMISSIONS, ROLES, type Role } from '@socialguard/shared';
import { Check, Copy, Mail, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/use-session';
import { formatDate, formatDateTime, getInitials, ROLE_META } from '@/lib/utils';
import { usePreferences, useToast } from '@/components/providers';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input, Label } from '@/components/ui/input';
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
import { ErrorBanner, Skeleton } from '@/components/ui/feedback';

interface MembersResponse {
  members: Array<{
    id: string;
    userId: string;
    name: string;
    email: string;
    role: Role;
    status: string;
    lastLoginAt: string | null;
    joinedAt: string;
  }>;
  invitations: Array<{
    id: string;
    email: string;
    role: Role;
    status: string;
    expiresAt: string;
    createdAt: string;
  }>;
}

const MATRIX_CATEGORIES = [
  { labelKey: 'team.matrix.postsRead' as const, perm: 'posts:read' },
  { labelKey: 'team.matrix.postsWrite' as const, perm: 'posts:write' },
  { labelKey: 'team.matrix.postsPublish' as const, perm: 'posts:publish' },
  { labelKey: 'team.matrix.accountsWrite' as const, perm: 'accounts:write' },
  { labelKey: 'team.matrix.aiInvoke' as const, perm: 'ai:invoke' },
  { labelKey: 'team.matrix.aiApprove' as const, perm: 'ai:approve' },
  { labelKey: 'team.matrix.membersInvite' as const, perm: 'members:invite' },
  { labelKey: 'team.matrix.apiKeysWrite' as const, perm: 'api_keys:write' },
  { labelKey: 'team.matrix.securityRead' as const, perm: 'security:read' },
  { labelKey: 'team.matrix.orgDelete' as const, perm: 'org:delete' },
] as const;

export default function TeamPage() {
  const { session, can } = useSession();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = usePreferences();

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Role>('EDITOR');
  const [createdInviteLink, setCreatedInviteLink] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery<MembersResponse>({
    queryKey: ['members', session?.activeOrganization.id],
    queryFn: () => apiFetch<MembersResponse>('/api/v1/members'),
    enabled: Boolean(session),
  });

  const inviteMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ inviteLink: string }>('/api/v1/invitations', {
        method: 'POST',
        json: { email: inviteEmail, role: inviteRole },
      }),
    onSuccess: (res) => {
      setCreatedInviteLink(res.inviteLink);
      setInviteEmail('');
      queryClient.invalidateQueries({ queryKey: ['members'] });
      toast({
        title: t('team.toastInviteCreated'),
        description: t('team.toastInviteCreatedDesc'),
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      toast({ title: t('team.toastInviteFail'), description: err.message, variant: 'error' });
    },
  });

  const roleMutation = useMutation({
    mutationFn: ({ memberId, role }: { memberId: string; role: Role }) =>
      apiFetch(`/api/v1/members/${memberId}`, { method: 'PATCH', json: { role } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['members'] });
      toast({ title: t('team.toastRoleUpdated'), variant: 'success' });
    },
    onError: (err: Error) => {
      toast({ title: t('team.toastRoleBlocked'), description: err.message, variant: 'error' });
    },
  });

  const removeMutation = useMutation({
    mutationFn: (memberId: string) =>
      apiFetch(`/api/v1/members/${memberId}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['members'] });
      toast({ title: t('team.toastMemberRemoved'), variant: 'default' });
    },
    onError: (err: Error) => {
      toast({ title: t('team.toastRemoveBlocked'), description: err.message, variant: 'error' });
    },
  });

  const revokeInviteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/invitations/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['members'] });
      toast({ title: t('team.toastInviteRevoked'), variant: 'default' });
    },
  });

  const roleLabel = (role: Role) => t(`common.roles.${role}` as const);

  const actorRole = session?.activeOrganization.role;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 pb-3 border-b border-[#E5E2DC]">
        <div>
          <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#716E67]">
            {t('team.eyebrow')}
          </p>
          <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.025em] text-[#141413] mt-0.5">
            {t('team.title')}
          </h1>
          <p className="text-[13px] text-[#66635C] mt-0.5">{t('team.subtitle')}</p>
        </div>
        {can('members:invite') && (
          <Button
            onClick={() => {
              setCreatedInviteLink(null);
              setInviteOpen(true);
            }}
          >
            <UserPlus className="h-4 w-4" />
            {t('team.inviteBtn')}
          </Button>
        )}
      </div>

      {isLoading && <Skeleton className="h-40 w-full" />}
      {isError && (
        <ErrorBanner
          message={error instanceof Error ? error.message : t('team.loadError')}
          onRetry={() => refetch()}
        />
      )}

      {data && (
        <>
          <Card className="overflow-hidden">
            <CardHeader className="border-b border-[#EFECE6] pb-4">
              <CardTitle>{t('team.membersTitle', { count: data.members.length })}</CardTitle>
              <CardDescription>{t('team.membersDesc')}</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('team.colMember')}</TableHead>
                    <TableHead>{t('common.role')}</TableHead>
                    <TableHead>{t('team.colLastLogin')}</TableHead>
                    <TableHead>{t('team.colJoined')}</TableHead>
                    <TableHead className="text-end">{t('common.actions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.members.map((m) => {
                    const isSelf = m.userId === session?.user.id;
                    const canEditTarget =
                      can('members:update_role') &&
                      !isSelf &&
                      !(actorRole === 'ADMIN' && m.role === 'OWNER');
                    return (
                      <TableRow key={m.id}>
                        <TableCell>
                          <div className="flex items-center gap-2.5">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E5E2DC] bg-[#F7F6F3] font-mono text-[11px] font-semibold text-[#3B3A36]">
                              {getInitials(m.name)}
                            </div>
                            <div>
                              <p className="font-medium text-[#141413]">
                                {m.name}{' '}
                                {isSelf && (
                                  <span className="font-mono text-[10.5px] text-[#0F5C4D] font-normal">
                                    {t('common.you')}
                                  </span>
                                )}
                              </p>
                              <p className="text-xs text-[#66635C] font-mono">{m.email}</p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          {canEditTarget ? (
                            <SelectNative
                              className="w-36 h-8 text-xs font-mono"
                              value={m.role}
                              onChange={(e) =>
                                roleMutation.mutate({
                                  memberId: m.id,
                                  role: e.target.value as Role,
                                })
                              }
                            >
                              {ROLES.filter((r) => !(actorRole === 'ADMIN' && r === 'OWNER')).map(
                                (r) => (
                                  <option key={r} value={r}>
                                    {roleLabel(r)}
                                  </option>
                                )
                              )}
                            </SelectNative>
                          ) : (
                            <Badge className={ROLE_META[m.role]?.badgeClass}>
                              {roleLabel(m.role)}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-[#66635C] tabular-nums">
                          {formatDateTime(m.lastLoginAt)}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-[#66635C] tabular-nums">
                          {formatDate(m.joinedAt)}
                        </TableCell>
                        <TableCell className="text-end">
                          {canEditTarget && (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-[#716E67] hover:text-[#B91C1C]"
                              onClick={() => removeMutation.mutate(m.id)}
                              aria-label={t('team.removeAria', { email: m.email })}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {can('members:invite') && data.invitations.length > 0 && (
            <Card className="overflow-hidden">
              <CardHeader className="border-b border-[#EFECE6] pb-4">
                <CardTitle>
                  {t('team.pendingInvitesTitle', { count: data.invitations.length })}
                </CardTitle>
                <CardDescription>{t('team.pendingInvitesDesc')}</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('common.email')}</TableHead>
                      <TableHead>{t('team.colAssignedRole')}</TableHead>
                      <TableHead>{t('team.colExpires')}</TableHead>
                      <TableHead className="text-end">{t('common.action')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.invitations.map((inv) => (
                      <TableRow key={inv.id}>
                        <TableCell className="font-mono text-xs text-[#141413]">
                          {inv.email}
                        </TableCell>
                        <TableCell>
                          <Badge className={ROLE_META[inv.role]?.badgeClass}>
                            {roleLabel(inv.role)}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-[#66635C] tabular-nums">
                          {formatDateTime(inv.expiresAt)}
                        </TableCell>
                        <TableCell className="text-end">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => revokeInviteMutation.mutate(inv.id)}
                          >
                            {t('common.revoke')}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* RBAC Matrix */}
      <Card className="overflow-hidden">
        <CardHeader className="border-b border-[#EFECE6] pb-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#0F5C4D]" />
            <CardTitle>{t('team.matrixTitle')}</CardTitle>
          </div>
          <CardDescription>{t('team.matrixDesc')}</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('team.colCapability')}</TableHead>
                {ROLES.map((r) => (
                  <TableHead key={r} className="text-center font-mono">
                    {roleLabel(r)}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {MATRIX_CATEGORIES.map((row) => (
                <TableRow key={row.perm}>
                  <TableCell className="text-xs font-medium text-[#141413]">
                    {t(row.labelKey)}
                  </TableCell>
                  {ROLES.map((role) => {
                    const allowed = ROLE_PERMISSIONS[role].includes(row.perm);
                    return (
                      <TableCell key={role} className="text-center">
                        {allowed ? (
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-[#BCE5D1] bg-[#ECF8F2] text-[#0F5C4D]">
                            <Check className="h-3 w-3" />
                          </span>
                        ) : (
                          <span className="text-[#CFCBC2]">—</span>
                        )}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Invite Dialog */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('team.inviteDialogTitle')}</DialogTitle>
            <DialogDescription>{t('team.inviteDialogDesc')}</DialogDescription>
          </DialogHeader>

          {createdInviteLink ? (
            <div className="space-y-4">
              <div className="rounded-md border border-[#BCE5D1] bg-[#ECF8F2] p-3.5 text-xs space-y-2">
                <p className="font-semibold text-[#126645]">{t('team.copyInviteNotice')}</p>
                <code className="block break-all rounded bg-white p-2.5 border border-[#BCE5D1] text-[#141413]">
                  {createdInviteLink}
                </code>
              </div>
              <DialogFooter>
                <Button
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard.writeText(createdInviteLink);
                    toast({ title: t('team.toastLinkCopied'), variant: 'success' });
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                  {t('team.copyLinkBtn')}
                </Button>
                <Button onClick={() => setInviteOpen(false)}>{t('common.done')}</Button>
              </DialogFooter>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                inviteMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="space-y-1.5">
                <Label htmlFor="inv-email">{t('team.emailAddressLabel')}</Label>
                <Input
                  id="inv-email"
                  type="email"
                  required
                  placeholder={t('team.emailPlaceholder')}
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="inv-role">{t('common.role')}</Label>
                <SelectNative
                  id="inv-role"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as Role)}
                >
                  {ROLES.filter((r) => !(actorRole === 'ADMIN' && r === 'OWNER')).map((r) => (
                    <option key={r} value={r}>
                      {roleLabel(r)}
                    </option>
                  ))}
                </SelectNative>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>
                  {t('common.cancel')}
                </Button>
                <Button type="submit" disabled={inviteMutation.isPending}>
                  <Mail className="h-4 w-4" />
                  {inviteMutation.isPending ? t('common.generating') : t('team.createInviteBtn')}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
