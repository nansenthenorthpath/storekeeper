import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api, call } from '../../shared/api-client/client';
import { ErrorBanner } from '../../shared/ui/ErrorBanner';
import { QueryState } from '../../shared/ui/QueryState';
import { useWarehouses } from '../catalog';

const ROLE_LABEL = { STOREKEEPER: 'Комірник', MANAGER: 'Менеджер', ADMIN: 'Адміністратор' } as const;

const schema = z
  .object({
    email: z.string().trim().email('Невірний email'),
    name: z.string().trim().min(1, 'Обовʼязково'),
    password: z.string().min(8, 'Щонайменше 8 символів'),
    role: z.enum(['STOREKEEPER', 'MANAGER', 'ADMIN']),
    warehouseIds: z.array(z.string()),
  })
  .refine((v) => v.role !== 'STOREKEEPER' || v.warehouseIds.length > 0, {
    path: ['warehouseIds'],
    message: 'Комірнику потрібен хоча б один склад',
  });
type Values = z.infer<typeof schema>;

export function UsersPanel() {
  const client = useQueryClient();
  const warehouses = useWarehouses();
  const users = useQuery({ queryKey: ['users'], queryFn: () => call(api.GET('/api/users')) });
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', name: '', password: '', role: 'STOREKEEPER', warehouseIds: [] },
  });
  const create = useMutation({
    mutationFn: (body: Values) => call(api.POST('/api/users', { body })),
    onSuccess: () => {
      form.reset();
      return client.invalidateQueries({ queryKey: ['users'] });
    },
  });
  const warehouseName = new Map(warehouses.data?.map((w) => [w.id, w.name]));
  const { errors } = form.formState;
  return (
    <div className="grid-2">
      <section className="panel">
        <h2>Користувачі</h2>
        <QueryState isLoading={users.isLoading} error={users.error} isEmpty={!users.data?.length}>
          <table>
            <thead><tr><th>Email</th><th>Імʼя</th><th>Роль</th><th>Склади</th></tr></thead>
            <tbody>
              {users.data?.map((u) => (
                <tr key={u.id}>
                  <td>{u.email}</td>
                  <td>{u.name}</td>
                  <td>{ROLE_LABEL[u.role]}</td>
                  <td>{u.role === 'STOREKEEPER' ? u.warehouseIds.map((id) => warehouseName.get(id) ?? '…').join(', ') : 'усі'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </QueryState>
      </section>
      <section className="panel">
        <h2>Новий користувач</h2>
        <ErrorBanner error={create.error} />
        <form onSubmit={form.handleSubmit((v) => create.mutate(v))} noValidate style={{ display: 'grid', gap: '0.75rem' }}>
          <label className="field">Email<input {...form.register('email')} aria-invalid={Boolean(errors.email)} /></label>
          <label className="field">Імʼя<input {...form.register('name')} aria-invalid={Boolean(errors.name)} /></label>
          <label className="field">
            Пароль<input type="password" autoComplete="new-password" {...form.register('password')} aria-invalid={Boolean(errors.password)} />
            {errors.password && <span className="line-message">{errors.password.message}</span>}
          </label>
          <label className="field">
            Роль
            <select {...form.register('role')}>
              {Object.entries(ROLE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <fieldset className="checks" style={{ border: 'none', padding: 0 }}>
            {warehouses.data?.map((w) => (
              <label key={w.id}><input type="checkbox" value={w.id} {...form.register('warehouseIds')} /> {w.name}</label>
            ))}
          </fieldset>
          {errors.warehouseIds && <span className="line-message">{errors.warehouseIds.message}</span>}
          <button className="btn btn-primary" disabled={create.isPending}>Створити</button>
        </form>
      </section>
    </div>
  );
}
