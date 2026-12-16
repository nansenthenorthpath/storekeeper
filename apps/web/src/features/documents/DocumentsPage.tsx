import { Link, useSearchParams } from 'react-router-dom';
import { usePageTitle } from '../../shared/lib/use-page-title';
import { QueryState } from '../../shared/ui/QueryState';
import { useMe } from '../auth';
import { WarehouseSelect } from '../catalog';
import { DocumentFilters, DocumentStatus, DocumentType, STATUS_LABEL, TYPE_LABEL, useDocuments } from './api';

export function DocumentsPage() {
  usePageTitle('Документи');
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const filters: DocumentFilters = {
    warehouseId: params.get('warehouseId') || undefined,
    type: (params.get('type') as DocumentType) || undefined,
    status: (params.get('status') as DocumentStatus) || undefined,
    from: params.get('from') || undefined,
    to: params.get('to') || undefined,
  };
  const docs = useDocuments(filters);
  const items = docs.data?.pages.flatMap((p) => p.items) ?? [];
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const newFor = filters.warehouseId ?? me.data?.warehouseIds[0] ?? '';
  return (
    <>
      <div className="row">
        <h1>Документи</h1>
        <span className="spacer" />
        {me.data?.role === 'STOREKEEPER' && (
          <>
            <Link className="btn btn-primary" to={`/documents/new?type=RECEIPT&warehouseId=${newFor}`}>+ Надходження</Link>
            <Link className="btn btn-primary" to={`/documents/new?type=SHIPMENT&warehouseId=${newFor}`}>+ Відвантаження</Link>
            <Link className="btn" to={`/documents/new?type=CELL_MOVE&warehouseId=${newFor}`}>+ Переміщення</Link>
            <Link className="btn" to={`/documents/new?type=TRANSFER&warehouseId=${newFor}`}>+ Переміщення між складами</Link>
            <Link className="btn" to={`/documents/new?type=WRITE_OFF&warehouseId=${newFor}`}>+ Списання</Link>
          </>
        )}
      </div>
      <div className="panel row">
        <label className="field">Склад<WarehouseSelect value={filters.warehouseId ?? ''} onChange={(v) => update('warehouseId', v)} allowAll /></label>
        <label className="field">
          Тип
          <select value={filters.type ?? ''} onChange={(e) => update('type', e.target.value)}>
            <option value="">Усі</option>
            {Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="field">
          Статус
          <select value={filters.status ?? ''} onChange={(e) => update('status', e.target.value)}>
            <option value="">Усі</option>
            {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="field">З<input type="date" value={filters.from ?? ''} onChange={(e) => update('from', e.target.value)} /></label>
        <label className="field">По<input type="date" value={filters.to ?? ''} onChange={(e) => update('to', e.target.value)} /></label>
      </div>
      <QueryState isLoading={docs.isLoading} error={docs.error} isEmpty={!items.length} emptyText="Документів немає" onRetry={() => docs.refetch()}>
        <table>
          <thead>
            <tr><th>Номер</th><th>Тип</th><th>Склад</th><th>Дата</th><th>Статус</th><th className="num">Рядків</th><th>Автор</th></tr>
          </thead>
          <tbody>
            {items.map((d) => (
              <tr key={d.id}>
                <td className="mono"><Link to={`/documents/${d.id}`}>{d.displayNumber}</Link></td>
                <td>{TYPE_LABEL[d.type]}</td>
                <td>{d.targetWarehouseName ? `${d.warehouseName} → ${d.targetWarehouseName}` : d.warehouseName}</td>
                <td>{new Date(d.date).toLocaleDateString('uk-UA')}</td>
                <td><span className={`badge badge-${d.status}`}>{STATUS_LABEL[d.status]}</span></td>
                <td className="num">{d.lineCount}</td>
                <td>{d.authorName}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {docs.hasNextPage && (
          <div className="row" style={{ marginTop: '0.75rem', justifyContent: 'center' }}>
            <button className="btn" onClick={() => docs.fetchNextPage()} disabled={docs.isFetchingNextPage}>
              {docs.isFetchingNextPage ? 'Завантаження…' : 'Показати ще'}
            </button>
          </div>
        )}
      </QueryState>
    </>
  );
}
