import { useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { api, call, Schemas } from '../../shared/api-client/client';
import { session } from '../../shared/lib/session';

export const meKey = ['me'] as const;

export function useToken(): string | null {
  return useSyncExternalStore(session.subscribe, session.token);
}

export function useMe() {
  const token = useToken();
  return useQuery<Schemas['UserProfile']>({
    queryKey: [...meKey, token],
    queryFn: () => call(api.GET('/api/auth/me')),
    enabled: Boolean(token),
    staleTime: 60_000,
  });
}
