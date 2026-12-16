import { useMutation, useQuery } from '@tanstack/react-query';
import { api, call, Schemas } from '../../shared/api-client/client';
import { session } from '../../shared/lib/session';
import { ErrorBanner } from '../../shared/ui/ErrorBanner';

type Account = Schemas['DemoAccount'];

const ROLES: Array<{ role: Account['role']; title: string; hint: string }> = [
  { role: 'STOREKEEPER', title: 'Storekeeper', hint: 'documents of their own warehouses only' },
  { role: 'MANAGER', title: 'Manager', hint: 'all warehouses, approvals, reports' },
  { role: 'ADMIN', title: 'Administrator', hint: 'directory and users' },
];

export function DemoLogin() {
  const accounts = useQuery({
    queryKey: ['demo-accounts'],
    queryFn: async () => {
      const { data, response } = await api.GET('/api/auth/demo-accounts');
      return response.ok ? (data ?? []) : [];
    },
    retry: false,
    staleTime: Infinity,
  });
  const login = useMutation({
    mutationFn: (email: string) => call(api.POST('/api/auth/demo-login', { body: { email } })),
    onSuccess: (result) => session.set(result.accessToken),
  });
  if (!accounts.data?.length) return null;
  return (
    <section className="panel demo" aria-label="Demo sign-in">
      <h2>Demo sign-in</h2>
      <p className="hint">Sign in as any role in one click to try the system.</p>
      <ErrorBanner error={login.error} />
      {ROLES.map(({ role, title, hint }) => {
        const list = accounts.data.filter((a) => a.role === role);
        if (!list.length) return null;
        return (
          <div key={role} className="demo-role">
            <div>
              <strong>{title}</strong> <span className="hint">— {hint}</span>
            </div>
            <div className="demo-buttons">
              {list.map((a) => (
                <button key={a.email} type="button" className="btn" disabled={login.isPending} onClick={() => login.mutate(a.email)}>
                  {a.name}
                  {a.warehouses.length > 0 && <span className="hint"> · {a.warehouses.join(', ')}</span>}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}
