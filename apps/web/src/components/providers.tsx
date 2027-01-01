'use client';

import React, { createContext, useCallback, useContext, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@radix-ui/react-tooltip';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: 'default' | 'success' | 'error';
}

interface ToastContextValue {
  toast: (t: Omit<ToastItem, 'id'>) => void;
}

const ToastContext = createContext<ToastContextValue>({
  toast: () => undefined,
});

export function useToast() {
  return useContext(ToastContext);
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

  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback((item: Omit<ToastItem, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...item, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={200}>
        <ToastContext.Provider value={{ toast }}>
          {children}
          <div
            aria-live="polite"
            className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none"
          >
            {toasts.map((t) => (
              <div
                key={t.id}
                className={cn(
                  'pointer-events-auto flex items-start gap-3 rounded-lg border bg-white p-3.5 shadow-elevated transition-all',
                  t.variant === 'error' && 'border-[#F0C7C7] bg-[#FDF6F6]',
                  t.variant === 'success' && 'border-[#B8DBD0] bg-[#F4FAF7]',
                  t.variant === 'default' && 'border-[#E5E2DC] bg-white'
                )}
              >
                {t.variant === 'success' && (
                  <CheckCircle2 className="h-4 w-4 text-[#0F5C4D] mt-0.5 shrink-0" />
                )}
                {t.variant === 'error' && (
                  <AlertCircle className="h-4 w-4 text-[#B91C1C] mt-0.5 shrink-0" />
                )}
                {t.variant === 'default' && (
                  <Info className="h-4 w-4 text-[#57554F] mt-0.5 shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-semibold text-[#141413] leading-snug">{t.title}</p>
                  {t.description && (
                    <p className="text-xs text-[#57554F] mt-0.5 break-words leading-relaxed">
                      {t.description}
                    </p>
                  )}
                </div>
                <button
                  onClick={() => dismiss(t.id)}
                  className="rounded p-0.5 text-[#716E67] hover:bg-black/5 hover:text-[#141413] transition-colors"
                  aria-label="Dismiss notification"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </ToastContext.Provider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
