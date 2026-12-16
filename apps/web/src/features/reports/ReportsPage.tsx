import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ReactNode, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, call, Schemas } from '../../shared/api-client/client';
import { formatMoney, formatQty, unitLabel } from '../../shared/lib/quantity';
import { pageSizeFrom } from '../../shared/lib/paging';
import { session } from '../../shared/lib/session';
import { usePageTitle } from '../../shared/lib/use-page-title';
import { QueryState } from '../../shared/ui/QueryState';
import { Pager, TableWrap } from '../../shared/ui/TableWrap';
import { useToast } from '../../shared/ui/Toast';
import { WarehouseSelect } from '../catalog';
import { reportQuery, ReportTab } from './model/query';

const TABS: Array<{ id: ReportTab; label: string; path: string }> = [
  { id: 'stock', label: 'Stock on a date', path: 'stock-at' },
  { id: 'turnover', label: 'Turnover', path: 'turnover' },
  { id: 'expiring', label: 'Expiring', path: 'expiring' },
  { id: 'below-min', label: 'Below minimum', path: 'below-min' },
];

type Data = Schemas['StockAtReport'] | Schemas['TurnoverReport'] | Schemas['ExpiringReport'] | Schemas['BelowMinReport'];

async function download(path: string, query: object, toast: (o: { message: string; tone?: 'danger' }) => void) {
  const params = new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]));
  const response = await fetch(`/api/reports/${path}/csv?${params}`, { headers: { authorization: `Bearer ${session.token()}` } }).catch(() => null);
  if (!response?.ok) return toast({ message: 'Export failed. Try again.', tone: 'danger' });
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = `${path}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function load(tab: ReportTab, query: object): Promise<Data> {
  const params = { params: { query } };
  if (tab === 'stock') return call(api.GET('/api/reports/stock-at', params));
  if (tab === 'turnover') return call(api.GET('/api/reports/turnover', params));
  if (tab === 'expiring') return call(api.GET('/api/reports/expiring', params));
  return call(api.GET('/api/reports/below-min', params));
}

function Product({ sku, name }: { sku: string; name: string }) {
  return <td className="wide" data-label="Product"><div className="mono">{sku}</div>{name}</td>;
}

function Num({ label, children }: { label: string; children: ReactNode }) {
  return <td className="num" data-label={label}>{children}</td>;
}

const FLOWS = [
  ['opening', 'Opening'], ['receipts', 'Receipts'], ['shipments', 'Shipments'], ['writeOffs', 'Write-offs'],
  ['transfersIn', 'Transfers in'], ['transfersOut', 'Transfers out'], ['adjustments', 'Adjustments'], ['closing', 'Closing'],
] as const;

function Table({ tab, data }: { tab: ReportTab; data: Data }) {
  if (tab === 'stock') {
    const report = data as Schemas['StockAtReport'];
    return (
      <>
        <p className="hint">Total value {formatMoney(report.totals.value)} UAH</p>
        <TableWrap label="Stock on a date"><table className="cards">
          <thead><tr><th>Product</th><th>Warehouse</th><th>Lot</th><th className="num">Quantity</th><th className="num">In transit</th><th className="num">Value, UAH</th></tr></thead>
          <tbody>{report.rows.map((r, i) => (
            <tr key={i}>
              <Product sku={r.sku} name={r.name} />
              <td data-label="Warehouse">{r.warehouse}</td>
              <td data-label="Lot">{r.lotNumber ?? '—'}</td>
              <Num label="Quantity">{formatQty(r.qty)} {unitLabel(r.unit)}</Num>
              <Num label="In transit">{formatQty(r.inTransit)}</Num>
              <Num label="Value, UAH">{formatMoney(r.value)}</Num>
            </tr>
          ))}</tbody>
        </table></TableWrap>
      </>
    );
  }
  if (tab === 'turnover') {
    const report = data as Schemas['TurnoverReport'];
    return (
      <>
        <p className="hint">All rows, UAH: {FLOWS.map(([key, label]) => `${label.toLowerCase()} ${formatMoney(report.totals[key])}`).join(' · ')}</p>
        <TableWrap label="Turnover"><table className="cards">
          <thead><tr><th>Product</th><th>Warehouse</th>{FLOWS.map(([key, label]) => <th key={key} className="num">{label}</th>)}</tr></thead>
          <tbody>{report.rows.map((r, i) => (
            <tr key={i}>
              <Product sku={r.sku} name={r.name} />
              <td data-label="Warehouse">{r.warehouse}</td>
              {FLOWS.map(([key, label]) => (
                <Num key={key} label={label}>{formatQty(r[key].qty)} {unitLabel(r.unit)}<div className="hint">{formatMoney(r[key].amount)}</div></Num>
              ))}
            </tr>
          ))}</tbody>
        </table></TableWrap>
      </>
    );
  }
  if (tab === 'expiring') {
    const report = data as Schemas['ExpiringReport'];
    return (
      <>
        <p className="hint">Total value {formatMoney(report.totals.value)} UAH</p>
        <TableWrap label="Expiring"><table className="cards">
          <thead><tr><th>Product</th><th>Warehouse</th><th>Lot</th><th>Expires</th><th className="num">Quantity</th><th className="num">Value, UAH</th></tr></thead>
          <tbody>{report.rows.map((r, i) => (
            <tr key={i}>
              <Product sku={r.sku} name={r.name} />
              <td data-label="Warehouse">{r.warehouse}</td>
              <td data-label="Lot">{r.lotNumber}</td>
              <td data-label="Expires">{new Date(r.expiresOn).toLocaleDateString('en-GB')}</td>
              <Num label="Quantity">{formatQty(r.qty)} {unitLabel(r.unit)}</Num>
              <Num label="Value, UAH">{formatMoney(r.value)}</Num>
            </tr>
          ))}</tbody>
        </table></TableWrap>
      </>
    );
  }
  const report = data as Schemas['BelowMinReport'];
  return (
    <TableWrap label="Below minimum"><table className="cards">
      <thead><tr><th>Product</th><th>Warehouse</th><th className="num">Available</th><th className="num">Minimum</th><th className="num">Missing</th></tr></thead>
      <tbody>{report.rows.map((r, i) => (
        <tr key={i}>
          <Product sku={r.sku} name={r.name} />
          <td data-label="Warehouse">{r.warehouse}</td>
          <Num label="Available">{formatQty(r.available)} {unitLabel(r.unit)}</Num>
          <Num label="Minimum">{formatQty(r.minQty)} {unitLabel(r.unit)}</Num>
          <Num label="Missing">{formatQty(r.missing)} {unitLabel(r.unit)}</Num>
        </tr>
      ))}</tbody>
    </table></TableWrap>
  );
}

export function ReportsPage() {
  usePageTitle('Reports');
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.id === params.get('tab')) ?? TABS[0]!;
  const [now] = useState(() => new Date());
  const filters = reportQuery(tab.id, params, now);
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSize = pageSizeFrom(params.get('rows'));
  const report = useQuery({
    queryKey: ['reports', tab.id, filters, page, pageSize],
    queryFn: () => load(tab.id, { ...filters, page, pageSize }),
    placeholderData: (previous, query) => (query?.queryKey[1] === tab.id ? keepPreviousData(previous) : undefined),
  });
  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    next.delete('page');
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next, { replace: true });
  };
  return (
    <>
      <h1 className="visually-hidden">Reports</h1>
      <nav className="report-tabs" aria-label="Reports">
        {TABS.map((t) => (
          <Link key={t.id} className="btn btn-small" to={`/reports?tab=${t.id}`} aria-current={t.id === tab.id ? 'page' : undefined}>{t.label}</Link>
        ))}
      </nav>
      <div className="panel row">
        <label className="field">
          Warehouse
          <WarehouseSelect value={params.get('warehouse') ?? ''} onChange={(warehouse) => update({ warehouse })} allowAll />
        </label>
        {tab.id === 'stock' && (
          <label className="field">Date and time (empty for now)<input type="datetime-local" value={params.get('at') ?? ''} onChange={(e) => update({ at: e.target.value })} /></label>
        )}
        {tab.id === 'turnover' && (
          <>
            <label className="field">From<input type="date" value={filters.from} onChange={(e) => update({ from: e.target.value })} /></label>
            <label className="field">To<input type="date" value={filters.to} onChange={(e) => update({ to: e.target.value })} /></label>
          </>
        )}
        {tab.id === 'expiring' && (
          <label className="field">Within, days<input type="number" min={0} max={3650} value={params.get('days') ?? '30'} onChange={(e) => update({ days: e.target.value })} /></label>
        )}
        <span className="spacer" />
        <button type="button" className="btn" onClick={() => void download(tab.path, filters, toast)}>Export CSV</button>
      </div>
      <div className="panel">
        <QueryState isLoading={report.isLoading} error={report.error} onRetry={() => report.refetch()} isEmpty={report.data?.rows.length === 0} emptyText="Nothing to show for these filters">
          {report.data && (
            <>
              <Table tab={tab.id} data={report.data} />
              <Pager page={page} size={pageSize} total={report.data.total} onPage={(next) => { const p = new URLSearchParams(params); p.set('page', String(next)); setParams(p, { replace: true }); }} onSize={(size) => update({ rows: String(size) })} />
            </>
          )}
        </QueryState>
      </div>
    </>
  );
}
