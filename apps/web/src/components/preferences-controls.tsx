'use client';

import React from 'react';
import { Globe, Moon, Sun } from 'lucide-react';
import { LOCALES, type Locale } from '@/lib/i18n';
import { usePreferences } from '@/components/providers';
import { cn } from '@/lib/utils';

export function PreferencesControls({ className }: { className?: string }) {
  const { theme, toggleTheme, locale, setLocale, t } = usePreferences();

  return (
    <div className={cn('inline-flex items-center gap-1.5', className)}>
      <div className="relative inline-flex items-center">
        <Globe className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-[#716E67]" />
        <select
          value={locale}
          onChange={(e) => setLocale(e.target.value as Locale)}
          aria-label={t('shell.language')}
          className="h-8 rounded-md border border-[#DCD8CF] bg-white pl-7 pr-2 font-mono text-[11px] font-medium text-[#141413] shadow-card transition-colors hover:border-[#C2BDB2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4D]"
        >
          {LOCALES.map((loc) => (
            <option key={loc.code} value={loc.code}>
              {loc.label}
            </option>
          ))}
        </select>
      </div>

      <button
        type="button"
        onClick={toggleTheme}
        aria-label={t('shell.themeToggle')}
        title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#DCD8CF] bg-white text-[#4B4944] shadow-card transition-colors hover:bg-[#F5F4F0] hover:text-[#141413] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4D]"
      >
        {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}
