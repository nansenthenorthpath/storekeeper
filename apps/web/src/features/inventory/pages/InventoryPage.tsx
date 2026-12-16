import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatMoney, formatQty, unitLabel } from '../../../shared/lib/quantity';
import { useLiveRoom } from '../../../shared/lib/realtime/use-live-room';
import { usePageTitle } from '../../../shared/lib/use-page-title';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ErrorBanner } from '../../../shared/ui/ErrorBanner';
import { Pill } from '../../../shared/ui/Pill';
import { QueryState } from '../../../shared/ui/QueryState';
import { Pager, TableWrap } from '../../../shared/ui/TableWrap';
import { useMe } from '../../auth';
import { DifferencesView, inventoryKeys, InventoryView, useDifferences, useInventory, useManagerActions } from '../api';
import { CELL_STATUS, INVENTORY_STATUS } from '../model/labels';

export function InventoryPage() {
  const { id = '' } = useParams();
  const client = useQueryClient();
  const me = useMe();
  const inventory = useInventory(id);
  usePageTitle('Inventory');
  useLiveRoom(`inventory:${id}`, () => void client.invalidateQueries({ queryKey: inventoryKeys.one(id) }));
  return (
    <QueryState isLoading={inventory.isLoading || me.isLoading} error={inventory.data ? null : inventory.error} onRetry={() => inventory.refetch()}>
      {inventory.data && (
        <>
          <div className="row page-head">
            <h1>{inventory.data.warehouseName} <Pill status={INVENTORY_STATUS[inventory.data.status]} /></h1>
            <span className="spacer" />
            <Link to="/inventory">← All inventories</Link>
          </div>
          <div className="panel">
            <div className="row"><strong>{inventory.data.countedCells} of {inventory.data.totalCells} cells counted</strong></div>
            <progress className="count-progress" aria-label="Cells counted" max={inventory.data.totalCells || 1} value={inventory.data.countedCells} />
          </div>
          {me.data?.role === 'MANAGER' ? <Manager inventory={inventory.data} /> : <Counter inventory={inventory.data} />}
        </>
      )}
    </QueryState>
  );
}

function Counter({ inventory }: { inventory: InventoryView }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const pending = inventory.cells.filter((c) => c.status === 'PENDING' && c.code.toLowerCase().includes(search.trim().toLowerCase()));
  const current = Math.min(page, Math.max(1, Math.ceil(pending.length / size)));
  return (
    <div className="panel">
      <input className="count-search" type="search" aria-label="Find a cell" placeholder="Find a cell" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
      {pending.length === 0 && <div className="state state-empty">No cells are waiting for a count</div>}
      <ul className="count-list">
        {pending.slice((current - 1) * size, current * size).map((cell) => {
          const taken = cell.counterName !== null && !cell.mine;
          const body = (
            <>
              <span className="count-tile-main">
                <span className="count-code mono">{cell.code}</span>
                <span className="hint">{cell.countedByMe ? 'You counted this; a recount goes to someone else' : taken ? `${cell.counterName} is counting` : cell.mine ? 'You are counting this' : `Zone ${cell.zone}`}</span>
              </span>
            </>
          );
          return (
            <li key={cell.cellId}>
              {taken || cell.countedByMe || inventory.status !== 'ACTIVE'
                ? <div className="count-tile">{body}</div>
                : <Link className="count-tile count-tile-link" to={`/inventory/${inventory.id}/cells/${cell.cellId}`} aria-label={`Count ${cell.code}`}>{body}</Link>}
            </li>
          );
        })}
      </ul>
      {pending.length > 0 && <Pager page={current} size={size} total={pending.length} onPage={setPage} onSize={(next) => { setSize(next); setPage(1); }} />}
    </div>
  );
}

