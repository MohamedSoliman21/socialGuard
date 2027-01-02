'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Bot,
  Check,
  ChevronsUpDown,
  Code2,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  Share2,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/use-session';
import { cn, getInitials, ROLE_META } from '@/lib/utils';
import type { TranslationKey } from '@/lib/i18n';
import { usePreferences, useToast } from '@/components/providers';
import { SocialGuardLogo, SocialGuardMark } from '@/components/brand-logo';
import { CommandPalette } from '@/components/command-palette';
import { PreferencesControls } from '@/components/preferences-controls';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input, Label } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface NavGroup {
  labelKey: TranslationKey;
  items: Array<{
    href: string;
    labelKey: TranslationKey;
    icon: React.ComponentType<{ className?: string }>;
    exact?: boolean;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    labelKey: 'shell.group.operations',
    items: [
      { href: '/dashboard', labelKey: 'shell.nav.overview', icon: LayoutDashboard, exact: true },
      { href: '/dashboard/accounts', labelKey: 'shell.nav.accounts', icon: Share2 },
      { href: '/dashboard/posts', labelKey: 'shell.nav.posts', icon: FileText },
      { href: '/dashboard/analytics', labelKey: 'shell.nav.analytics', icon: BarChart3 },
    ],
  },
  {
    labelKey: 'shell.group.security',
    items: [
      { href: '/dashboard/developers', labelKey: 'shell.nav.developers', icon: Code2 },
      { href: '/dashboard/ai-agents', labelKey: 'shell.nav.aiAgents', icon: Bot },
      { href: '/dashboard/security', labelKey: 'shell.nav.security', icon: ShieldAlert },
    ],
  },
  {
    labelKey: 'shell.group.workspace',
    items: [
      { href: '/dashboard/team', labelKey: 'shell.nav.team', icon: Users },
      { href: '/dashboard/settings', labelKey: 'shell.nav.settings', icon: Settings },
    ],
  },
];

