'use client';

import React from 'react';
import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown, Globe, Moon, Sun } from 'lucide-react';
import { LOCALES, type Locale } from '@/lib/i18n';
import { usePreferences } from '@/components/providers';
import { cn } from '@/lib/utils';

export function PreferencesControls({ className }: { className?: string }) {
  const { theme, toggleTheme, locale, setLocale, t } = usePreferences();

  return (
    <div className={cn('inline-flex items-center gap-1.5', className)}>
      <SelectPrimitive.Root value={locale} onValueChange={(v) => setLocale(v as Locale)}>
        <SelectPrimitive.Trigger
          aria-label={t('shell.language')}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#DCD8CF] bg-white px-2.5 font-mono text-[11px] font-medium text-[#141413] shadow-card transition-colors hover:border-[#C2BDB2] hover:bg-[#FAF9F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4D] dark:border-[#2D302E] dark:bg-[#171817] dark:text-[#F5F4F0]"
        >
          <Globe className="h-3.5 w-3.5 text-[#0F5C4D] dark:text-[#34D399]" />
          <SelectPrimitive.Value />
          <ChevronDown className="h-3 w-3 text-[#716E67]" />
        </SelectPrimitive.Trigger>
        <SelectPrimitive.Portal>
          <SelectPrimitive.Content
            position="popper"
            align="end"
            sideOffset={4}
            className="z-50 min-w-[124px] overflow-hidden rounded-md border border-[#DCD8CF] bg-white p-1 text-[#141413] shadow-elevated dark:border-[#282B29] dark:bg-[#171817] dark:text-[#F5F4F0]"
          >
            <SelectPrimitive.Viewport>
              {LOCALES.map((loc) => (
                <SelectPrimitive.Item
                  key={loc.code}
                  value={loc.code}
                  className="relative flex cursor-pointer select-none items-center justify-between rounded-[4px] py-1.5 ps-7 pe-2.5 text-xs outline-none transition-colors focus:bg-[#EAF3F0] focus:text-[#0B463B] dark:focus:bg-[#1B2B25] dark:focus:text-[#5EEAD4]"
                >
                  <span className="absolute start-2 flex h-3.5 w-3.5 items-center justify-center">
                    <SelectPrimitive.ItemIndicator>
                      <Check className="h-3.5 w-3.5 text-[#0F5C4D] dark:text-[#34D399]" />
                    </SelectPrimitive.ItemIndicator>
                  </span>
                  <SelectPrimitive.ItemText>{loc.label}</SelectPrimitive.ItemText>
                  <span className="text-[11px] text-[#716E67]">{loc.nativeLabel}</span>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.Viewport>
          </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>

      <button
        type="button"
        onClick={toggleTheme}
        aria-label={t('shell.themeToggle')}
        title={theme === 'dark' ? t('common.switchToLight') : t('common.switchToDark')}
        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#DCD8CF] bg-white text-[#4B4944] shadow-card transition-colors hover:bg-[#F5F4F0] hover:text-[#141413] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4D] dark:border-[#2D302E] dark:bg-[#171817] dark:text-[#C8C6BE]"
      >
        {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}
