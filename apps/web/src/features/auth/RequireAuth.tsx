import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { QueryState } from '../../shared/ui/QueryState';
import { useMe, useToken } from './use-session';

export function RequireAuth() {
  const token = useToken();
  const me = useMe();
  const { pathname, search } = useLocation();
  if (!token) return <Navigate to="/login" replace state={{ from: pathname + search }} />;
  return (
    <QueryState isLoading={me.isLoading} error={me.error} onRetry={() => me.refetch()}>
      <Outlet />
    </QueryState>
  );
}
