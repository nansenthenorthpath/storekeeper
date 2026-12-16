import { TableWrap } from '../../shared/ui/TableWrap';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { Link, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError, call } from '../../shared/api-client/client';
import { addQty, formatMoney, formatQty, unitLabel } from '../../shared/lib/quantity';
import { session } from '../../shared/lib/session';
import { documentStatus } from '../../shared/lib/status';
import { usePageTitle } from '../../shared/lib/use-page-title';
import { text } from '../../shared/i18n/text';
import { ConfirmDialog, LeaveDialog } from '../../shared/ui/ConfirmDialog';
import { ErrorBanner } from '../../shared/ui/ErrorBanner';
import { Pill } from '../../shared/ui/Pill';
import { useToast } from '../../shared/ui/Toast';
import { QueryState } from '../../shared/ui/QueryState';
import { useMe } from '../auth';
import { Product, ProductSearch, useCells, useWarehouses } from '../catalog';
import {
  createDocument,
  deleteDocument,
  documentKeys,
  DocumentType,
  DocumentView,
  postDocument,
  reserveDocument,
  shipDocument,
  submitDocument,
  TYPE_LABEL,
  updateDocument,
  useDocument,
} from './api';
import { documentSchema, FormValues, fromDocument, toLineInput } from './model/document-form';
import { ManagerActions } from './ManagerActions';
import { ReceivePanel } from './ReceivePanel';
import { ReservationActions } from './ReservationActions';
import { TargetWarehouseField } from './TargetWarehouseField';
import { TransferDetails } from './TransferDetails';
import { canReceive, targetError } from './model/transfer';
import { lineProblemText } from './model/line-problem';
import { scanIntoLines } from './model/scan-line';

export function DocumentEditorPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const doc = useDocument(id);
  if (!id) {
    const type = (params.get('type') as DocumentType) ?? 'RECEIPT';
    return <Editor key={`new-${type}`} type={type} warehouseId={params.get('warehouseId') ?? ''} />;
  }
  return (
    <QueryState isLoading={doc.isLoading} error={doc.error} onRetry={() => doc.refetch()}>
      {doc.data &&
        (doc.data.status === 'DRAFT' ? (
          <Editor key={doc.data.id} type={doc.data.type} warehouseId={doc.data.warehouseId} document={doc.data} />
        ) : (
          <ReadOnly document={doc.data} />
        ))}
    </QueryState>
  );
}

function Available({ warehouseId, productId, unit, withExpired }: { warehouseId: string; productId: string; unit: 'PCS' | 'KG'; withExpired: boolean }) {
  const stock = useQuery({
    queryKey: ['stock', { warehouseId, productId }],
    queryFn: () => call(api.GET('/api/stock', { params: { query: { warehouseId, productId } } })),
    enabled: Boolean(warehouseId && productId),
    staleTime: 10_000,
  });
  const item = stock.data?.items[0];
  const available = item ? (withExpired ? addQty(item.usable, item.expired) : item.usable) : '0';
  if (stock.isLoading) return <span className="hint">…</span>;
  return <span className="hint">available {formatQty(available)} {unitLabel(unit)}</span>;
}

const FAILED = {
  save: 'Draft not saved',
  post: 'Document not posted',
  submit: 'Write-off not sent for approval',
  reserve: 'Stock not reserved',
  ship: 'Transfer not shipped',
};

const ACTIONS = { post: postDocument, submit: submitDocument, reserve: reserveDocument, ship: shipDocument };
type Action = keyof typeof ACTIONS;

interface CarriedProblem {
  status: number;
  code: string;
  message: string;
  details?: ApiError['details'];
}

const carry = (problem: unknown): CarriedProblem | undefined =>
  problem instanceof ApiError
    ? { status: problem.status, code: problem.code, message: problem.message, details: problem.details }
    : undefined;

interface EditorProps {
  type: DocumentType;
  warehouseId: string;
  document?: DocumentView;
}

