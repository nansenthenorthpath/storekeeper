import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api, call } from '../../shared/api-client/client';
import { ErrorBanner } from '../../shared/ui/ErrorBanner';
import { QueryState } from '../../shared/ui/QueryState';
import { catalogKeys, useCells, useWarehouses } from '../catalog';

const warehouseSchema = z.object({
  name: z.string().trim().min(1, 'Обовʼязково'),
  address: z.string().trim().min(1, 'Обовʼязково'),
  timeZone: z.string().trim().min(1, 'Обовʼязково'),
});
const cellSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{0,31}$/, 'Формат: A-01-03'),
  zone: z.string().trim().min(1, 'Обовʼязково'),
});

export function WarehousesPanel() {
  const client = useQueryClient();
  const warehouses = useWarehouses();
  const [selected, setSelected] = useState<string>('');
  const warehouseId = selected || warehouses.data?.[0]?.id || '';
  const cells = useCells(warehouseId || undefined);

  const wForm = useForm<z.infer<typeof warehouseSchema>>({
    resolver: zodResolver(warehouseSchema),
    defaultValues: { name: '', address: '', timeZone: 'Europe/Kyiv' },
  });
  const createWarehouse = useMutation({
    mutationFn: (body: z.infer<typeof warehouseSchema>) => call(api.POST('/api/warehouses', { body })),
    onSuccess: (w) => {
      wForm.reset({ name: '', address: '', timeZone: 'Europe/Kyiv' });
      setSelected(w.id);
      return client.invalidateQueries({ queryKey: catalogKeys.warehouses });
    },
  });

  const cForm = useForm<z.infer<typeof cellSchema>>({ resolver: zodResolver(cellSchema), defaultValues: { code: '', zone: '' } });
  const createCell = useMutation({
    mutationFn: (body: z.infer<typeof cellSchema>) =>
      call(api.POST('/api/warehouses/{id}/cells', { params: { path: { id: warehouseId } }, body })),
    onSuccess: () => {
      cForm.reset({ code: '', zone: cForm.getValues('zone') });
      return client.invalidateQueries({ queryKey: catalogKeys.cells(warehouseId) });
    },
  });
  const toggleBlock = useMutation({
    mutationFn: ({ id, isBlocked }: { id: string; isBlocked: boolean }) =>
      call(api.PATCH('/api/cells/{id}', { params: { path: { id } }, body: { isBlocked } })),
    onSuccess: () => client.invalidateQueries({ queryKey: catalogKeys.cells(warehouseId) }),
  });

  return (
    <div className="grid-2">
      <section className="panel">
        <h2>Склади</h2>
        <QueryState isLoading={warehouses.isLoading} error={warehouses.error} isEmpty={!warehouses.data?.length} emptyText="Складів ще немає">
          <table>
            <thead>
              <tr><th>Назва</th><th>Адреса</th><th>Часовий пояс</th></tr>
            </thead>
            <tbody>
              {warehouses.data?.map((w) => (
                <tr key={w.id} className="clickable" onClick={() => setSelected(w.id)} aria-selected={w.id === warehouseId}>
                  <td>{w.id === warehouseId ? <strong>{w.name}</strong> : w.name}</td>
                  <td>{w.address}</td>
                  <td className="mono">{w.timeZone}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </QueryState>
        <h2>Новий склад</h2>
        <ErrorBanner error={createWarehouse.error} />
        <form className="row" onSubmit={wForm.handleSubmit((v) => createWarehouse.mutate(v))} noValidate>
          <label className="field">Назва<input {...wForm.register('name')} aria-invalid={Boolean(wForm.formState.errors.name)} /></label>
          <label className="field">Адреса<input {...wForm.register('address')} aria-invalid={Boolean(wForm.formState.errors.address)} /></label>
          <label className="field">Часовий пояс<input {...wForm.register('timeZone')} list="zones" /></label>
          <datalist id="zones">
            {['Europe/Kyiv', 'Europe/Warsaw', 'Europe/London', 'America/New_York', 'Asia/Tokyo'].map((z) => <option key={z} value={z} />)}
          </datalist>
          <button className="btn btn-primary" disabled={createWarehouse.isPending}>Додати</button>
        </form>
      </section>
      <section className="panel">
        <h2>Комірки {warehouses.data?.find((w) => w.id === warehouseId)?.name ?? ''}</h2>
        <ErrorBanner error={createCell.error ?? toggleBlock.error} />
        {warehouseId && (
          <form className="row" onSubmit={cForm.handleSubmit((v) => createCell.mutate(v))} noValidate>
            <label className="field">Код<input {...cForm.register('code')} placeholder="A-01-03" aria-invalid={Boolean(cForm.formState.errors.code)} /></label>
            <label className="field">Зона<input {...cForm.register('zone')} placeholder="A" aria-invalid={Boolean(cForm.formState.errors.zone)} /></label>
            <button className="btn btn-primary" disabled={createCell.isPending}>Додати</button>
          </form>
        )}
        <QueryState isLoading={cells.isLoading} error={cells.error} isEmpty={!cells.data?.length} emptyText="Оберіть склад">
          <table>
            <thead>
              <tr><th>Код</th><th>Зона</th><th>Стан</th><th /></tr>
            </thead>
            <tbody>
              {cells.data?.map((c) => (
                <tr key={c.id}>
                  <td className="mono">{c.code}</td>
                  <td>{c.zone}</td>
                  <td>{c.kind === 'TRANSIT' ? <span className="badge">в дорозі (системна)</span> : c.isBlocked ? <span className="badge badge-CANCELLED">заблокована</span> : 'активна'}</td>
                  <td>
                    {c.kind === 'STORAGE' && (
                      <button className="btn btn-small" type="button" onClick={() => toggleBlock.mutate({ id: c.id, isBlocked: !c.isBlocked })}>
                        {c.isBlocked ? 'Розблокувати' : 'Заблокувати'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </QueryState>
      </section>
    </div>
  );
}
