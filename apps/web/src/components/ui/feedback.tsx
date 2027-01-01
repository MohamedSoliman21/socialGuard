import React from 'react';
import { AlertTriangle, Inbox, Lock, RefreshCw } from 'lucide-react';
import { Button } from './button';
import { cn } from '@/lib/utils';

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded bg-[#EAE7E0]', className)} />;
}

export function LoadingCards({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-lg border border-[#E5E2DC] bg-white p-5 space-y-3">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-7 w-20" />
          <Skeleton className="h-3 w-32" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#D9D5CC] bg-[#FAF9F6] px-6 py-11 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-md bg-white border border-[#E5E2DC] text-[#716E67] mb-3 shadow-card">
        {icon ?? <Inbox className="h-4 w-4" />}
      </div>
      <h4 className="text-[13px] font-semibold text-[#141413]">{title}</h4>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-[#66635C]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorBanner({
  title = 'Unable to load data',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-lg border border-[#F0C7C7] bg-[#FDF4F4] p-4 text-[#7F1D1D]">
      <div className="flex items-start gap-3">
        <AlertTriangle className="h-4 w-4 text-[#B91C1C] mt-0.5 shrink-0" />
        <div>
          <h4 className="text-[13px] font-semibold">{title}</h4>
          <p className="text-xs text-[#9E1F1F] mt-0.5">{message}</p>
        </div>
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} className="shrink-0 bg-white">
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </Button>
      )}
    </div>
  );
}

export function PermissionNotice({ requiredRole }: { requiredRole: string }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-[#F0D39A] bg-[#FEF9EE] p-4 text-[#78350F]">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#F0D39A] bg-white text-[#B45309]">
        <Lock className="h-4 w-4" />
      </div>
      <div>
        <h4 className="text-[13px] font-semibold text-[#141413]">Restricted by Server-Side RBAC</h4>
        <p className="text-xs text-[#78350F] mt-0.5 leading-relaxed">
          Your current organization role does not include permission for this section. Required
          role: <span className="font-semibold text-[#141413]">{requiredRole}</span>. Access is
          strictly enforced on the API server.
        </p>
      </div>
    </div>
  );
}