const ROLE_LABEL_KEYS: Record<string, TranslationKey> = {
  OWNER: 'common.roles.OWNER',
  ADMIN: 'common.roles.ADMIN',
  EDITOR: 'common.roles.EDITOR',
  VIEWER: 'common.roles.VIEWER',
};

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = usePreferences();
  const { session, isLoading, isError } = useSession();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);
  const [createOrgOpen, setCreateOrgOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');

  const switchOrgMutation = useMutation({
    mutationFn: (organizationId: string) =>
      apiFetch('/api/v1/organizations/switch', { method: 'POST', json: { organizationId } }),
    onSuccess: async () => {
      setOrgMenuOpen(false);
      await queryClient.invalidateQueries();
      toast({
        title: t('shell.toastOrgSwitched'),
        description: t('shell.toastOrgSwitchedDesc'),
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      toast({ title: t('shell.toastOrgSwitchFail'), description: err.message, variant: 'error' });
    },
  });

  const createOrgMutation = useMutation({
    mutationFn: (name: string) =>
      apiFetch('/api/v1/organizations', { method: 'POST', json: { name } }),
    onSuccess: async () => {
      setCreateOrgOpen(false);
      setNewOrgName('');
      await queryClient.invalidateQueries();
      toast({
        title: t('shell.toastOrgCreated'),
        description: t('shell.toastOrgCreatedDesc'),
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      toast({ title: t('shell.toastOrgCreateFail'), description: err.message, variant: 'error' });
    },
  });

  const logoutMutation = useMutation({
    mutationFn: () => apiFetch('/api/auth/logout', { method: 'POST' }),
    onSettled: () => {
      queryClient.clear();
      router.push('/login');
    },
  });

  if (isError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F6F3] p-6">
        <div className="max-w-md w-full rounded-lg border border-[#E5E2DC] bg-white p-7 text-center shadow-card">
          <div className="mx-auto mb-4 flex justify-center">
            <SocialGuardMark size={40} />
          </div>
          <h2 className="text-lg font-semibold text-[#141413]">{t('shell.sessionExpiredTitle')}</h2>
          <p className="text-xs text-[#66635C] mt-1.5 leading-relaxed">
            {t('shell.sessionExpiredDesc')}
          </p>
          <Button asChild className="mt-5 w-full">
            <Link href="/login">{t('shell.goToSignIn')}</Link>
          </Button>
        </div>
      </div>
    );
  }

  const activeOrg = session?.activeOrganization;
  const activeRoleKey = activeOrg?.role || 'VIEWER';
  const roleInfo = ROLE_META[activeRoleKey] ?? ROLE_META.VIEWER;
  const roleLabel = t(ROLE_LABEL_KEYS[activeRoleKey] ?? 'common.roles.VIEWER');

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#151615] text-[#F5F4F0] border-e border-[#242624]">
      {/* Brand Lockup */}
      <div className="flex h-14 items-center justify-between px-4 border-b border-[#242624]">
        <Link
          href="/dashboard"
          className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399] rounded"
        >
          <SocialGuardLogo variant="dark" markSize={28} showTag tagText="SEC" />
        </Link>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden rounded p-1 text-[#A8A69F] hover:bg-[#232523] hover:text-white"
          aria-label={t('shell.closeNavigation')}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Organization Switcher */}
      <div className="p-3 border-b border-[#242624] relative">
        <button
          type="button"
          onClick={() => setOrgMenuOpen((v) => !v)}
          className="flex w-full items-center justify-between rounded-md border border-[#2A2D2B] bg-[#1C1E1D] px-2.5 py-2 text-start hover:border-[#3A3F3C] hover:bg-[#212422] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]"
          aria-label={t('shell.switchOrganization')}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-[#2E4E44] bg-[#122620] font-mono text-[11px] font-semibold text-[#5EEAD4]">
              {getInitials(activeOrg?.name)}
            </div>
            <div className="min-w-0">
              <p className="truncate text-[12.5px] font-medium text-[#F5F4F0] leading-tight">
                {isLoading ? t('shell.loadingWorkspace') : activeOrg?.name ?? t('shell.workspaceFallback')}
              </p>
              <p className="truncate font-mono text-[10.5px] text-[#8E8C84] mt-0.5">
                {activeOrg?.slug ?? 'multi-tenant'}
              </p>
            </div>
          </div>
          <ChevronsUpDown className="h-3.5 w-3.5 text-[#8E8C84] shrink-0" />
        </button>

        {orgMenuOpen && session && (
          <div className="absolute start-3 end-3 top-[66px] z-30 rounded-md border border-[#2E312F] bg-[#1B1D1C] p-1.5 shadow-elevated">
            <p className="px-2 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-[#8E8C84]">
              {t('shell.organizationsCount', { count: session.organizations.length })}
            </p>
            <div className="max-h-48 overflow-y-auto space-y-0.5">
              {session.organizations.map((org) => (
                <button
                  key={org.id}
                  type="button"
                  onClick={() => {
                    if (org.id !== activeOrg?.id) {
                      switchOrgMutation.mutate(org.id);
                    } else {
                      setOrgMenuOpen(false);
                    }
                  }}
                  className={cn(
                    'flex w-full items-center justify-between rounded px-2 py-1.5 text-xs transition-colors',
                    org.id === activeOrg?.id
                      ? 'bg-[#242927] text-white font-medium'
                      : 'text-[#C8C6BE] hover:bg-[#232624] hover:text-white'
                  )}
                >
                  <span className="truncate">{org.name}</span>
                  <span className="flex items-center gap-1.5 shrink-0 ms-2">
                    <span className="font-mono text-[10px] uppercase text-[#8E8C84]">
                      {t(ROLE_LABEL_KEYS[org.role] ?? 'common.roles.VIEWER')}
                    </span>
                    {org.id === activeOrg?.id && <Check className="h-3.5 w-3.5 text-[#34D399]" />}
                  </span>
                </button>
              ))}
            </div>
            <div className="mt-1 border-t border-[#2A2D2B] pt-1">
              <button
                type="button"
                onClick={() => {
                  setOrgMenuOpen(false);
                  setCreateOrgOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs font-medium text-[#5EEAD4] hover:bg-[#192D26] transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                {t('shell.createOrganization')}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Grouped Navigation */}
      <nav
        className="flex-1 overflow-y-auto px-3 py-4 space-y-5"
        aria-label={t('shell.mainNavigation')}
      >
        {NAV_GROUPS.map((group) => (
          <div key={group.labelKey}>
            <p className="px-2.5 mb-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.09em] text-[#7D7B74]">
              {t(group.labelKey)}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      'relative flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors',
                      active
                        ? 'bg-[#222624] text-[#FFFFFF]'
                        : 'text-[#A8A69F] hover:bg-[#1D1F1E] hover:text-[#F5F4F0]'
                    )}
                  >
                    {active && (
                      <span
                        className="absolute start-0 top-1.5 bottom-1.5 w-[2px] rounded-e bg-[#2DD4A8]"
                        aria-hidden="true"
                      />
                    )}
                    <Icon
                      className={cn(
                        'h-4 w-4 shrink-0',
                        active ? 'text-[#34D399]' : 'text-[#7D7B74]'
                      )}
                    />
                    <span>{t(item.labelKey)}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* User Footer */}
      <div className="border-t border-[#242624] p-3">
        <div className="flex items-center justify-between gap-2 rounded-md border border-[#252826] bg-[#1B1D1C] px-2.5 py-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#262927] border border-[#343835] text-[11px] font-semibold text-[#E5E2DC]">
              {getInitials(session?.user.name)}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-[#F5F4F0]">
                {session?.user.name ?? '...'}
              </p>
              <p className="truncate font-mono text-[10.5px] text-[#8E8C84]">
                {session?.user.email ?? ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-[#8E8C84] hover:bg-[#2A2D2B] hover:text-[#F87171] transition-colors"
            onClick={() => logoutMutation.mutate()}
            title={t('shell.signOut')}
            aria-label={t('shell.signOut')}
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F7F6F3]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:start-0 lg:flex lg:w-64 lg:flex-col z-20">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="fixed inset-0 bg-[#111211]/60 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <div className="fixed inset-y-0 start-0 w-64 z-50">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col lg:ps-64 min-w-0">
        <header className="sticky top-0 z-10 flex h-14 items-center justify-between border-b border-[#E5E2DC] bg-white/95 backdrop-blur px-4 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-md p-1.5 text-[#57554F] hover:bg-[#EFECE6]"
              aria-label={t('shell.openNavigation')}
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2 text-xs text-[#57554F]">
              <span className="inline-flex h-2 w-2 rounded-full bg-[#157F56]" />
              <span className="font-medium text-[#3B3A36]">{t('shell.tenantActive')}</span>
              <span className="text-[#CFCBC2]">/</span>
              <span className="rounded border border-[#E5E2DC] bg-[#F7F6F3] px-1.5 py-0.5 font-mono text-[11px] text-[#3B3A36]">
                {activeOrg?.slug ?? '...'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="hidden md:inline-flex items-center gap-2 rounded-md border border-[#DCD8CF] bg-[#FAF9F6] px-2.5 py-1.5 text-xs text-[#66635C] hover:border-[#C2BDB2] hover:text-[#141413] transition-colors"
              aria-label={t('shell.openCommandPalette')}
            >
              <Search className="h-3.5 w-3.5" />
              <span>{t('shell.quickJump')}</span>
              <kbd className="rounded border border-[#DCD8CF] bg-white px-1 py-0.5 font-mono text-[10px] text-[#716E67]">
                Ctrl K
              </kbd>
            </button>
            <PreferencesControls />
            {activeOrg && (
              <Badge className={cn('border font-medium', roleInfo.badgeClass)}>
                {t('shell.role')}: {roleLabel}
              </Badge>
            )}
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/security">
                <ShieldAlert className="h-3.5 w-3.5 text-[#0F5C4D]" />
                <span className="hidden sm:inline">{t('shell.nav.security')}</span>
              </Link>
            </Button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">{children}</main>
      </div>

      <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />

      {/* Create Organization Dialog */}
      <Dialog open={createOrgOpen} onOpenChange={setCreateOrgOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('shell.createOrgDialogTitle')}</DialogTitle>
            <DialogDescription>{t('shell.createOrgDialogDesc')}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (newOrgName.trim().length >= 2) {
                createOrgMutation.mutate(newOrgName.trim());
              }
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="new-org-name">{t('auth.orgName')}</Label>
              <Input
                id="new-org-name"
                placeholder={t('shell.orgNamePlaceholder')}
                value={newOrgName}
                onChange={(e) => setNewOrgName(e.target.value)}
                required
                minLength={2}
                maxLength={80}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOrgOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={createOrgMutation.isPending}>
                {createOrgMutation.isPending ? t('common.creating') : t('auth.createWorkspaceBtn')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
