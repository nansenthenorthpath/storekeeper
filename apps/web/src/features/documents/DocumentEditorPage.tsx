import { TableWrap } from '../../shared/ui/TableWrap';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Control, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { Link, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError } from '../../shared/api-client/client';
import { formatMoney, formatQty, unitLabel } from '../../shared/lib/quantity';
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
  deleteDocument,
  documentKeys,
  DocumentType,
  DocumentView,
  postDocument,
  reserveDocument,
  shipDocument,
  submitDocument,
  TYPE_LABEL,
  useDocument,
} from './api';
import { documentSchema, FormValues, fromDocument, toDraftBody } from './model/document-form';
import { saveStatusText, useDraftAutosave } from './hooks/use-draft-autosave';
import { ManagerActions } from './ManagerActions';
import { ReceivePanel } from './ReceivePanel';
import { ReservationActions } from './ReservationActions';
import { TargetWarehouseField } from './TargetWarehouseField';
import { TransferDetails } from './TransferDetails';
import { canReceive, targetError } from './model/transfer';
import { lineProblemText } from './model/line-problem';
import { scanIntoLines } from './model/scan-line';
import { flashLine } from '../../shared/lib/flash';
import { LineRow } from './editor/LineRow';
import { LinesBody, Reveal } from './editor/LinesBody';
import { useLineRemoval } from './editor/use-line-removal';

export function DocumentEditorPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const location = useLocation();
  const [epoch, setEpoch] = useState(0);
  const doc = useDocument(id);
  const editorKey = (location.state as { editorKey?: string } | null)?.editorKey ?? id ?? `new-${location.key}`;
  const reload = async () => {
    await doc.refetch();
    setEpoch((n) => n + 1);
  };
  const type = id ? doc.data?.type : ((params.get('type') as DocumentType | null) ?? 'RECEIPT');
  return (
    <QueryState isLoading={Boolean(id) && doc.isLoading} error={id && !doc.data ? doc.error : null} onRetry={() => doc.refetch()}>
      {type &&
        (!id || doc.data?.status === 'DRAFT' ? (
          <Editor
            key={`${editorKey}:${epoch}`}
            editorKey={editorKey}
            type={type}
            warehouseId={doc.data?.warehouseId ?? params.get('warehouseId') ?? ''}
            document={id ? doc.data : undefined}
            onReload={() => void reload()}
          />
        ) : (
          doc.data && <ReadOnly document={doc.data} />
        ))}
    </QueryState>
  );
}

