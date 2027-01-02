'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  BarChart3,
  Bot,
  Code2,
  FileText,
  LayoutDashboard,
  Search,
  Settings,
  Share2,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { usePreferences } from '@/components/providers';
import type { TranslationKey } from '@/lib/i18n';

const COMMAND_ITEMS: Array<{
  labelKey: TranslationKey;
  sectionKey: TranslationKey;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  keywords: string;
}> = [
  { labelKey: 'overview.title', sectionKey: 'shell.group.operations', href: '/dashboard', icon: LayoutDashboard, keywords: 'home kpi overview' },
  { labelKey: 'accounts.title', sectionKey: 'shell.group.operations', href: '/dashboard/accounts', icon: Share2, keywords: 'channels oauth twitter linkedin' },
  { labelKey: 'posts.title', sectionKey: 'shell.group.operations', href: '/dashboard/posts', icon: FileText, keywords: 'compose calendar draft publish' },
  { labelKey: 'analytics.title', sectionKey: 'shell.group.operations', href: '/dashboard/analytics', icon: BarChart3, keywords: 'charts impressions csv metrics' },
  { labelKey: 'developers.title', sectionKey: 'shell.group.security', href: '/dashboard/developers', icon: Code2, keywords: 'api keys graphql rest oauth' },
  { labelKey: 'aiAgents.title', sectionKey: 'shell.group.security', href: '/dashboard/ai-agents', icon: Bot, keywords: 'mcp prompt injection approvals' },
  { labelKey: 'security.title', sectionKey: 'shell.group.security', href: '/dashboard/security', icon: ShieldAlert, keywords: 'audit chain webhooks alerts sessions' },
  { labelKey: 'team.title', sectionKey: 'shell.group.workspace', href: '/dashboard/team', icon: Users, keywords: 'rbac members invite roles' },
  { labelKey: 'settings.title', sectionKey: 'shell.group.workspace', href: '/dashboard/settings', icon: Settings, keywords: 'byok gemini openai mfa totp password' },
];

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const router = useRouter();
  const { t } = usePreferences();
  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COMMAND_ITEMS;
    return COMMAND_ITEMS.filter(
      (item) =>
        t(item.labelKey).toLowerCase().includes(q) ||
        t(item.sectionKey).toLowerCase().includes(q) ||
        item.keywords.includes(q)
    );
  }, [query, t]);

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) setQuery('');
      }}
    >
      <DialogContent className="p-0 overflow-hidden max-w-lg gap-0">
        <DialogHeader className="sr-only">
          <DialogTitle>{t('shell.commandTitle')}</DialogTitle>
        </DialogHeader>
        <div className="flex items-center border-b border-[#E5E2DC] px-3.5">
          <Search className="h-4 w-4 text-[#716E67] shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('shell.commandPlaceholder')}
            className="h-11 w-full bg-transparent px-3 text-[13px] text-[#141413] placeholder:text-[#9A968D] focus:outline-none"
          />
          <kbd className="rounded border border-[#DCD8CF] bg-[#F5F4F0] px-1.5 py-0.5 font-mono text-[10px] text-[#66635C]">
            ESC
          </kbd>
        </div>
        <div className="max-h-72 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#716E67]">{t('shell.commandEmpty')}</p>
          ) : (
            filtered.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.href}
                  type="button"
                  onClick={() => {
                    onOpenChange(false);
                    setQuery('');
                    router.push(item.href);
                  }}
                  className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-[13px] text-[#141413] hover:bg-[#EAF3F0] hover:text-[#0B463B] transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 text-[#66635C]" />
                    <span className="font-medium">{t(item.labelKey)}</span>
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#716E67]">
                    {t(item.sectionKey)}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
