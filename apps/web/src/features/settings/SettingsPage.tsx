import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, call } from '../../shared/api-client/client';
import { usePageTitle } from '../../shared/lib/use-page-title';
import { QueryState } from '../../shared/ui/QueryState';
import { useToast } from '../../shared/ui/Toast';
import { useMe } from '../auth';

const key = ['me', 'settings'] as const;

export function SettingsPage() {
  usePageTitle('Settings');
  const me = useMe();
  const client = useQueryClient();
  const toast = useToast();
  const settings = useQuery({ queryKey: key, queryFn: () => call(api.GET('/api/auth/me/settings')) });
  const save = useMutation({
    mutationFn: (expiryEmails: boolean) => call(api.PATCH('/api/auth/me/settings', { body: { expiryEmails } })),
    onSuccess: (saved) => client.setQueryData(key, saved),
    onError: (error: Error) => toast({ message: error.message, tone: 'danger' }),
  });
  return (
    <div className="settings">
      <h1 className="visually-hidden">Settings</h1>
      {me.data && (
        <section className="panel" aria-label="Account">
          <h2>Account</h2>
          <dl>
            <dt>Name</dt><dd>{me.data.name}</dd>
            <dt>Email</dt><dd>{me.data.email}</dd>
          </dl>
        </section>
      )}
      {me.data?.role === 'MANAGER' && (
        <section className="panel" aria-label="Email">
          <h2>Email</h2>
          <QueryState isLoading={settings.isLoading} error={settings.error} onRetry={() => settings.refetch()}>
            {settings.data && (
              <label className="check">
                <input type="checkbox" checked={save.isPending ? save.variables : settings.data.expiryEmails} disabled={save.isPending} onChange={(e) => save.mutate(e.target.checked)} />
                Daily email about lots that expire within 7 days
              </label>
            )}
          </QueryState>
        </section>
      )}
      <section className="panel" aria-label="About">
        <h2>About</h2>
        <p>STOREKEEPER {__APP_VERSION__}</p>
        <p><a href="https://github.com/nansenthenorthpath/storekeeper/issues" target="_blank" rel="noreferrer">Report a problem</a></p>
      </section>
    </div>
  );
}
