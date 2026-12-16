import { Navigate } from 'react-router-dom';
import { useMe } from '../features/auth';

export function HomeRedirect() {
  const me = useMe();
  const role = me.data?.role;
  return <Navigate to={role === 'ADMIN' ? '/admin' : role === 'MANAGER' ? '/stock' : '/documents'} replace />;
}
