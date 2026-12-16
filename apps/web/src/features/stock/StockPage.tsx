import { Thumb } from '../../shared/ui/motion';
import { pageSizeFrom } from '../../shared/lib/paging';
import { Pager, TableWrap } from '../../shared/ui/TableWrap';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Fragment, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, call } from '../../shared/api-client/client';
import { formatMoney, formatQty, unitLabel } from '../../shared/lib/quantity';
import { useDebounced } from '../../shared/lib/use-debounced';
import { cellStatus, expiryStatus, inTransitStatus, reservedStatus, stockStatus } from '../../shared/lib/status';
import { usePageTitle } from '../../shared/lib/use-page-title';
import { Pill } from '../../shared/ui/Pill';
import { QueryState } from '../../shared/ui/QueryState';
import { WarehouseSelect } from '../catalog';
import { useMe } from '../auth';
import { StockOnDate } from './StockOnDate';

const STATUS_FILTERS = [
  { value: '', label: 'All' },
  { value: 'low', label: 'Low stock' },
  { value: 'out', label: 'Out of stock' },
] as const;

export const stockKeys = { list: (query: object) => ['stock', query] as const };

export function StockPage() {
  usePageTitle('Stock');
  const [params, setParams] = useSearchParams();
  const warehouseId = params.get('warehouseId') ?? '';
  const page = Number(params.get('page') ?? '1');
  const [text, setText] = useState(params.get('q') ?? '');
  const q = useDebounced(text.trim(), 300);
  const [open, setOpen] = useState<string | null>(null);
  const me = useMe();
  const manager = me.data?.role === 'MANAGER';
  const atText = manager ? (params.get('at') ?? '') : '';
  const at = atText && !Number.isNaN(new Date(atText).getTime()) ? new Date(atText) : null;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const status = STATUS_FILTERS.find((f) => f.value === params.get('status'))?.value ?? '';
  const pageSize = pageSizeFrom(params.get('rows'));
  const inPanel = [warehouseId, q, atText].filter(Boolean).length;
  const active = inPanel + (status ? 1 : 0);
  const clear = () => {
    setText('');
    setParams(params.get('rows') ? { rows: String(pageSize) } : {}, { replace: true });
  };
  const query = { warehouseId: warehouseId || undefined, q: q || undefined, status: status || undefined, page, pageSize };
  const stock = useQuery({
    queryKey: stockKeys.list(query),
    queryFn: () => call(api.GET('/api/stock', { params: { query } })),
    placeholderData: keepPreviousData,
  });

  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };

  return (
    <>
      <h1 className="visually-hidden">Stock</h1>
      <div className="toolbar">
        <fieldset className="stock-status">
          <legend className="visually-hidden">Stock level</legend>
          <div className="segmented">
            {STATUS_FILTERS.map((f) => (
              <label key={f.value}>
                {status === f.value && <Thumb id="thumb-stock-status" />}
                <input type="radio" name="stock-status" checked={status === f.value} onChange={() => update({ status: f.value })} />
                <span>{f.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <button type="button" className="btn phone-only" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
          {inPanel ? `Filters (${inPanel})` : 'Filters'}
        </button>
      </div>
      <div className="panel row filters" data-open={filtersOpen}>
        <label className="field">Warehouse<WarehouseSelect value={warehouseId} onChange={(id) => update({ warehouseId: id })} allowAll /></label>
        <label className="field" style={{ flex: 1 }}>
          Product
          <input
            value={text}
            placeholder="Name, SKU or barcode"
            onChange={(e) => {
              setText(e.target.value);
              update({ q: e.target.value.trim() });
            }}
          />
        </label>
        {manager && (
          <label className="field">On date<input type="datetime-local" value={atText} onChange={(e) => update({ at: e.target.value })} /></label>
        )}
        {active > 0 && (
          <button type="button" className="btn btn-ghost filters-clear" onClick={clear}>
            Clear filters
          </button>
        )}
      </div>
      {at ? (
        <StockOnDate at={at} warehouseId={warehouseId} q={q} page={page} pageSize={pageSize} onPage={(next) => update({ page: String(next) })} onSize={(size) => update({ rows: String(size) })} />
      ) : (
      <QueryState isLoading={stock.isLoading} error={stock.error} isEmpty={stock.data?.items.length === 0} emptyText={active ? 'No stock matches these filters.' : 'Stock will appear after the first posted receipt.'} onRetry={() => stock.refetch()}>
        <TableWrap label="Stock"><table className="cards stock-list">
          <thead>
            <tr>
              <th>SKU</th><th>Product</th><th>Warehouse</th>
              <th className="num">On hand</th><th className="num">Reserved</th><th className="num">Available</th><th className="num">In transit</th>
            </tr>
          </thead>
          <tbody>
            {stock.data?.items.map((item) => {
              const key = `${item.warehouseId}:${item.productId}`;
              return (
                <Fragment key={key}>
                  <tr>
                    <td className="wide">
                      <button type="button" className="btn btn-small btn-ghost mono" aria-expanded={open === key} aria-label={`${item.sku}: lots and cells`} onClick={() => setOpen(open === key ? null : key)}>
                        <span aria-hidden="true">{open === key ? '▾' : '▸'}</span> {item.sku}
                      </button>
                    </td>
                    <td className="wide">
                      {item.name}
                      <div className="pills">
                        <Pill status={stockStatus(item)} />
                        {item.reserved !== '0' && <Pill status={reservedStatus} />}
                        {item.inTransit !== '0' && <Pill status={inTransitStatus} />}
                      </div>
                    </td>
                    <td className="wide" data-label="Warehouse">{item.warehouseName}</td>
                    <td className="num" data-label="On hand">{formatQty(item.onHand)} {unitLabel(item.unit)}</td>
                    <td className="num" data-label="Reserved">{formatQty(item.reserved)}</td>
                    <td className="num" data-label="Available">
                      <strong>{formatQty(item.available)}</strong>
                      {item.blocked !== '0' && <div className="hint">of which blocked {formatQty(item.blocked)}</div>}
                      {item.expired !== '0' && <div className="hint">of which expired {formatQty(item.expired)}</div>}
                    </td>
                    <td className="num" data-label="In transit">{formatQty(item.inTransit)}</td>
                  </tr>
                  {open === key &&
                    (item.lots.length ? (
                      item.lots.map((lot) => (
                        <tr className="sub" key={`${lot.cellId}:${lot.lotId}`}>
                          <td className="mono wide">↳ {lot.cellCode}</td>
                          <td className="wide">
                            {lot.implicit ? 'no lot' : `lot ${lot.number}`}{lot.expiresOn ? ` · until ${new Date(lot.expiresOn).toLocaleDateString('en-GB')}` : ''}
                            <div className="pills">
                              {[cellStatus({ isBlocked: lot.cellBlocked }), expiryStatus(lot, item.timeZone)].map((status) => status && <Pill key={status.label} status={status} />)}
                            </div>
                          </td>
                          <td className="hint wide">cost {formatMoney(lot.unitCost)} UAH</td>
                          <td className="num" data-label="On hand">{formatQty(lot.qty)}</td>
                          <td className="num" data-label="Reserved">{formatQty(lot.reserved)}</td>
                          <td className="num" data-label="Available">{formatQty(lot.available)}</td>
                          <td />
                        </tr>
                      ))
                    ) : (
                      <tr className="sub"><td colSpan={7} className="hint">None of this product in the warehouse</td></tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
        </table></TableWrap>
        <Pager page={page} size={pageSize} total={stock.data?.total ?? 0} onPage={(next) => update({ page: String(next) })} onSize={(size) => update({ rows: String(size) })} />
      </QueryState>
      )}
    </>
  );
}
