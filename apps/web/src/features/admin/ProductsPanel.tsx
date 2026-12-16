import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api, call } from '../../shared/api-client/client';
import { useDebounced } from '../../shared/lib/use-debounced';
import { ErrorBanner } from '../../shared/ui/ErrorBanner';
import { QueryState } from '../../shared/ui/QueryState';
import { useProducts } from '../catalog';

const schema = z.object({
  sku: z.string().trim().min(1, 'Обовʼязково'),
  name: z.string().trim().min(1, 'Обовʼязково'),
  unit: z.enum(['PCS', 'KG']),
  isBatch: z.boolean(),
  barcodes: z.string(),
});
type Values = z.infer<typeof schema>;

export function ProductsPanel() {
  const client = useQueryClient();
  const [q, setQ] = useState('');
  const products = useProducts(useDebounced(q.trim()), 100);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { sku: '', name: '', unit: 'PCS', isBatch: false, barcodes: '' } });
  const create = useMutation({
    mutationFn: (v: Values) =>
      call(
        api.POST('/api/products', {
          body: { ...v, barcodes: v.barcodes.split(/[\s,;]+/).map((b) => b.trim()).filter(Boolean) },
        }),
      ),
    onSuccess: () => {
      form.reset();
      return client.invalidateQueries({ queryKey: ['products'] });
    },
  });
  return (
    <div className="grid-2">
      <section className="panel">
        <h2>Товари</h2>
        <input placeholder="Пошук" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: '100%', marginBottom: '0.75rem' }} />
        <QueryState isLoading={products.isLoading} error={products.error} isEmpty={!products.data?.length} emptyText="Товарів не знайдено">
          <table>
            <thead><tr><th>Артикул</th><th>Назва</th><th>Од.</th><th>Партії</th><th>Штрихкоди</th></tr></thead>
            <tbody>
              {products.data?.map((p) => (
                <tr key={p.id}>
                  <td className="mono">{p.sku}</td>
                  <td>{p.name}</td>
                  <td>{p.unit === 'KG' ? 'кг' : 'шт'}</td>
                  <td>{p.isBatch ? 'так' : '—'}</td>
                  <td className="mono">{p.barcodes.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </QueryState>
      </section>
      <section className="panel">
        <h2>Новий товар</h2>
        <ErrorBanner error={create.error} />
        <form onSubmit={form.handleSubmit((v) => create.mutate(v))} noValidate style={{ display: 'grid', gap: '0.75rem' }}>
          <label className="field">Артикул (SKU)<input {...form.register('sku')} aria-invalid={Boolean(form.formState.errors.sku)} /></label>
          <label className="field">Назва<input {...form.register('name')} aria-invalid={Boolean(form.formState.errors.name)} /></label>
          <label className="field">
            Одиниця
            <select {...form.register('unit')}>
              <option value="PCS">штуки</option>
              <option value="KG">кілограми</option>
            </select>
          </label>
          <label className="checks"><label><input type="checkbox" {...form.register('isBatch')} /> облік за партіями (термін придатності)</label></label>
          <label className="field">Штрихкоди (через кому)<input {...form.register('barcodes')} /></label>
          <button className="btn btn-primary" disabled={create.isPending}>Додати товар</button>
        </form>
      </section>
    </div>
  );
}