function Totals({ control }: { control: Control<FormValues> }) {
  const lines = useWatch({ control, name: 'lines' });
  const total = lines.reduce((sum, l) => sum + (Number(l.qty.replace(',', '.')) || 0) * (Number(l.price.replace(',', '.')) || 0), 0);
  return <span className="hint">Lines: {lines.length} · total {formatMoney(total)} UAH</span>;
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

interface EditorProps {
  editorKey: string;
  type: DocumentType;
  warehouseId: string;
  document?: DocumentView;
  onReload: () => void;
}

function Editor({ editorKey, type, warehouseId: initialWarehouse, document, onReload }: EditorProps) {
  const me = useMe();
  const navigate = useNavigate();
  const client = useQueryClient();
  const warehouses = useWarehouses();
  const [warehouseId, setWarehouseId] = useState(initialWarehouse || me.data?.warehouseIds[0] || '');
  const cells = useCells(warehouseId || undefined);
  const storageCells = useMemo(() => cells.data?.filter((c) => c.kind === 'STORAGE') ?? [], [cells.data]);
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [failed, setFailed] = useState<string | undefined>();
  const [busy, setBusy] = useState<Action | 'save' | 'delete' | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [targetId, setTargetId] = useState('');
  const [targetProblem, setTargetProblem] = useState<string | null>(null);
  const toast = useToast();
  const canEdit = me.data?.role === 'STOREKEEPER';

  const form = useForm<FormValues>({
    resolver: zodResolver(documentSchema(type)),
    defaultValues: document ? fromDocument(document) : { comment: '', reason: '', lines: [] },
  });
  const lines = useFieldArray({ control: form.control, name: 'lines' });
  const fields = useRef(lines.fields);
  fields.current = lines.fields;
  usePageTitle(document ? `${TYPE_LABEL[type]} ${document.displayNumber}` : TYPE_LABEL[type]);

  const leaving = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const { saver, state: saveState, problem: draftIssue, hasUnsaved } = useDraftAutosave({
    form,
    type,
    document,
    enabled: canEdit,
    warehouseId,
    targetId,
    onSaved: (saved, created) => {
      client.setQueryData(documentKeys.one(saved.id), saved);
      void client.invalidateQueries({ queryKey: documentKeys.all, predicate: (query) => query.queryKey[1] === 'list', refetchType: 'none' });
      if (created && mounted.current) navigate(`/documents/${saved.id}`, { replace: true, state: { editorKey } });
    },
  });
  const blocker = useBlocker(
    ({ nextLocation }) =>
      !leaving.current &&
      (nextLocation.state as { editorKey?: string } | null)?.editorKey !== editorKey &&
      session.token() !== null &&
      nextLocation.pathname !== '/login' &&
      hasUnsaved(),
  );
  const unsavedRef = useRef(hasUnsaved);
  unsavedRef.current = hasUnsaved;
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (unsavedRef.current()) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  useEffect(() => {
    if (!warehouseId && me.data?.warehouseIds[0]) setWarehouseId(me.data.warehouseIds[0]);
  }, [me.data, warehouseId]);

  const addProduct = (product: Product) => {
    const result = scanIntoLines(form.getValues('lines'), product);
    flashLine(result.kind === 'increment' ? result.index : form.getValues('lines').length);
    if (result.kind === 'increment') {
      form.setValue(`lines.${result.index}.qty`, result.qty, { shouldDirty: true });
      setAnnouncement(`Added: ${product.name}, line ${result.index + 1}`);
      return;
    }
    setAnnouncement(`Added: ${product.name}, line ${form.getValues('lines').length + 1}`);
    lines.append(
      {
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        unit: product.unit,
        isBatch: product.isBatch,
        cellId: type === 'RECEIPT' ? (storageCells.find((c) => !c.isBlocked)?.id ?? '') : '',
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
    const next: Record<string, string> = {};
    let first = Infinity;
    for (const line of problem.details.lines) {
      const index = line.index ?? doc?.lines.findIndex((l) => l.id === line.lineId) ?? -1;
      const field = fields.current[index];
      if (!field) continue;
      next[field.id] = lineProblemText(line);
      first = Math.min(first, index);
    }
    setLineErrors(next);
    if (Number.isFinite(first)) setReveal({ index: first });
  };

  const onRemove = useLineRemoval({
    form,
    lines,
    toast,
    onRemoved: (lineId) => setLineErrors(({ [lineId]: _gone, ...rest }) => rest),
  });

  const run = (action: Action | 'save') =>
    form.handleSubmit(async (v) => {
      if (type === 'TRANSFER' && !saver.ref()) {
        const problem = targetError(warehouseId, targetId);
        setTargetProblem(problem);
        if (problem) return;
      }
      setBusy(action);
      setFailed(FAILED[action]);
      setError(null);
      setLineErrors({});
      const body = toDraftBody(v, type);
      try {
        if (action === 'save') {
          await saver.flush(body);
          toast({ message: 'Draft saved' });
        } else {
          await saver.exclusive(body, async ({ id }) => {
            const posted = await ACTIONS[action](id);
            leaving.current = true;
            client.setQueryData(documentKeys.one(posted.id), posted);
            await client.invalidateQueries({ queryKey: ['stock'] });
          });
        }
        await client.invalidateQueries({ queryKey: documentKeys.all, refetchType: 'none' });
      } catch (problem) {
        const id = saver.ref()?.id;
        applyProblems(problem, id ? client.getQueryData<DocumentView>(documentKeys.one(id)) : undefined);
      } finally {
        setBusy(null);
      }
    }, (invalid) => {
      const rows = invalid.lines;
      if (!Array.isArray(rows)) return;
      const index = rows.findIndex(Boolean);
      if (index >= 0) setReveal({ index });
    })();

  const remove = async () => {
    setConfirmingDelete(false);
    if (!document) return;
    setBusy('delete');
    try {
      await saver.stop();
      await deleteDocument(document.id);
      leaving.current = true;
      await client.invalidateQueries({ queryKey: documentKeys.all });
      navigate('/documents');
    } catch (problem) {
      saver.resume();
      setError(problem);
    } finally {
      setBusy(null);
    }
  };

  const { errors } = form.formState;
  const failing = lines.fields.flatMap((field, index) => (lineErrors[field.id] ? [index] : []));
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
      {saveState === 'conflict' && (
        <div className="banner banner-warn row" role="alert">
          <span>This draft was changed somewhere else, so your latest edits are not being saved. Reload to get the current version.</span>
          <span className="spacer" />
          <button className="btn btn-primary" type="button" onClick={onReload}>Reload</button>
        </div>
      )}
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
      {error && saveState !== 'conflict' && !(error instanceof ApiError && error.code === 'APPROVAL_REQUIRED') ? <ErrorBanner error={error} failed={failed} /> : null}
      {failing.length > 1 && (
        <div className="failing-lines">
          <span className="hint">Lines to fix:</span>
          {failing.map((index) => (
            <button key={index} type="button" className="btn btn-small" aria-label={`Go to line ${index + 1}`} onClick={() => setReveal({ index })}>
              {index + 1}
            </button>
          ))}
        </div>
      )}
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
        <span className="visually-hidden" aria-live="polite" data-testid="scan-announcement">{announcement}</span>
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
          <LinesBody
            ids={lines.fields.map((field) => field.id)}
            columns={7}
            reveal={reveal}
            empty={<tr><td colSpan={7} className="hint">Add products by searching or scanning a barcode</td></tr>}
            renderRow={(index, ref) => {
              const field = lines.fields[index]!;
              return (
                <LineRow
                  key={field.id}
                  ref={ref}
                  id={field.id}
                  index={index}
                  form={form}
                  type={type}
                  warehouseId={warehouseId}
                  cells={storageCells}
                  canEdit={canEdit}
                  problem={lineErrors[field.id]}
                  onRemove={onRemove}
                />
              );
            }}
          />
        </table></TableWrap>
        <div className="row editor-actions" style={{ marginTop: '0.75rem' }}>
          <Totals control={form.control} />
          <span className="hint" role="status">{canEdit && saveStatusText(saveState, draftIssue, saver.error())}</span>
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
