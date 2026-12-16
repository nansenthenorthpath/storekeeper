import { LeaveDialog } from '../../shared/ui/ConfirmDialog';
import { TableWrap } from '../../shared/ui/TableWrap';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import { ApiError } from '../../shared/api-client/client';
import { formatQty, unitLabel } from '../../shared/lib/quantity';
import { session } from '../../shared/lib/session';
import { ErrorBanner } from '../../shared/ui/ErrorBanner';
import { useCells } from '../catalog';
import { documentKeys, DocumentView, receiveDocument } from './api';
import { lineProblemText } from './model/line-problem';
import { receiveBody, receiveRowErrors, shippedLots, shortage } from './model/receive';

export function ReceivePanel({ document }: { document: DocumentView }) {
  const client = useQueryClient();
  const cells = useCells(document.targetWarehouseId ?? undefined);
  const storageCells = cells.data?.filter((c) => c.kind === 'STORAGE') ?? [];
  const [rows, setRows] = useState(() => shippedLots(document.lines).map((lot) => ({ ...lot, shipped: lot.qty, cellId: '' })));
  const [attempted, setAttempted] = useState(false);
  const dirty = rows.some((row) => row.qty !== row.shipped || row.cellId !== '');
  const blocker = useBlocker(({ nextLocation }) => dirty && session.token() !== null && nextLocation.pathname !== '/login');
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const action = useMutation({
    mutationFn: () => receiveDocument(document.id, receiveBody(rows)),
    onSuccess: (updated) => {
      client.setQueryData(documentKeys.one(updated.id), updated);
      void client.invalidateQueries({ queryKey: ['stock'] });
      void client.invalidateQueries({ queryKey: documentKeys.all, refetchType: 'none' });
    },
  });
  const problems = action.error instanceof ApiError ? (action.error.details?.lines ?? []) : [];
  const update = (index: number, patch: { qty: string } | { cellId: string }) => {
    action.reset();
    setRows(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };
  const confirm = () => {
    setAttempted(true);
    if (rows.some((row) => Object.keys(receiveRowErrors(row)).length > 0)) return;
    action.mutate();
  };
  return (
    <div className="panel" style={{ marginTop: '1rem' }}>
      <LeaveDialog blocker={blocker} />
      <h2>Receiving</h2>
      {problems.length ? (
        <div className="banner banner-error" role="alert">Not received. Fix the marked lines.</div>
      ) : (
        <ErrorBanner error={action.error} />
      )}
      <TableWrap label="Lots to receive"><table className="cards">
        <thead>
          <tr><th>Product · lot</th><th className="num">Shipped</th><th className="num">On hand</th><th>Cell</th><th className="num">Shortage</th></tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const errors = receiveRowErrors(row);
            const shown = attempted ? errors : errors.qty ? { qty: errors.qty } : {};
            const server = problems.filter((p) => p.index === index);
            const missing = errors.qty ? null : shortage(row.shipped, row.qty);
            return (
              <tr key={row.lotId} className={server.length ? 'line-error' : undefined}>
                <td className="wide">
                  <div className="mono">{row.sku}</div>
                  <div>{row.productName}</div>
                  <div className="hint">
                    {row.lotNumber}
                    {row.expiresOn ? ` · until ${new Date(row.expiresOn).toLocaleDateString('en-GB')}` : ''}
                  </div>
                  {server.map((p) => <div key={p.code} className="line-message" role="alert">{lineProblemText(p)}</div>)}
                </td>
                <td className="num" data-label="Shipped">{formatQty(row.shipped)} {unitLabel(row.unit)}</td>
                <td className="num" data-label="Received">
                  <input
                    inputMode={row.unit === 'KG' ? 'decimal' : 'numeric'}
                    aria-label={`Received quantity, lot ${row.lotNumber}`}
                    value={row.qty}
                    onChange={(e) => update(index, { qty: e.target.value })}
                    aria-invalid={Boolean(shown.qty)}
                    className="qty-input"
                    disabled={action.isPending}
                  />{' '}
                  {unitLabel(row.unit)}
                  {shown.qty && <div className="line-message">{shown.qty}</div>}
                </td>
                <td data-label="Cell">
                  <select
                    aria-label={`Cell, lot ${row.lotNumber}`}
                    value={row.cellId}
                    onChange={(e) => update(index, { cellId: e.target.value })}
                    aria-invalid={Boolean(shown.cellId)}
                    disabled={action.isPending}
                  >
                    <option value="">—</option>
                    {storageCells.map((c) => <option key={c.id} value={c.id}>{c.code}{c.isBlocked ? ' (blocked)' : ''}</option>)}
                  </select>
                  {shown.cellId && <div className="line-message">{shown.cellId}</div>}
                </td>
                <td className="num" data-label="Shortage">{missing === null ? '—' : missing === '0' ? '—' : <strong>{formatQty(missing)} {unitLabel(row.unit)}</strong>}</td>
              </tr>
            );
          })}
        </tbody>
      </table></TableWrap>
      <div className="row" style={{ marginTop: '0.75rem' }}>
        <span className="hint">
          {rows.some((row) => (shortage(row.shipped, row.qty) ?? '0') !== '0') ? 'A discrepancy report will be created for the shortage.' : ''}
        </span>
        <span className="spacer" />
        <button className="btn btn-primary" onClick={confirm} disabled={action.isPending}>
          {action.isPending ? 'Receiving…' : 'Confirm receipt'}
        </button>
      </div>
    </div>
  );
}
