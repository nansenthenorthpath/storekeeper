import { useState } from 'react';
import { PAGE_SIZES, pageSizeFrom } from '../../shared/lib/paging';
import { TableWrap } from '../../shared/ui/TableWrap';
import { Link, useSearchParams } from 'react-router-dom';
import { documentStatus } from '../../shared/lib/status';
import { usePageTitle } from '../../shared/lib/use-page-title';
import { Pill } from '../../shared/ui/Pill';
import { QueryState } from '../../shared/ui/QueryState';
import { useMe } from '../auth';
import { WarehouseSelect } from '../catalog';
import { DocumentFilters, DocumentStatus, DocumentType, STATUS_LABEL, TYPE_LABEL, useDocuments } from './api';

const CREATE = [
  ['RECEIPT', 'Receipt'],
  ['SHIPMENT', 'Shipment'],
  ['CELL_MOVE', 'Cell move'],
  ['TRANSFER', 'Transfer'],
  ['WRITE_OFF', 'Write-off'],
] as const;

export function DocumentsPage() {
  usePageTitle('Documents');
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const filters: DocumentFilters = {
    warehouseId: params.get('warehouseId') || undefined,
    type: (params.get('type') as DocumentType) || undefined,
    status: (params.get('status') as DocumentStatus) || undefined,
    from: params.get('from') || undefined,
    to: params.get('to') || undefined,
  };
  const active = Object.values(filters).filter(Boolean).length;
  const rows = pageSizeFrom(params.get('rows'));
  const docs = useDocuments(filters, rows);
  const items = docs.data?.pages.flatMap((p) => p.items) ?? [];
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const clear = () => {
    const next = new URLSearchParams(params);
    Object.keys(filters).forEach((key) => next.delete(key));
    setParams(next, { replace: true });
  };
  const newFor = filters.warehouseId ?? me.data?.warehouseIds[0] ?? '';
  return (
    <>
      <h1 className="visually-hidden">Documents</h1>
      <div className="toolbar">
        {me.data?.role === 'STOREKEEPER' && (
          <div className="create">
            <button type="button" className="btn btn-primary phone-only" aria-expanded={createOpen} onClick={() => setCreateOpen(!createOpen)}>
              New document
            </button>
            <div className="create-actions" data-open={createOpen}>
              {CREATE.map(([type, label], index) => (
                <Link key={type} className={index === 0 ? 'btn btn-primary' : 'btn'} to={`/documents/new?type=${type}&warehouseId=${newFor}`}>
                  <span aria-hidden="true">+</span> {label}
                </Link>
              ))}
              <Link className="btn" to={`/imports/new?warehouseId=${newFor}`}>Import invoice</Link>
            </div>
          </div>
        )}
        <button type="button" className="btn phone-only" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
          {active ? `Filters (${active})` : 'Filters'}
        </button>
      </div>
      <div className="panel row filters" data-open={filtersOpen}>
        <label className="field">Warehouse<WarehouseSelect value={filters.warehouseId ?? ''} onChange={(v) => update('warehouseId', v)} allowAll /></label>
        <label className="field">
          Type
          <select value={filters.type ?? ''} onChange={(e) => update('type', e.target.value)}>
            <option value="">All</option>
            {Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="field">
          Status
          <select value={filters.status ?? ''} onChange={(e) => update('status', e.target.value)}>
            <option value="">All</option>
            {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="field">From<input type="date" value={filters.from ?? ''} max={filters.to} onChange={(e) => update('from', e.target.value)} /></label>
        <label className="field">To<input type="date" value={filters.to ?? ''} min={filters.from} onChange={(e) => update('to', e.target.value)} /></label>
        {active > 0 && (
          <button type="button" className="btn btn-ghost filters-clear" onClick={clear}>
            Clear filters
          </button>
        )}
      </div>
      <QueryState isLoading={docs.isLoading} error={docs.error} isEmpty={!items.length} emptyText={active ? 'No documents match these filters.' : 'No documents yet. Create a receipt or a shipment.'} onRetry={() => docs.refetch()}>
        <TableWrap label="Documents"><table className="cards doc-list">
          <thead>
            <tr><th>Number</th><th>Type</th><th>Warehouse</th><th>Date</th><th>Status</th><th className="num">Lines</th><th>Author</th></tr>
          </thead>
          <tbody>
            {items.map((d) => (
              <tr key={d.id}>
                <td className="mono c-number"><Link to={`/documents/${d.id}`}>{d.displayNumber}</Link></td>
                <td className="c-type">{TYPE_LABEL[d.type]}</td>
                <td className="c-warehouse">{d.targetWarehouseName ? `${d.warehouseName} → ${d.targetWarehouseName}` : d.warehouseName}</td>
                <td className="c-date">{new Date(d.date).toLocaleDateString('en-GB')}</td>
                <td className="c-status"><Pill status={documentStatus(d.status)} /></td>
                <td className="num c-lines">{d.lineCount}<span className="phone-only-inline"> {d.lineCount === 1 ? 'line' : 'lines'}</span></td>
                <td className="c-author">{d.authorName}</td>
              </tr>
            ))}
          </tbody>
        </table></TableWrap>
      </QueryState>
      <div className="list-footer">
        <label className="rows-select">
          Rows
          <select aria-label="Rows" value={rows} onChange={(e) => update('rows', e.target.value)}>
            {PAGE_SIZES.map((size) => <option key={size}>{size}</option>)}
          </select>
        </label>
        <span className="hint">Showing {items.length}</span>
        <span className="spacer" />
        {docs.hasNextPage && (
          <button className="btn" onClick={() => docs.fetchNextPage()} disabled={docs.isFetchingNextPage}>
            {docs.isFetchingNextPage ? 'Loading…' : 'Show more'}
          </button>
        )}
      </div>
    </>
  );
}
