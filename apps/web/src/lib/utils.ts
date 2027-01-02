import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

function activeIntlLocale(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  return document.documentElement.lang || undefined;
}

export function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString(activeIntlLocale());
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(activeIntlLocale(), {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(activeIntlLocale(), {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function getInitials(name: string | null | undefined): string {
  if (!name) return 'SG';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export const CHART_COLORS = {
  primary: '#0F5C4D',
  secondary: '#C47B2B',
  tertiary: '#3B6E8C',
  danger: '#C23838',
  grid: '#E8E5DE',
  axis: '#716E67',
} as const;

export const PLATFORM_META: Record<
  string,
  { label: string; short: string; badgeClass: string; charLimit: number }
> = {
  twitter: {
    label: 'X / Twitter',
    short: 'X',
    badgeClass: 'bg-[#171817] text-[#F7F6F3] border-[#2C2E2C]',
    charLimit: 280,
  },
  linkedin: {
    label: 'LinkedIn',
    short: 'LI',
    badgeClass: 'bg-[#EEF4F8] text-[#1D4E6F] border-[#CADCE8]',
    charLimit: 3000,
  },
  instagram: {
    label: 'Instagram',
    short: 'IG',
    badgeClass: 'bg-[#F9EFF2] text-[#8E2A4B] border-[#E8C9D4]',
    charLimit: 2200,
  },
  youtube: {
    label: 'YouTube',
    short: 'YT',
    badgeClass: 'bg-[#FDF1F1] text-[#9E1F1F] border-[#F0C7C7]',
    charLimit: 5000,
  },
  threads: {
    label: 'Threads',
    short: 'TH',
    badgeClass: 'bg-[#F1EFEA] text-[#2B2A27] border-[#D9D5CC]',
    charLimit: 500,
  },
};

export const ROLE_META: Record<string, { label: string; badgeClass: string }> = {
  OWNER: {
    label: 'Owner',
    badgeClass: 'bg-[#EAF3F0] text-[#0B463B] border-[#B8DBD0]',
  },
  ADMIN: {
    label: 'Admin',
    badgeClass: 'bg-[#EEF4F8] text-[#1D4E6F] border-[#C6DAE7]',
  },
  EDITOR: {
    label: 'Editor',
    badgeClass: 'bg-[#FEF6E7] text-[#92400E] border-[#F0D39A]',
  },
  VIEWER: {
    label: 'Viewer',
    badgeClass: 'bg-[#F1EFEA] text-[#4B4944] border-[#DDD9D0]',
  },
};
