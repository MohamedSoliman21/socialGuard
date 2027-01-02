'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@radix-ui/react-tooltip';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  getLocaleDir,
  translate,
  translateEnum,
  VALID_LOCALES,
  type EnumCategory,
  type Locale,
  type TranslationKey,
  type TranslationParams,
} from '@/lib/i18n';

interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: 'default' | 'success' | 'error';
}

interface ToastContextValue {
  toast: (t: Omit<ToastItem, 'id'>) => void;
}

type Theme = 'light' | 'dark';

interface PreferencesContextValue {
  theme: Theme;
  setTheme: (t: Theme) => void;
  toggleTheme: () => void;
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (key: TranslationKey, params?: TranslationParams) => string;
  tEnum: (category: EnumCategory, value: string, fallback?: string) => string;
}

const ToastContext = createContext<ToastContextValue>({
  toast: () => undefined,
});

const PreferencesContext = createContext<PreferencesContextValue>({
  theme: 'light',
  setTheme: () => undefined,
  toggleTheme: () => undefined,
  locale: 'en',
  setLocale: () => undefined,
  t: (key, params) => translate('en', key, params),
  tEnum: (category, value, fallback) => translateEnum('en', category, value, fallback),
});

export function useToast() {
  return useContext(ToastContext);
}

export function usePreferences() {
  return useContext(PreferencesContext);
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  const [theme, setThemeState] = useState<Theme>(() => {
    if (typeof window === 'undefined') return 'light';
    const saved = window.localStorage.getItem('sg_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  const [locale, setLocaleState] = useState<Locale>(() => {
    if (typeof window === 'undefined') return 'en';
    const saved = window.localStorage.getItem('sg_locale');
    return saved && VALID_LOCALES.has(saved) ? (saved as Locale) : 'en';
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    window.localStorage.setItem('sg_theme', theme);
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = locale;
    root.dir = getLocaleDir(locale);
    window.localStorage.setItem('sg_locale', locale);
  }, [locale]);

  const setTheme = useCallback((next: Theme) => setThemeState(next), []);
  const toggleTheme = useCallback(
    () => setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark')),
    []
  );
  const setLocale = useCallback((next: Locale) => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next;
      document.documentElement.dir = getLocaleDir(next);
    }
    setLocaleState(next);
  }, []);
  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) => translate(locale, key, params),
    [locale]
  );
  const tEnum = useCallback(
    (category: EnumCategory, value: string, fallback?: string) =>
      translateEnum(locale, category, value, fallback),
    [locale]
  );

  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback((item: Omit<ToastItem, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...item, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((tItem) => tItem.id !== id));
    }, 4500);
  }, []);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((tItem) => tItem.id !== id));
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={200}>
        <PreferencesContext.Provider
          value={{ theme, setTheme, toggleTheme, locale, setLocale, t, tEnum }}
        >
          <ToastContext.Provider value={{ toast }}>
            {children}
            <div
              aria-live="polite"
              className="fixed bottom-4 end-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none"
            >
              {toasts.map((item) => (
                <div
                  key={item.id}
                  className={cn(
                    'pointer-events-auto flex items-start gap-3 rounded-lg border bg-white p-3.5 shadow-elevated transition-all',
                    item.variant === 'error' && 'border-[#F0C7C7] bg-[#FDF6F6]',
                    item.variant === 'success' && 'border-[#B8DBD0] bg-[#F4FAF7]',
                    item.variant === 'default' && 'border-[#E5E2DC] bg-white'
                  )}
                >
                  {item.variant === 'success' && (
                    <CheckCircle2 className="h-4 w-4 text-[#0F5C4D] mt-0.5 shrink-0" />
                  )}
                  {item.variant === 'error' && (
                    <AlertCircle className="h-4 w-4 text-[#B91C1C] mt-0.5 shrink-0" />
                  )}
                  {item.variant === 'default' && (
                    <Info className="h-4 w-4 text-[#57554F] mt-0.5 shrink-0" />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-semibold text-[#141413] leading-snug">
                      {item.title}
                    </p>
                    {item.description && (
                      <p className="text-xs text-[#57554F] mt-0.5 break-words leading-relaxed">
                        {item.description}
                      </p>
                    )}
                  </div>
                  <button
                    onClick={() => dismiss(item.id)}
                    className="rounded p-0.5 text-[#716E67] hover:bg-black/5 hover:text-[#141413] transition-colors"
                    aria-label={t('common.dismissNotification')}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </ToastContext.Provider>
        </PreferencesContext.Provider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
