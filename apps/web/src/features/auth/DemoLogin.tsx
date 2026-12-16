import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, call, Schemas } from '../../shared/api-client/client';
import { session } from '../../shared/lib/session';
import { ErrorBanner } from '../../shared/ui/ErrorBanner';

type Account = Schemas['DemoAccount'];

const ROLES: Array<{ role: Account['role']; title: string; hint: string }> = [
  { role: 'STOREKEEPER', title: 'Комірник', hint: 'документи лише своїх складів' },
  { role: 'MANAGER', title: 'Менеджер', hint: 'усі склади, погодження, звіти' },
  { role: 'ADMIN', title: 'Адміністратор', hint: 'довідники та користувачі' },
];

export function DemoLogin() {
  const navigate = useNavigate();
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
    onSuccess: (result) => {
      session.set(result.accessToken);
      navigate('/', { replace: true });
    },
  });
  if (!accounts.data?.length) return null;
  return (
    <section className="panel demo" aria-label="Демо-вхід">
      <h2>Демо-вхід</h2>
      <p className="hint">Увійдіть одним кліком під будь-якою роллю, щоб спробувати систему.</p>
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
