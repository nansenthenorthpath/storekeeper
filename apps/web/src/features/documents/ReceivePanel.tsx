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
    if (blocker.state !== 'blocked') return;
    if (window.confirm('Є незбережені зміни. Покинути сторінку без збереження?')) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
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
      <h2>Приймання</h2>
      {problems.length ? (
        <div className="banner banner-error" role="alert">Приймання не виконано. Виправте позначені рядки.</div>
      ) : (
        <ErrorBanner error={action.error} />
      )}
      <table>
        <thead>
          <tr><th>Товар · партія</th><th className="num">Відправлено</th><th className="num">Фактично</th><th>Комірка</th><th className="num">Нестача</th></tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const errors = receiveRowErrors(row);
            const shown = attempted ? errors : errors.qty ? { qty: errors.qty } : {};
            const server = problems.filter((p) => p.index === index);
            const missing = errors.qty ? null : shortage(row.shipped, row.qty);
            return (
              <tr key={row.lotId} className={server.length ? 'line-error' : undefined}>
                <td>
                  <div className="mono">{row.sku}</div>
                  <div>{row.productName}</div>
                  <div className="hint">
                    {row.lotNumber}
                    {row.expiresOn ? ` · до ${new Date(row.expiresOn).toLocaleDateString('uk-UA')}` : ''}
                  </div>
                  {server.map((p) => <div key={p.code} className="line-message" role="alert">{lineProblemText(p)}</div>)}
                </td>
                <td className="num">{formatQty(row.shipped)} {unitLabel(row.unit)}</td>
                <td className="num">
                  <input
                    inputMode={row.unit === 'KG' ? 'decimal' : 'numeric'}
                    aria-label={`Фактична кількість, партія ${row.lotNumber}`}
                    value={row.qty}
                    onChange={(e) => update(index, { qty: e.target.value })}
                    aria-invalid={Boolean(shown.qty)}
                    style={{ width: '7rem', textAlign: 'right' }}
                    disabled={action.isPending}
                  />{' '}
                  {unitLabel(row.unit)}
                  {shown.qty && <div className="line-message">{shown.qty}</div>}
                </td>
                <td>
                  <select
                    aria-label={`Комірка, партія ${row.lotNumber}`}
                    value={row.cellId}
                    onChange={(e) => update(index, { cellId: e.target.value })}
                    aria-invalid={Boolean(shown.cellId)}
                    disabled={action.isPending}
                  >
                    <option value="">—</option>
                    {storageCells.map((c) => <option key={c.id} value={c.id}>{c.code}{c.isBlocked ? ' (заблокована)' : ''}</option>)}
                  </select>
                  {shown.cellId && <div className="line-message">{shown.cellId}</div>}
                </td>
                <td className="num">{missing === null ? '—' : missing === '0' ? '—' : <strong>{formatQty(missing)} {unitLabel(row.unit)}</strong>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="row" style={{ marginTop: '0.75rem' }}>
        <span className="hint">
          {rows.some((row) => (shortage(row.shipped, row.qty) ?? '0') !== '0') ? 'На нестачу буде складено акт розбіжностей.' : ''}
        </span>
        <span className="spacer" />
        <button className="btn btn-primary" onClick={confirm} disabled={action.isPending}>
          {action.isPending ? 'Приймання…' : 'Підтвердити приймання'}
        </button>
      </div>
    </div>
  );
}
