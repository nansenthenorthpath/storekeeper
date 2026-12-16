import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, call } from '../../shared/api-client/client';
import { formatMoney, formatQty, unitLabel } from '../../shared/lib/quantity';
import { QueryState } from '../../shared/ui/QueryState';
import { Pager, TableWrap } from '../../shared/ui/TableWrap';

interface Props {
  at: Date;
  warehouseId: string;
  q: string;
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
  onSize: (size: number) => void;
}

export function StockOnDate({ at, warehouseId, q, page, pageSize, onPage, onSize }: Props) {
  const query = { at: at.toISOString(), warehouseId: warehouseId || undefined, q: q || undefined, page, pageSize };
  const report = useQuery({
    queryKey: ['reports', 'stock-on-date', query],
    queryFn: () => call(api.GET('/api/reports/stock-at', { params: { query } })),
    placeholderData: keepPreviousData,
  });
  return (
    <QueryState isLoading={report.isLoading} error={report.error} isEmpty={report.data?.rows.length === 0} emptyText="There was no matching stock at that moment." onRetry={() => report.refetch()}>
      {report.data && (
        <>
          <p className="hint" role="status">Stock as it was on {at.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}. Total value {formatMoney(report.data.totals.value)} UAH</p>
          <TableWrap label="Stock on a date"><table className="cards">
            <thead><tr><th>Product</th><th>Warehouse</th><th>Lot</th><th className="num">On hand</th><th className="num">In transit</th><th className="num">Value, UAH</th></tr></thead>
            <tbody>{report.data.rows.map((r, i) => (
              <tr key={i}>
                <td className="wide" data-label="Product"><div className="mono">{r.sku}</div>{r.name}</td>
                <td data-label="Warehouse">{r.warehouse}</td>
                <td data-label="Lot">{r.lotNumber ?? '—'}</td>
                <td className="num" data-label="On hand">{formatQty(r.qty)} {unitLabel(r.unit)}</td>
                <td className="num" data-label="In transit">{formatQty(r.inTransit)}</td>
                <td className="num" data-label="Value, UAH">{formatMoney(r.value)}</td>
              </tr>
            ))}</tbody>
          </table></TableWrap>
          <Pager page={page} size={pageSize} total={report.data.total} onPage={onPage} onSize={onSize} />
        </>
      )}
    </QueryState>
  );
}
