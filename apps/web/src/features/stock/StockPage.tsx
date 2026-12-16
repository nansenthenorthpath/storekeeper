import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Fragment, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, call } from '../../shared/api-client/client';
import { formatMoney, formatQty, unitLabel } from '../../shared/lib/quantity';
import { useDebounced } from '../../shared/lib/use-debounced';
import { usePageTitle } from '../../shared/lib/use-page-title';
import { QueryState } from '../../shared/ui/QueryState';
import { WarehouseSelect } from '../catalog';

export const stockKeys = { list: (query: object) => ['stock', query] as const };

export function StockPage() {
  usePageTitle('Залишки');
  const [params, setParams] = useSearchParams();
  const warehouseId = params.get('warehouseId') ?? '';
  const page = Number(params.get('page') ?? '1');
  const [text, setText] = useState(params.get('q') ?? '');
  const q = useDebounced(text.trim(), 300);
  const [open, setOpen] = useState<string | null>(null);
  const query = { warehouseId: warehouseId || undefined, q: q || undefined, page, pageSize: 50 };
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

  const pages = stock.data ? Math.max(1, Math.ceil(stock.data.total / stock.data.pageSize)) : 1;
  return (
    <>
      <h1>Залишки</h1>
      <div className="panel row">
        <label className="field">Склад<WarehouseSelect value={warehouseId} onChange={(id) => update({ warehouseId: id })} allowAll /></label>
        <label className="field" style={{ flex: 1 }}>
          Товар
          <input
            value={text}
            placeholder="Назва, артикул або штрихкод"
            onChange={(e) => {
              setText(e.target.value);
              update({ q: e.target.value.trim() });
            }}
          />
        </label>
      </div>
      <QueryState isLoading={stock.isLoading} error={stock.error} isEmpty={stock.data?.items.length === 0} emptyText="Залишків не знайдено" onRetry={() => stock.refetch()}>
        <table>
          <thead>
            <tr>
              <th>Артикул</th><th>Товар</th><th>Склад</th>
              <th className="num">Фактично</th><th className="num">Резерв</th><th className="num">Доступно</th><th className="num">В дорозі</th>
            </tr>
          </thead>
          <tbody>
            {stock.data?.items.map((item) => {
              const key = `${item.warehouseId}:${item.productId}`;
              return (
                <Fragment key={key}>
                  <tr className="clickable" onClick={() => setOpen(open === key ? null : key)} aria-expanded={open === key}>
                    <td className="mono">{open === key ? '▾' : '▸'} {item.sku}</td>
                    <td>{item.name}</td>
                    <td>{item.warehouseName}</td>
                    <td className="num">{formatQty(item.onHand)} {unitLabel(item.unit)}</td>
                    <td className="num">{formatQty(item.reserved)}</td>
                    <td className="num">
                      <strong>{formatQty(item.available)}</strong>
                      {item.blocked !== '0' && <div className="stock-note">з них заблоковано {formatQty(item.blocked)}</div>}
                      {item.expired !== '0' && <div className="stock-note">з них прострочено {formatQty(item.expired)}</div>}
                    </td>
                    <td className="num">{formatQty(item.inTransit)}</td>
                  </tr>
                  {open === key &&
                    (item.lots.length ? (
                      item.lots.map((lot) => (
                        <tr className="sub" key={`${lot.cellId}:${lot.lotId}`}>
                          <td className="mono">↳ {lot.cellCode}</td>
                          <td>
                            {lot.implicit ? 'без партії' : `партія ${lot.number}`}{lot.expiresOn ? ` · до ${new Date(lot.expiresOn).toLocaleDateString('uk-UA')}` : ''}
                            {lot.cellBlocked && <span className="badge badge-danger">комірка заблокована</span>}
                            {lot.expired && <span className="badge badge-danger">прострочено</span>}
                          </td>
                          <td className="hint">собівартість {formatMoney(lot.unitCost)} грн</td>
                          <td className="num">{formatQty(lot.qty)}</td>
                          <td className="num">{formatQty(lot.reserved)}</td>
                          <td className="num">{formatQty(lot.available)}</td>
                          <td />
                        </tr>
                      ))
                    ) : (
                      <tr className="sub"><td colSpan={7} className="hint">Товару на складі немає</td></tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        <div className="row" style={{ marginTop: '0.75rem' }}>
          <span className="hint">Знайдено: {stock.data?.total ?? 0}</span>
          <span className="spacer" />
          <button className="btn btn-small" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}>← Назад</button>
          <span className="hint">{page} / {pages}</span>
          <button className="btn btn-small" disabled={page >= pages} onClick={() => update({ page: String(page + 1) })}>Далі →</button>
        </div>
      </QueryState>
    </>
  );
}
