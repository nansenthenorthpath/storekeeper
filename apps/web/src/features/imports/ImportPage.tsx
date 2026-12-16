import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, call, Schemas } from '../../shared/api-client/client';
import { useLiveRoom } from '../../shared/lib/realtime/use-live-room';
import { usePageTitle } from '../../shared/lib/use-page-title';
import { QueryState } from '../../shared/ui/QueryState';
import { Pager, TableWrap } from '../../shared/ui/TableWrap';
import { useToast } from '../../shared/ui/Toast';
import { ProductSearch, useCells } from '../catalog';
import { progressOf } from './model/progress';

type Status = Schemas['ImportRowView']['status'];
const TABS: Array<{ status: Status; label: string; count: 'matched' | 'unmatched' | 'invalid' }> = [
  { status: 'MATCHED', label: 'Matched', count: 'matched' },
  { status: 'UNMATCHED', label: 'Not found', count: 'unmatched' },
  { status: 'INVALID', label: 'Skipped', count: 'invalid' },
];

function Resolve({ id, row, onDone }: { id: string; row: Schemas['ImportRowView']; onDone: () => void }) {
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState(row.name);
  const [unit, setUnit] = useState<'PCS' | 'KG'>('PCS');
  const [isBatch, setIsBatch] = useState(Boolean(row.lotNumber));
  const path = { id, row: row.rowNumber };
  const onError = (error: Error) => toast({ message: error.message, tone: 'danger' });
  const map = useMutation({
    mutationFn: (productId: string) => call(api.PATCH('/api/imports/{id}/rows/{row}', { params: { path }, body: { productId } })),
    onSuccess: onDone,
    onError,
  });
  const create = useMutation({
    mutationFn: () => call(api.POST('/api/imports/{id}/rows/{row}/product', { params: { path }, body: { name: name.trim(), unit, isBatch } })),
    onSuccess: onDone,
    onError,
  });
  if (!creating) {
    return (
      <div className="import-resolve">
        <ProductSearch placeholder="Match to a product" onPick={(product) => map.mutate(product.id)} />
        <button type="button" className="btn btn-small" onClick={() => setCreating(true)}>Create product</button>
      </div>
    );
  }
  return (
    <div className="import-resolve">
      <label className="field">Name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="field">
        Unit
        <select value={unit} onChange={(e) => setUnit(e.target.value as 'PCS' | 'KG')}>
          <option value="PCS">pcs</option>
          <option value="KG">kg</option>
        </select>
      </label>
      <label className="check"><input type="checkbox" checked={isBatch} onChange={(e) => setIsBatch(e.target.checked)} /> Lot tracked</label>
      <div className="row">
        <button type="button" className="btn btn-small btn-primary" disabled={!name.trim() || create.isPending} onClick={() => create.mutate()}>Create and match</button>
        <button type="button" className="btn btn-small" onClick={() => setCreating(false)}>Cancel</button>
      </div>
    </div>
  );
}

