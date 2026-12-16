import { TableWrap } from '../../shared/ui/TableWrap';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api, call } from '../../shared/api-client/client';
import { ErrorBanner } from '../../shared/ui/ErrorBanner';
import { QueryState } from '../../shared/ui/QueryState';
import { useWarehouses } from '../catalog';

const ROLE_LABEL = { STOREKEEPER: 'Storekeeper', MANAGER: 'Manager', ADMIN: 'Administrator' } as const;

const schema = z
  .object({
    email: z.string().trim().email('Invalid email'),
    name: z.string().trim().min(1, 'Required'),
    password: z.string().min(8, 'At least 8 characters'),
    role: z.enum(['STOREKEEPER', 'MANAGER', 'ADMIN']),
    warehouseIds: z.array(z.string()),
  })
  .refine((v) => v.role !== 'STOREKEEPER' || v.warehouseIds.length > 0, {
    path: ['warehouseIds'],
    message: 'A storekeeper needs at least one warehouse',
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
        <h2>Users</h2>
        <QueryState isLoading={users.isLoading} error={users.error} isEmpty={!users.data?.length}>
          <TableWrap label="Users"><table className="cards">
            <thead><tr><th>Email</th><th>Name</th><th>Role</th><th>Warehouses</th></tr></thead>
            <tbody>
              {users.data?.map((u) => (
                <tr key={u.id}>
                  <td className="wide" data-label="Email">{u.email}</td>
                  <td data-label="Name">{u.name}</td>
                  <td data-label="Role">{ROLE_LABEL[u.role]}</td>
                  <td className="wide" data-label="Warehouses">{u.role === 'STOREKEEPER' ? u.warehouseIds.map((id) => warehouseName.get(id) ?? '…').join(', ') : 'all'}</td>
                </tr>
              ))}
            </tbody>
          </table></TableWrap>
        </QueryState>
      </section>
      <section className="panel">
        <h2>New user</h2>
        <ErrorBanner error={create.error} />
        <form onSubmit={form.handleSubmit((v) => create.mutate(v))} noValidate style={{ display: 'grid', gap: '0.75rem' }}>
          <label className="field">Email<input {...form.register('email')} aria-invalid={Boolean(errors.email)} /></label>
          <label className="field">Name<input {...form.register('name')} aria-invalid={Boolean(errors.name)} /></label>
          <label className="field">
            Password<input type="password" autoComplete="new-password" {...form.register('password')} aria-invalid={Boolean(errors.password)} />
            {errors.password && <span className="line-message">{errors.password.message}</span>}
          </label>
          <label className="field">
            Role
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
          <button className="btn btn-primary" disabled={create.isPending}>Create</button>
        </form>
      </section>
    </div>
  );
}