function Manager({ inventory }: { inventory: InventoryView }) {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [confirm, setConfirm] = useState<'complete' | 'cancel' | null>(null);
  const [costs, setCosts] = useState<Record<string, { unitCost: string; expiresOn: string }>>({});
  const actions = useManagerActions(inventory.id);
  const active = inventory.status === 'ACTIVE';
  const differences = useDifferences(inventory.id, true);
  const current = Math.min(page, Math.max(1, Math.ceil(inventory.cells.length / size)));
  const waiting = inventory.cells.filter((c) => c.status === 'PENDING').length;
  const run = () => {
    const kind = confirm;
    setConfirm(null);
    if (kind === 'cancel') actions.mutate({ kind });
    if (kind === 'complete') {
      actions.mutate({
        kind,
        body: { resolutions: Object.entries(costs).filter(([, v]) => v.unitCost).map(([lineId, v]) => ({ lineId, unitCost: v.unitCost.replace(',', '.'), ...(v.expiresOn ? { expiresOn: v.expiresOn } : {}) })) },
      });
    }
  };
  return (
    <>
      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'cancel' ? 'Cancel this inventory?' : 'Complete this inventory?'}
        message={confirm === 'cancel' ? 'All counts are discarded and stock is not changed.' : 'The differences below are posted as one adjustment document. This changes stock.'}
        confirmLabel={confirm === 'cancel' ? 'Cancel inventory' : 'Complete and adjust'}
        cancelLabel="Back"
        destructive={confirm === 'cancel'}
        onConfirm={run}
        onCancel={() => setConfirm(null)}
      />
      {actions.error ? <ErrorBanner error={actions.error} failed="Action not completed" /> : null}
      {inventory.adjustmentDocumentId && <div className="banner row">Stock was adjusted by this inventory.<span className="spacer" /><Link to={`/documents/${inventory.adjustmentDocumentId}`}>Open the adjustment</Link></div>}
      <div className="panel">
        <h2>Cells</h2>
        <TableWrap label="Cells"><table className="cards">
          <thead><tr><th>Cell</th><th>State</th><th>Counting now</th><th /></tr></thead>
          <tbody>
            {inventory.cells.slice((current - 1) * size, current * size).map((cell) => (
              <tr key={cell.cellId}>
                <td className="mono" data-label="Cell">{cell.code}</td>
                <td data-label="State"><Pill status={cell.held ? { tone: 'warn', label: 'Count hold' } : CELL_STATUS[cell.status]} /></td>
                <td data-label="Counting now">{cell.counterName ?? '—'}</td>
                <td className="wide">
                  {active && (
                    <div className="row count-actions">
                      {cell.status !== 'PENDING' && <button className="btn btn-small" type="button" onClick={() => actions.mutate({ kind: 'recount', cellId: cell.cellId })}>Recount</button>}
                      {cell.status === 'PENDING' && <button className="btn btn-small" type="button" onClick={() => actions.mutate({ kind: 'exclude', cellId: cell.cellId })}>Exclude</button>}
                      {cell.status === 'PENDING' && <button className="btn btn-small" type="button" onClick={() => actions.mutate({ kind: cell.held ? 'unhold' : 'hold', cellId: cell.cellId })}>{cell.held ? 'Unfreeze' : 'Freeze 30 min'}</button>}
                      {cell.counterName && <button className="btn btn-small" type="button" onClick={() => actions.mutate({ kind: 'release', cellId: cell.cellId })}>Release</button>}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table></TableWrap>
        <Pager page={current} size={size} total={inventory.cells.length} onPage={setPage} onSize={(next) => { setSize(next); setPage(1); }} />
      </div>
      <Differences data={differences.data} active={active} costs={costs} setCosts={setCosts} onChoose={(cellId, attemptId) => actions.mutate({ kind: 'choose', cellId, attemptId })} />
      {active && (
        <div className="row editor-actions">
          {waiting > 0 && <span className="hint">{waiting} {waiting === 1 ? 'cell is' : 'cells are'} not counted yet. Count or exclude {waiting === 1 ? 'it' : 'them'} to complete.</span>}
          <span className="spacer" />
          <button className="btn btn-danger" type="button" disabled={actions.isPending} onClick={() => setConfirm('cancel')}>Cancel inventory</button>
          <button className="btn btn-primary" type="button" disabled={actions.isPending || waiting > 0} onClick={() => setConfirm('complete')}>Complete</button>
        </div>
      )}
    </>
  );
}

type Costs = Record<string, { unitCost: string; expiresOn: string }>;

function Differences({ data, active, costs, setCosts, onChoose }: { data?: DifferencesView; active: boolean; costs: Costs; setCosts: (next: Costs) => void; onChoose: (cellId: string, attemptId: string) => void }) {
  if (!data || data.cells.length === 0) return null;
  const rows = data.rows.filter((r) => r.diff !== '0');
  const recounted = data.cells.filter((c) => c.attempts.length > 1);
  const set = (id: string, patch: Partial<Costs[string]>) => setCosts({ ...costs, [id]: { unitCost: '', expiresOn: '', ...costs[id], ...patch } });
  return (
    <div className="panel">
      <h2>Differences</h2>
      <p className="hint">Shortage {formatMoney(data.shortage)} UAH · Surplus {formatMoney(data.surplus)} UAH</p>
      {recounted.map((cell) => (
        <label className="field count-choice" key={cell.cellId}>
          Result used for {cell.code}
          <select disabled={!active} value={cell.attempts.find((a) => a.chosen)?.id} onChange={(e) => onChoose(cell.cellId, e.target.value)}>
            {cell.attempts.map((a) => <option key={a.id} value={a.id}>{a.counterName}, {new Date(a.submittedAt).toLocaleString('en-GB')}</option>)}
          </select>
        </label>
      ))}
      {rows.length === 0 ? <div className="state state-empty">Everything counted so far matches</div> : (
        <TableWrap label="Differences"><table className="cards">
          <thead><tr><th>Cell</th><th>Product</th><th className="num">Book</th><th className="num">Counted</th><th className="num">Difference</th><th className="num">UAH</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.lineId} className={row.short ? 'line-error' : undefined}>
                <td className="mono" data-label="Cell">{row.cellCode}</td>
                <td className="wide" data-label="Product">
                  <div className="mono">{row.sku}</div>{row.productName}{row.lotNumber ? ` · lot ${row.lotNumber}` : ''}
                  {row.short && <div className="line-message">Part of this stock is reserved. Release the reservation or order a recount.</div>}
                  {row.needsCost && active && (
                    <div className="row count-cost">
                      <label className="field">Unit cost, UAH<input inputMode="decimal" value={costs[row.lineId]?.unitCost ?? ''} onChange={(e) => set(row.lineId, { unitCost: e.target.value })} /></label>
                      {row.isBatch && <label className="field">Expiry date<input type="date" value={costs[row.lineId]?.expiresOn ?? ''} onChange={(e) => set(row.lineId, { expiresOn: e.target.value })} /></label>}
                    </div>
                  )}
                </td>
                <td className="num" data-label="Book">{formatQty(row.book)} {unitLabel(row.unit)}</td>
                <td className="num" data-label="Counted">{formatQty(row.counted)} {unitLabel(row.unit)}</td>
                <td className="num" data-label="Difference">{row.diff.startsWith('-') ? '−' : '+'}{formatQty(row.diff.replace('-', ''))} {unitLabel(row.unit)}</td>
                <td className="num" data-label="UAH">{row.amount === null ? '—' : formatMoney(row.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table></TableWrap>
      )}
    </div>
  );
}