export function ImportPage() {
  usePageTitle('Import invoice');
  const id = useParams().id!;
  const navigate = useNavigate();
  const client = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState<Status>('MATCHED');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [cellId, setCellId] = useState('');
  const job = useQuery({
    queryKey: ['imports', id],
    queryFn: () => call(api.GET('/api/imports/{id}', { params: { path: { id } } })),
    refetchInterval: (query) => (query.state.data && progressOf(query.state.data).done ? false : 2000),
  });
  const refresh = () => void client.invalidateQueries({ queryKey: ['imports', id] });
  useLiveRoom(`import:${id}`, refresh);
  const ready = job.data?.status === 'READY';
  const rows = useQuery({
    queryKey: ['imports', id, 'rows', status, page, size],
    queryFn: () => call(api.GET('/api/imports/{id}/rows', { params: { path: { id }, query: { status, page, pageSize: size } } })),
    enabled: ready,
    placeholderData: keepPreviousData,
  });
  const cells = useCells(job.data?.warehouseId);
  const draft = useMutation({
    mutationFn: () => call(api.POST('/api/imports/{id}/draft', { params: { path: { id } }, body: { cellId } })),
    onSuccess: ({ documentId }) => navigate(`/documents/${documentId}`),
    onError: (error: Error) => toast({ message: error.message, tone: 'danger' }),
  });
  const progress = job.data && progressOf(job.data);
  return (
    <>
      <h1 className="visually-hidden">Import invoice</h1>
      <QueryState isLoading={job.isLoading} error={job.error} onRetry={() => job.refetch()}>
        {job.data && progress && (
          <>
            <div className="panel">
              <p><strong>{job.data.filename}</strong></p>
              <p className={job.data.status === 'FAILED' ? 'error' : 'hint'} role="status">{progress.label}</p>
              {!progress.done && <progress className="import-progress" max={100} value={progress.percent ?? undefined} aria-label="Import progress" />}
              {ready && (job.data.documentId ? (
                <button type="button" className="btn btn-primary" onClick={() => navigate(`/documents/${job.data.documentId}`)}>Open the receipt</button>
              ) : (
                <div className="row import-finish">
                  <label className="field">
                    Receive into cell
                    <select value={cellId} onChange={(e) => setCellId(e.target.value)}>
                      <option value="">Choose a cell</option>
                      {cells.data?.filter((c) => c.kind === 'STORAGE' && !c.isBlocked).map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
                    </select>
                  </label>
                  <button type="button" className="btn btn-primary" disabled={!cellId || !job.data.matched || draft.isPending} onClick={() => draft.mutate()}>
                    {draft.isPending ? 'Creating…' : 'Create draft receipt'}
                  </button>
                </div>
              ))}
            </div>
            {ready && (
              <>
                <div className="report-tabs" role="group" aria-label="Rows by result">
                  {TABS.map((t) => (
                    <button key={t.status} type="button" className="btn btn-small" aria-pressed={t.status === status} onClick={() => { setStatus(t.status); setPage(1); }}>
                      {t.label} ({job.data[t.count].toLocaleString('en-US')})
                    </button>
                  ))}
                </div>
                <div className="panel">
                  <QueryState isLoading={rows.isLoading} error={rows.error} onRetry={() => rows.refetch()} isEmpty={rows.data?.items.length === 0} emptyText="No rows here">
                    {rows.data && (
                      <>
                        <TableWrap label="Import rows"><table className="cards">
                          <thead><tr><th>Row</th><th>SKU or barcode</th><th>Name</th><th className="num">Quantity</th><th className="num">Price</th>{status === 'INVALID' && <th>Why it was skipped</th>}{status === 'UNMATCHED' && !job.data.documentId && <th>Product</th>}</tr></thead>
                          <tbody>{rows.data.items.map((r) => (
                            <tr key={r.rowNumber}>
                              <td data-label="Row">{r.rowNumber}</td>
                              <td className="mono" data-label="SKU or barcode">{r.sku || r.barcode || '—'}</td>
                              <td data-label="Name">{r.name || '—'}</td>
                              <td className="num" data-label="Quantity">{r.qty}</td>
                              <td className="num" data-label="Price">{r.price}</td>
                              {status === 'INVALID' && <td className="wide" data-label="Why it was skipped">{r.reason}</td>}
                              {status === 'UNMATCHED' && !job.data.documentId && <td className="wide" data-label="Product"><Resolve id={id} row={r} onDone={refresh} /></td>}
                            </tr>
                          ))}</tbody>
                        </table></TableWrap>
                        <Pager page={page} size={size} total={rows.data.total} onPage={setPage} onSize={(next) => { setSize(next); setPage(1); }} />
                      </>
                    )}
                  </QueryState>
                </div>
              </>
            )}
          </>
        )}
      </QueryState>
    </>
  );
}
