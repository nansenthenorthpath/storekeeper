import { PAGE_SIZES } from '../../shared/lib/paging';
import { Pager, TableWrap } from '../../shared/ui/TableWrap';
import { cellStatus, inTransitStatus } from '../../shared/lib/status';
import { Pill } from '../../shared/ui/Pill';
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
  name: z.string().trim().min(1, 'Required'),
  address: z.string().trim().min(1, 'Required'),
  timeZone: z.string().trim().min(1, 'Required'),
});
const cellSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{0,31}$/, 'Format: A-01-03'),
  zone: z.string().trim().min(1, 'Required'),
});

export function WarehousesPanel() {
  const client = useQueryClient();
  const warehouses = useWarehouses();
  const [selected, setSelected] = useState<string>('');
  const [cellQuery, setCellQuery] = useState('');
  const [cellState, setCellState] = useState('');
  const [cellPage, setCellPage] = useState(1);
  const [cellSize, setCellSize] = useState<number>(PAGE_SIZES[0]);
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

  const matchingCells = (cells.data ?? []).filter(
    (c) =>
      (!cellQuery || `${c.code} ${c.zone}`.toLowerCase().includes(cellQuery.trim().toLowerCase())) &&
      (!cellState || (cellState === 'blocked') === c.isBlocked),
  );
  const page = Math.min(cellPage, Math.max(1, Math.ceil(matchingCells.length / cellSize)));
  return (
    <div className="grid-2">
      <section className="panel">
        <h2>Warehouses</h2>
        <QueryState isLoading={warehouses.isLoading} error={warehouses.error} isEmpty={!warehouses.data?.length} emptyText="No warehouses yet">
          <TableWrap label="Warehouses"><table className="cards">
            <thead>
              <tr><th>Name</th><th>Address</th><th>Time zone</th></tr>
            </thead>
            <tbody>
              {warehouses.data?.map((w) => (
                <tr key={w.id} className="clickable" onClick={() => { setSelected(w.id); setCellPage(1); }} aria-selected={w.id === warehouseId}>
                  <td className="wide" data-label="Name">{w.id === warehouseId ? <strong>{w.name}</strong> : w.name}</td>
                  <td data-label="Address">{w.address}</td>
                  <td className="mono" data-label="Time zone">{w.timeZone}</td>
                </tr>
              ))}
            </tbody>
          </table></TableWrap>
        </QueryState>
        <h2>New warehouse</h2>
        <ErrorBanner error={createWarehouse.error} />
        <form className="row" onSubmit={wForm.handleSubmit((v) => createWarehouse.mutate(v))} noValidate>
          <label className="field">Name<input {...wForm.register('name')} aria-invalid={Boolean(wForm.formState.errors.name)} /></label>
          <label className="field">Address<input {...wForm.register('address')} aria-invalid={Boolean(wForm.formState.errors.address)} /></label>
          <label className="field">Time zone<input {...wForm.register('timeZone')} list="zones" /></label>
          <datalist id="zones">
            {['Europe/Kyiv', 'Europe/Warsaw', 'Europe/London', 'America/New_York', 'Asia/Tokyo'].map((z) => <option key={z} value={z} />)}
          </datalist>
          <button className="btn btn-primary" disabled={createWarehouse.isPending}>Add</button>
        </form>
      </section>
      <section className="panel">
        <h2>Cells {warehouses.data?.find((w) => w.id === warehouseId)?.name ?? ''}</h2>
        <ErrorBanner error={createCell.error ?? toggleBlock.error} />
        {warehouseId && (
          <form className="row" onSubmit={cForm.handleSubmit((v) => createCell.mutate(v))} noValidate>
            <label className="field">Code<input {...cForm.register('code')} placeholder="A-01-03" aria-invalid={Boolean(cForm.formState.errors.code)} /></label>
            <label className="field">Zone<input {...cForm.register('zone')} placeholder="A" aria-invalid={Boolean(cForm.formState.errors.zone)} /></label>
            <button className="btn btn-primary" disabled={createCell.isPending}>Add</button>
          </form>
        )}
        {Boolean(cells.data?.length) && (
          <div className="list-filters">
            <input type="search" aria-label="Find a cell" placeholder="Find a cell or zone" value={cellQuery} onChange={(e) => { setCellQuery(e.target.value); setCellPage(1); }} />
            <select aria-label="Cell state" value={cellState} onChange={(e) => { setCellState(e.target.value); setCellPage(1); }}>
              <option value="">All states</option>
              <option value="active">Active</option>
              <option value="blocked">Blocked</option>
            </select>
          </div>
        )}
        <QueryState isLoading={cells.isLoading} error={cells.error} isEmpty={!matchingCells.length} emptyText={cells.data?.length ? 'No cells match.' : 'Choose a warehouse'}>
          <TableWrap label="Cells"><table className="cards">
            <thead>
              <tr><th>Code</th><th>Zone</th><th>State</th><th /></tr>
            </thead>
            <tbody>
              {matchingCells.slice((page - 1) * cellSize, page * cellSize).map((c) => (
                <tr key={c.id}>
                  <td className="mono" data-label="Code">{c.code}</td>
                  <td data-label="Zone">{c.zone}</td>
                  <td data-label="State">{c.kind === 'TRANSIT' ? <Pill status={{ ...inTransitStatus, label: 'System: in transit' }} /> : c.isBlocked ? <Pill status={cellStatus(c)!} /> : 'active'}</td>
                  <td>
                    {c.kind === 'STORAGE' && (
                      <button className="btn btn-small" type="button" onClick={() => toggleBlock.mutate({ id: c.id, isBlocked: !c.isBlocked })}>
                        {c.isBlocked ? 'Unblock' : 'Block'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></TableWrap>
          <Pager page={page} size={cellSize} total={matchingCells.length} onPage={setCellPage} onSize={(size) => { setCellSize(size); setCellPage(1); }} />
        </QueryState>
      </section>
    </div>
  );
}
