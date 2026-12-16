import { PAGE_SIZES } from '../../shared/lib/paging';
import { Pager, TableWrap } from '../../shared/ui/TableWrap';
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
  sku: z.string().trim().min(1, 'Required'),
  name: z.string().trim().min(1, 'Required'),
  unit: z.enum(['PCS', 'KG']),
  isBatch: z.boolean(),
  barcodes: z.string(),
});
type Values = z.infer<typeof schema>;

export function ProductsPanel() {
  const client = useQueryClient();
  const [q, setQ] = useState('');
  const [wanted, setWanted] = useState(1);
  const [size, setSize] = useState<number>(PAGE_SIZES[0]);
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
  const page = Math.min(wanted, Math.max(1, Math.ceil((products.data?.length ?? 0) / size)));
  return (
    <div className="grid-2">
      <section className="panel">
        <h2>Products</h2>
        <input placeholder="Search" value={q} onChange={(e) => { setQ(e.target.value); setWanted(1); }} style={{ width: '100%', marginBottom: '0.75rem' }} />
        <QueryState isLoading={products.isLoading} error={products.error} isEmpty={!products.data?.length} emptyText="No products found">
          <TableWrap label="Products"><table className="cards">
            <thead><tr><th>SKU</th><th>Name</th><th>Unit</th><th>Lots</th><th>Barcodes</th></tr></thead>
            <tbody>
              {products.data?.slice((page - 1) * size, page * size).map((p) => (
                <tr key={p.id}>
                  <td className="mono" data-label="SKU">{p.sku}</td>
                  <td data-label="Name">{p.name}</td>
                  <td data-label="Unit">{p.unit === 'KG' ? 'kg' : 'pcs'}</td>
                  <td data-label="Lots">{p.isBatch ? 'yes' : '—'}</td>
                  <td className="mono wide" data-label="Barcodes">{p.barcodes.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table></TableWrap>
          {products.data?.length === 100 && <p className="hint">Only the first 100 products are listed. Search to find others.</p>}
          <Pager page={page} size={size} total={products.data?.length ?? 0} capped={products.data?.length === 100} onPage={setWanted} onSize={(next) => { setSize(next); setWanted(1); }} />
        </QueryState>
      </section>
      <section className="panel">
        <h2>New product</h2>
        <ErrorBanner error={create.error} />
        <form onSubmit={form.handleSubmit((v) => create.mutate(v))} noValidate style={{ display: 'grid', gap: '0.75rem' }}>
          <label className="field">SKU<input {...form.register('sku')} aria-invalid={Boolean(form.formState.errors.sku)} /></label>
          <label className="field">Name<input {...form.register('name')} aria-invalid={Boolean(form.formState.errors.name)} /></label>
          <label className="field">
            Unit
            <select {...form.register('unit')}>
              <option value="PCS">pieces</option>
              <option value="KG">kilograms</option>
            </select>
          </label>
          <label className="checks"><label><input type="checkbox" {...form.register('isBatch')} /> track by lot (expiry date)</label></label>
          <label className="field">Barcodes (comma separated)<input {...form.register('barcodes')} /></label>
          <button className="btn btn-primary" disabled={create.isPending}>Add product</button>
        </form>
      </section>
    </div>
  );
}
