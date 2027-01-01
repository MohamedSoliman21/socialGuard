'use client';

import { useQuery } from '@tanstack/react-query';
import type { Permission, SessionContextDTO } from '@socialguard/shared';
import { apiFetch } from './api-client';

export function useSession() {
  const query = useQuery<SessionContextDTO>({
    queryKey: ['auth-session'],
    queryFn: () => apiFetch<SessionContextDTO>('/api/auth/me'),
    retry: false,
  });

  const permissions = new Set<Permission>(query.data?.permissions ?? []);

  return {
    ...query,
    session: query.data,
    can: (perm: Permission) => permissions.has(perm),
  };
}