function Editor({ type, warehouseId: initialWarehouse, document }: EditorProps) {
  const me = useMe();
  const navigate = useNavigate();
  const location = useLocation();
  const client = useQueryClient();
  const warehouses = useWarehouses();
  const [warehouseId, setWarehouseId] = useState(initialWarehouse || me.data?.warehouseIds[0] || '');
  const cells = useCells(warehouseId || undefined);
  const storageCells = useMemo(() => cells.data?.filter((c) => c.kind === 'STORAGE') ?? [], [cells.data]);
  const [version, setVersion] = useState(document?.version ?? 0);
  const [lineErrors, setLineErrors] = useState<Record<number, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [failed, setFailed] = useState<string | undefined>((location.state as { failed?: string } | null)?.failed);
  const [busy, setBusy] = useState<Action | 'save' | 'delete' | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [targetId, setTargetId] = useState('');
  const [targetProblem, setTargetProblem] = useState<string | null>(null);
  const toast = useToast();
  const canEdit = me.data?.role === 'STOREKEEPER';

  const form = useForm<FormValues>({
    resolver: zodResolver(documentSchema(type)),
    defaultValues: document ? fromDocument(document) : { comment: '', reason: '', lines: [] },
  });
  const lines = useFieldArray({ control: form.control, name: 'lines' });
  const values = form.watch('lines');
  usePageTitle(document ? `${TYPE_LABEL[type]} ${document.displayNumber}` : TYPE_LABEL[type]);

  const leaving = useRef(false);
  const dirty = form.formState.isDirty;
  const blocker = useBlocker(({ nextLocation }) => dirty && !leaving.current && session.token() !== null && nextLocation.pathname !== '/login');
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    if (!warehouseId && me.data?.warehouseIds[0]) setWarehouseId(me.data.warehouseIds[0]);
  }, [me.data, warehouseId]);

  useEffect(() => {
    const carried = (location.state as { problem?: CarriedProblem } | null)?.problem;
    if (!carried || !document) return;
    applyProblems(new ApiError(carried.status, carried.code, carried.message, carried.details), document);
    navigate(location.pathname, { replace: true, state: null });
  }, []);

  const addProduct = (product: Product) => {
    const result = scanIntoLines(form.getValues('lines'), product);
    if (result.kind === 'increment') {
      form.setValue(`lines.${result.index}.qty`, result.qty, { shouldDirty: true });
      return;
    }
    lines.append(
      {
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        unit: product.unit,
        isBatch: product.isBatch,
        cellId: type === 'RECEIPT' ? (storageCells[0]?.id ?? '') : '',
        targetCellId: '',
        lotNumber: '',
        expiresOn: '',
        qty: result.qty,
        price: '0',
      },
      { shouldFocus: false },
    );
  };

  const applyProblems = (problem: unknown, doc?: DocumentView) => {
    setError(problem);
    if (!(problem instanceof ApiError) || !problem.details?.lines) return;
    const next: Record<number, string> = {};
    for (const line of problem.details.lines) {
      const index = line.index ?? doc?.lines.findIndex((l) => l.id === line.lineId) ?? -1;
      if (index < 0) continue;
      next[index] = lineProblemText(line);
    }
    setLineErrors(next);
  };

  const save = async (v: FormValues): Promise<DocumentView> => {
    const body = { comment: v.comment || undefined, reason: type === 'WRITE_OFF' ? v.reason : undefined, lines: v.lines.map(toLineInput) };
    const result = document
      ? await updateDocument(document.id, { ...body, version })
      : await createDocument({ ...body, type: type as 'RECEIPT' | 'SHIPMENT' | 'CELL_MOVE' | 'TRANSFER' | 'WRITE_OFF', warehouseId, targetWarehouseId: type === 'TRANSFER' ? targetId : undefined });
    setVersion(result.version);
    form.reset(fromDocument(result));
    client.setQueryData(documentKeys.one(result.id), result);
    return result;
  };

  const run = (action: Action | 'save') =>
    form.handleSubmit(async (v) => {
      if (type === 'TRANSFER' && !document) {
        const problem = targetError(warehouseId, targetId);
        setTargetProblem(problem);
        if (problem) return;
      }
      setBusy(action);
      setFailed(FAILED[action]);
      setError(null);
      setLineErrors({});
      let doc: DocumentView | undefined;
      try {
        doc = await save(v);
        if (action !== 'save') {
          const posted = await ACTIONS[action](doc.id);
          client.setQueryData(documentKeys.one(posted.id), posted);
          await client.invalidateQueries({ queryKey: ['stock'] });
        } else {
          toast({ message: 'Draft saved' });
        }
        await client.invalidateQueries({ queryKey: documentKeys.all, refetchType: 'none' });
      } catch (problem) {
        if (document || !doc) applyProblems(problem, doc);
        else {
          leaving.current = true;
          navigate(`/documents/${doc.id}`, { replace: true, state: { problem: carry(problem), failed: FAILED[action] } });
        }
        return;
      } finally {
        setBusy(null);
      }
      if (!document && doc) {
        leaving.current = true;
        navigate(`/documents/${doc.id}`, { replace: true });
      }
    })();

  const remove = async () => {
    setConfirmingDelete(false);
    if (!document) return;
    setBusy('delete');
    try {
      await deleteDocument(document.id);
      leaving.current = true;
      await client.invalidateQueries({ queryKey: documentKeys.all });
      navigate('/documents');
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(null);
    }
  };

  const { errors } = form.formState;
  const total = values.reduce((sum, l) => sum + (Number(l.qty.replace(',', '.')) || 0) * (Number(l.price.replace(',', '.')) || 0), 0);
  return (
    <>
      <LeaveDialog blocker={blocker} />
      <ConfirmDialog
        open={confirmingDelete}
        title={text.confirm.deleteDraftTitle}
        message={text.confirm.deleteDraftMessage}
        confirmLabel={text.confirm.deleteDraftConfirm}
        cancelLabel={text.confirm.cancel}
        destructive
        onConfirm={() => void remove()}
        onCancel={() => setConfirmingDelete(false)}
      />
      <div className="row page-head">
        <h1>
          {TYPE_LABEL[type]} {document ? <span className="mono">{document.displayNumber}</span> : '(new)'}{' '}
          <Pill status={documentStatus('DRAFT')} />
        </h1>
        <span className="spacer" />
        <Link to="/documents">← Back to list</Link>
      </div>
      {document?.reviewNote && <div className="banner banner-warn">The manager returned this write-off: {document.reviewNote}</div>}
      {error instanceof ApiError && error.code === 'APPROVAL_REQUIRED' && (
        <div className="banner banner-warn row" role="alert">
          <span>
            Write-off cost is {formatMoney(error.details?.amount ?? '0')} UAH. Anything over {formatMoney(error.details?.limit ?? '0')} UAH needs manager approval.
          </span>
          <span className="spacer" />
          <button className="btn btn-primary" type="button" onClick={() => run('submit')} disabled={busy !== null}>
            {busy === 'submit' ? 'Sending…' : 'Send for approval'}
          </button>
        </div>
      )}
      {error && !(error instanceof ApiError && error.code === 'APPROVAL_REQUIRED') ? <ErrorBanner error={error} failed={failed} /> : null}
      <div className="panel row">
        <label className="field">
          {type === 'TRANSFER' ? 'From warehouse' : 'Warehouse'}
          <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} disabled={Boolean(document) || !canEdit}>
            {warehouses.data?.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </label>
        {type === 'TRANSFER' && (
          <TargetWarehouseField sourceId={warehouseId} value={targetId} onChange={(id) => { setTargetId(id); setTargetProblem(null); }} document={document} disabled={!canEdit} error={targetProblem} />
        )}
        <label className="field" style={{ flex: 1 }}>
          Comment
          <input {...form.register('comment')} disabled={!canEdit} />
        </label>
        {type === 'WRITE_OFF' && (
          <label className="field" style={{ flex: 1 }}>
            Write-off reason
            <input {...form.register('reason')} placeholder="breakage, spoilage, expiry…" aria-invalid={Boolean(errors.reason)} disabled={!canEdit} />
            {errors.reason && <span className="line-message">{errors.reason.message}</span>}
          </label>
        )}
      </div>
      <div className="panel">
        {canEdit && <ProductSearch onPick={addProduct} />}
        {errors.lines?.root?.message || errors.lines?.message ? (
          <div className="line-message">{errors.lines?.root?.message ?? errors.lines?.message}</div>
        ) : null}
        <TableWrap label="Document lines"><table className="cards">
          <thead>
            <tr>
              <th>#</th><th>Product</th><th>{type === 'RECEIPT' ? 'Cell' : 'From'}</th>
              {type === 'RECEIPT' && <th>Lot / expiry</th>}
              {type === 'CELL_MOVE' && <th>To</th>}
              <th className="num">Quantity</th><th className="num">Price, UAH</th><th />
            </tr>
          </thead>
          <tbody>
            {lines.fields.length === 0 && (
              <tr><td colSpan={7} className="hint">Add products by searching or scanning a barcode</td></tr>
            )}
            {lines.fields.map((field, index) => {
              const line = values[index];
              const lineError = errors.lines?.[index];
              const serverMessage = lineErrors[index];
              return (
                <tr key={field.id} className={serverMessage ? 'line-error' : undefined} data-line-index={index}>
                  <td className="row-index" data-label="Line">{index + 1}</td>
                  <td className="wide">
                    <div className="mono">{line?.sku}</div>
                    <div>{line?.productName}</div>
                    {serverMessage && <div className="line-message" role="alert">{serverMessage}</div>}
                  </td>
                  <td className="wide" data-label={type === 'RECEIPT' ? 'Cell' : 'From'}>
                    {type === 'RECEIPT' ? (
                      <select aria-label={`Cell, line ${index + 1}`} {...form.register(`lines.${index}.cellId`)} aria-invalid={Boolean(lineError?.cellId)} disabled={!canEdit}>
                        <option value="">—</option>
                        {storageCells.map((c) => <option key={c.id} value={c.id}>{c.code}{c.isBlocked ? ' (blocked)' : ''}</option>)}
                      </select>
                    ) : (
                      <>
                        <select aria-label={`From, line ${index + 1}`} {...form.register(`lines.${index}.cellId`)} disabled={!canEdit}>
                          <option value="">{type === 'CELL_MOVE' ? '—' : 'auto (FEFO)'}</option>
                          {storageCells.map((c) => <option key={c.id} value={c.id}>{c.code}{c.isBlocked ? ' (blocked)' : ''}</option>)}
                        </select>
                        {line && type !== 'CELL_MOVE' && <div><Available warehouseId={warehouseId} productId={line.productId} unit={line.unit} withExpired={type === 'WRITE_OFF'} /></div>}
                      </>
                    )}
                    {lineError?.cellId && <div className="line-message">{lineError.cellId.message}</div>}
                  </td>
                  {type === 'RECEIPT' && (
                    <td className="wide" data-label="Lot / expiry">
                      {line?.isBatch ? (
                        <div style={{ display: 'grid', gap: '0.25rem' }}>
                          <input placeholder="Lot no." aria-label={`Lot, line ${index + 1}`} {...form.register(`lines.${index}.lotNumber`)} disabled={!canEdit} />
                          <input type="date" aria-label={`Expiry date, line ${index + 1}`} {...form.register(`lines.${index}.expiresOn`)} disabled={!canEdit} />
                        </div>
                      ) : (
                        <span className="hint">—</span>
                      )}
                    </td>
                  )}
                  {type === 'CELL_MOVE' && (
                    <td className="wide" data-label="To">
                      <select aria-label={`To, line ${index + 1}`} {...form.register(`lines.${index}.targetCellId`)} aria-invalid={Boolean(lineError?.targetCellId)} disabled={!canEdit}>
                        <option value="">—</option>
                        {storageCells.map((c) => <option key={c.id} value={c.id}>{c.code}{c.isBlocked ? ' (blocked)' : ''}</option>)}
                      </select>
                      {lineError?.targetCellId && <div className="line-message">{lineError.targetCellId.message}</div>}
                    </td>
                  )}
                  <td className="num" data-label="Quantity">
                    <span className="with-unit"><input
                      inputMode={line?.unit === 'KG' ? 'decimal' : 'numeric'}
                      aria-label={`Quantity, line ${index + 1}`}
                      {...form.register(`lines.${index}.qty`)}
                      aria-invalid={Boolean(lineError?.qty)}
                      className="qty-input"
                      disabled={!canEdit}
                    />
                    {line && unitLabel(line.unit)}</span>
                    {lineError?.qty && <div className="line-message">{lineError.qty.message}</div>}
                  </td>
                  <td className="num" data-label="Price, UAH">
                    <input
                      inputMode="decimal"
                      aria-label={`Price, line ${index + 1}`}
                      {...form.register(`lines.${index}.price`)}
                      aria-invalid={Boolean(lineError?.price)}
                      className="qty-input"
                      disabled={!canEdit}
                    />
                    {lineError?.price && <div className="line-message">{lineError.price.message}</div>}
                  </td>
                  <td className="row-remove">
                    {canEdit && (
                      <button type="button" className="btn btn-icon btn-danger" onClick={() => { lines.remove(index); setLineErrors({}); }} aria-label="Delete line">
                        ✕
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table></TableWrap>
        <div className="row editor-actions" style={{ marginTop: '0.75rem' }}>
          <span className="hint">Lines: {lines.fields.length} · total {formatMoney(total)} UAH</span>
          <span className="spacer" />
          {canEdit && (
            <>
              {document && <button className="btn btn-danger" type="button" onClick={() => setConfirmingDelete(true)} disabled={busy !== null}>Delete</button>}
              <button className="btn" type="button" onClick={() => run('save')} disabled={busy !== null || !warehouseId}>
                {busy === 'save' ? 'Saving…' : 'Save draft'}
              </button>
              {type === 'SHIPMENT' && (
                <button className="btn" type="button" onClick={() => run('reserve')} disabled={busy !== null || !warehouseId}>
                  {busy === 'reserve' ? 'Reserving…' : 'Reserve'}
                </button>
              )}
              {type === 'TRANSFER' ? (
                <button className="btn btn-primary" type="button" onClick={() => run('ship')} disabled={busy !== null || !warehouseId}>
                  {busy === 'ship' ? 'Shipping…' : 'Ship'}
                </button>
              ) : (
                <button className="btn btn-primary" type="button" onClick={() => run('post')} disabled={busy !== null || !warehouseId}>
                  {busy === 'post' ? 'Posting…' : 'Post'}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}

function ReadOnly({ document }: { document: DocumentView }) {
  const me = useMe().data;
  const isManager = me?.role === 'MANAGER';
  usePageTitle(`${TYPE_LABEL[document.type]} ${document.displayNumber}`);
  return (
    <>
      <div className="row page-head">
        <h1>
          {TYPE_LABEL[document.type]} <span className="mono">{document.displayNumber}</span>{' '}
          <Pill status={documentStatus(document.status)} />
        </h1>
        <span className="spacer" />
        <Link to="/documents">← Back to list</Link>
      </div>
      <div className="panel">
        <div className="hint">
          {new Date(document.date).toLocaleDateString('en-GB')} · {document.authorName}
          {document.postedAt ? ` · posted ${new Date(document.postedAt).toLocaleString('en-GB')}` : ''}
          {document.comment ? ` · ${document.comment}` : ''}
        </div>
        <TransferDetails document={document} />
        {document.reason && <p>Write-off reason: {document.reason}</p>}
        {document.approvedByName && <p>Approved by {document.approvedByName}, {new Date(document.approvedAt!).toLocaleString('en-GB')}</p>}
        {document.status === 'CANCELLED' && document.cancelledAt && (
          <div className="banner banner-warn" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
            Reversed {new Date(document.cancelledAt).toLocaleString('en-GB')} ({document.cancelledByName}): {document.cancelReason}
          </div>
        )}
        <TableWrap label="Document lines"><table className="cards">
          <thead>
            <tr><th>#</th><th>Product</th><th>Cell · lot</th><th className="num">Quantity</th><th className="num">Price, UAH</th></tr>
          </thead>
          <tbody>
            {document.lines.map((line) => (
              <tr key={line.id}>
                <td className="row-index" data-label="Line">{line.position + 1}</td>
                <td className="wide"><div className="mono">{line.sku}</div>{line.productName}</td>
                <td className="wide" data-label="Cell · lot">
                  {line.targetCellCode && <div>→ <span className="mono">{line.targetCellCode}</span></div>}
                  {line.allocations.map((a) => (
                    <div key={`${a.cellId}:${a.lotId}`}>
                      <span className="mono">{a.cellCode}</span> · {a.lotNumber}
                      {a.expiresOn ? ` · until ${new Date(a.expiresOn).toLocaleDateString('en-GB')}` : ''} · {formatQty(a.qty)} {unitLabel(line.unit)}
                      {a.auto && <span className="hint"> (picked automatically)</span>}
                    </div>
                  ))}
                </td>
                <td className="num" data-label="Quantity">{formatQty(line.qty)} {unitLabel(line.unit)}</td>
                <td className="num" data-label="Price, UAH">{formatMoney(line.price)}</td>
              </tr>
            ))}
          </tbody>
        </table></TableWrap>
      </div>
      {document.status === 'RESERVED' && me?.role === 'STOREKEEPER' && <ReservationActions document={document} />}
      {canReceive(document, me) && <ReceivePanel key={document.id} document={document} />}
      {isManager && <ManagerActions document={document} />}
    </>
  );
}
