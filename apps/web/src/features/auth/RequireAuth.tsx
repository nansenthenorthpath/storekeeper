import { Navigate, Outlet } from 'react-router-dom';
import { QueryState } from '../../shared/ui/QueryState';
import { useMe, useToken } from './use-session';

export function RequireAuth() {
  const token = useToken();
  const me = useMe();
  if (!token) return <Navigate to="/login" replace />;
  return (
    <QueryState isLoading={me.isLoading} error={me.error} onRetry={() => me.refetch()}>
      <Outlet />
    </QueryState>
  );
}
