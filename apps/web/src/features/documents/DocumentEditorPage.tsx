import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { Link, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError, call } from '../../shared/api-client/client';
import { addQty, formatMoney, formatQty, unitLabel } from '../../shared/lib/quantity';
import { session } from '../../shared/lib/session';
import { usePageTitle } from '../../shared/lib/use-page-title';
import { ErrorBanner } from '../../shared/ui/ErrorBanner';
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
  STATUS_LABEL,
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
  return <span className="hint">доступно {formatQty(available)} {unitLabel(unit)}</span>;
}

const FAILED = {
  save: 'Чернетку не збережено',
  post: 'Документ не проведено',
  submit: 'Списання не відправлено на погодження',
  reserve: 'Товар не зарезервовано',
  ship: 'Переміщення не відправлено',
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
  const [targetId, setTargetId] = useState('');
  const [targetProblem, setTargetProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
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
    setSaved(false);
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
      setSaved(false);
      let doc: DocumentView | undefined;
      try {
        doc = await save(v);
        if (action !== 'save') {
          const posted = await ACTIONS[action](doc.id);
          client.setQueryData(documentKeys.one(posted.id), posted);
          await client.invalidateQueries({ queryKey: ['stock'] });
        } else {
          setSaved(true);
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
    if (!document || !window.confirm('Видалити чернетку?')) return;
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
      <div className="row">
        <h1>
          {TYPE_LABEL[type]} {document ? <span className="mono">{document.displayNumber}</span> : '(нова)'}{' '}
          <span className="badge badge-DRAFT">{STATUS_LABEL.DRAFT}</span>
        </h1>
        <span className="spacer" />
        <Link to="/documents">← До списку</Link>
      </div>
      {document?.reviewNote && <div className="banner banner-warn">Менеджер повернув списання: {document.reviewNote}</div>}
      {error instanceof ApiError && error.code === 'APPROVAL_REQUIRED' ? (
        <div className="banner banner-warn row" role="alert">
          <span>
            Собівартість списання {formatMoney(error.details?.amount ?? '0')} грн. Понад {formatMoney(error.details?.limit ?? '0')} грн потрібне погодження менеджера.
          </span>
          <span className="spacer" />
          <button className="btn btn-primary" type="button" onClick={() => run('submit')} disabled={busy !== null}>
            {busy === 'submit' ? 'Надсилання…' : 'Відправити на погодження'}
          </button>
        </div>
      ) : error ? (
        <ErrorBanner error={error} failed={failed} />
      ) : (
        saved && <div className="banner banner-ok">Чернетку збережено</div>
      )}
      <div className="panel row">
        <label className="field">
          {type === 'TRANSFER' ? 'Зі складу' : 'Склад'}
          <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} disabled={Boolean(document) || !canEdit}>
            {warehouses.data?.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </label>
        {type === 'TRANSFER' && (
          <TargetWarehouseField sourceId={warehouseId} value={targetId} onChange={(id) => { setTargetId(id); setTargetProblem(null); }} document={document} disabled={!canEdit} error={targetProblem} />
        )}
        <label className="field" style={{ flex: 1 }}>
          Коментар
          <input {...form.register('comment')} disabled={!canEdit} />
        </label>
        {type === 'WRITE_OFF' && (
          <label className="field" style={{ flex: 1 }}>
            Причина списання
            <input {...form.register('reason')} placeholder="бій, псування, прострочення…" aria-invalid={Boolean(errors.reason)} disabled={!canEdit} />
            {errors.reason && <span className="line-message">{errors.reason.message}</span>}
          </label>
        )}
      </div>
      <div className="panel">
        {canEdit && <ProductSearch onPick={addProduct} />}
        {errors.lines?.root?.message || errors.lines?.message ? (
          <div className="line-message">{errors.lines?.root?.message ?? errors.lines?.message}</div>
        ) : null}
        <table style={{ marginTop: '0.75rem' }}>
          <thead>
            <tr>
              <th>#</th><th>Товар</th><th>{type === 'RECEIPT' ? 'Комірка' : 'Звідки'}</th>
              {type === 'RECEIPT' && <th>Партія / термін</th>}
              {type === 'CELL_MOVE' && <th>Куди</th>}
              <th className="num">Кількість</th><th className="num">Ціна, грн</th><th />
            </tr>
          </thead>
          <tbody>
            {lines.fields.length === 0 && (
              <tr><td colSpan={7} className="hint">Додайте товари пошуком або скануванням штрихкоду</td></tr>
            )}
            {lines.fields.map((field, index) => {
              const line = values[index];
              const lineError = errors.lines?.[index];
              const serverMessage = lineErrors[index];
              return (
                <tr key={field.id} className={serverMessage ? 'line-error' : undefined} data-line-index={index}>
                  <td>{index + 1}</td>
                  <td>
                    <div className="mono">{line?.sku}</div>
                    <div>{line?.productName}</div>
                    {serverMessage && <div className="line-message" role="alert">{serverMessage}</div>}
                  </td>
                  <td>
                    {type === 'RECEIPT' ? (
                      <select aria-label={`Комірка, рядок ${index + 1}`} {...form.register(`lines.${index}.cellId`)} aria-invalid={Boolean(lineError?.cellId)} disabled={!canEdit}>
                        <option value="">—</option>
                        {storageCells.map((c) => <option key={c.id} value={c.id}>{c.code}{c.isBlocked ? ' (заблокована)' : ''}</option>)}
                      </select>
                    ) : (
                      <>
                        <select aria-label={`Звідки, рядок ${index + 1}`} {...form.register(`lines.${index}.cellId`)} disabled={!canEdit}>
                          <option value="">{type === 'CELL_MOVE' ? '—' : 'авто (FEFO)'}</option>
                          {storageCells.map((c) => <option key={c.id} value={c.id}>{c.code}{c.isBlocked ? ' (заблокована)' : ''}</option>)}
                        </select>
                        {line && type !== 'CELL_MOVE' && <div><Available warehouseId={warehouseId} productId={line.productId} unit={line.unit} withExpired={type === 'WRITE_OFF'} /></div>}
                      </>
                    )}
                    {lineError?.cellId && <div className="line-message">{lineError.cellId.message}</div>}
                  </td>
                  {type === 'RECEIPT' && (
                    <td>
                      {line?.isBatch ? (
                        <div style={{ display: 'grid', gap: '0.25rem' }}>
                          <input placeholder="№ партії" aria-label={`Партія, рядок ${index + 1}`} {...form.register(`lines.${index}.lotNumber`)} disabled={!canEdit} />
                          <input type="date" aria-label={`Термін придатності, рядок ${index + 1}`} {...form.register(`lines.${index}.expiresOn`)} disabled={!canEdit} />
                        </div>
                      ) : (
                        <span className="hint">—</span>
                      )}
                    </td>
                  )}
                  {type === 'CELL_MOVE' && (
                    <td>
                      <select aria-label={`Куди, рядок ${index + 1}`} {...form.register(`lines.${index}.targetCellId`)} aria-invalid={Boolean(lineError?.targetCellId)} disabled={!canEdit}>
                        <option value="">—</option>
                        {storageCells.map((c) => <option key={c.id} value={c.id}>{c.code}{c.isBlocked ? ' (заблокована)' : ''}</option>)}
                      </select>
                      {lineError?.targetCellId && <div className="line-message">{lineError.targetCellId.message}</div>}
                    </td>
                  )}
                  <td className="num">
                    <input
                      inputMode={line?.unit === 'KG' ? 'decimal' : 'numeric'}
                      aria-label={`Кількість, рядок ${index + 1}`}
                      {...form.register(`lines.${index}.qty`)}
                      aria-invalid={Boolean(lineError?.qty)}
                      style={{ width: '7rem', textAlign: 'right' }}
                      disabled={!canEdit}
                    />{' '}
                    {line && unitLabel(line.unit)}
                    {lineError?.qty && <div className="line-message">{lineError.qty.message}</div>}
                  </td>
                  <td className="num">
                    <input
                      inputMode="decimal"
                      aria-label={`Ціна, рядок ${index + 1}`}
                      {...form.register(`lines.${index}.price`)}
                      aria-invalid={Boolean(lineError?.price)}
                      style={{ width: '7rem', textAlign: 'right' }}
                      disabled={!canEdit}
                    />
                    {lineError?.price && <div className="line-message">{lineError.price.message}</div>}
                  </td>
                  <td>
                    {canEdit && (
                      <button type="button" className="btn btn-small btn-danger" onClick={() => { lines.remove(index); setLineErrors({}); }} aria-label="Видалити рядок">
                        ✕
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="row" style={{ marginTop: '0.75rem' }}>
          <span className="hint">Рядків: {lines.fields.length} · сума {formatMoney(total)} грн</span>
          <span className="spacer" />
          {canEdit && (
            <>
              {document && <button className="btn btn-danger" type="button" onClick={remove} disabled={busy !== null}>Видалити</button>}
              <button className="btn" type="button" onClick={() => run('save')} disabled={busy !== null || !warehouseId}>
                {busy === 'save' ? 'Збереження…' : 'Зберегти чернетку'}
              </button>
              {type === 'SHIPMENT' && (
                <button className="btn" type="button" onClick={() => run('reserve')} disabled={busy !== null || !warehouseId}>
                  {busy === 'reserve' ? 'Резервування…' : 'Зарезервувати'}
                </button>
              )}
              {type === 'TRANSFER' ? (
                <button className="btn btn-primary" type="button" onClick={() => run('ship')} disabled={busy !== null || !warehouseId}>
                  {busy === 'ship' ? 'Відправлення…' : 'Відправити'}
                </button>
              ) : (
                <button className="btn btn-primary" type="button" onClick={() => run('post')} disabled={busy !== null || !warehouseId}>
                  {busy === 'post' ? 'Проведення…' : 'Провести'}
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
      <div className="row">
        <h1>
          {TYPE_LABEL[document.type]} <span className="mono">{document.displayNumber}</span>{' '}
          <span className={`badge badge-${document.status}`}>{STATUS_LABEL[document.status]}</span>
        </h1>
        <span className="spacer" />
        <Link to="/documents">← До списку</Link>
      </div>
      <div className="panel">
        <div className="hint">
          {new Date(document.date).toLocaleDateString('uk-UA')} · {document.authorName}
          {document.postedAt ? ` · проведено ${new Date(document.postedAt).toLocaleString('uk-UA')}` : ''}
          {document.comment ? ` · ${document.comment}` : ''}
        </div>
        <TransferDetails document={document} />
        {document.reason && <p>Причина списання: {document.reason}</p>}
        {document.approvedByName && <p>Погоджено: {document.approvedByName}, {new Date(document.approvedAt!).toLocaleString('uk-UA')}</p>}
        {document.status === 'CANCELLED' && document.cancelledAt && (
          <div className="banner banner-warn" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
            Сторновано {new Date(document.cancelledAt).toLocaleString('uk-UA')} ({document.cancelledByName}): {document.cancelReason}
          </div>
        )}
        <table style={{ marginTop: '0.75rem' }}>
          <thead>
            <tr><th>#</th><th>Товар</th><th>Комірка · партія</th><th className="num">Кількість</th><th className="num">Ціна, грн</th></tr>
          </thead>
          <tbody>
            {document.lines.map((line) => (
              <tr key={line.id}>
                <td>{line.position + 1}</td>
                <td><div className="mono">{line.sku}</div>{line.productName}</td>
                <td>
                  {line.targetCellCode && <div>→ <span className="mono">{line.targetCellCode}</span></div>}
                  {line.allocations.map((a) => (
                    <div key={`${a.cellId}:${a.lotId}`}>
                      <span className="mono">{a.cellCode}</span> · {a.lotNumber}
                      {a.expiresOn ? ` · до ${new Date(a.expiresOn).toLocaleDateString('uk-UA')}` : ''} · {formatQty(a.qty)} {unitLabel(line.unit)}
                      {a.auto && <span className="hint"> (підібрано автоматично)</span>}
                    </div>
                  ))}
                </td>
                <td className="num">{formatQty(line.qty)} {unitLabel(line.unit)}</td>
                <td className="num">{formatMoney(line.price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {document.status === 'RESERVED' && me?.role === 'STOREKEEPER' && <ReservationActions document={document} />}
      {canReceive(document, me) && <ReceivePanel key={document.id} document={document} />}
      {isManager && <ManagerActions document={document} />}
    </>
  );
}
