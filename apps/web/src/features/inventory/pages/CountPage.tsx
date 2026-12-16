import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { clearCount, loadCount, saveCount } from '../model/count-storage';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '../../../shared/api-client/client';
import { unitLabel } from '../../../shared/lib/quantity';
import { usePageTitle } from '../../../shared/lib/use-page-title';
import { ErrorBanner } from '../../../shared/ui/ErrorBanner';
import { QueryState } from '../../../shared/ui/QueryState';
import { useToast } from '../../../shared/ui/Toast';
import { ProductSearch } from '../../catalog';
import { claimCell, inventoryKeys, submitCount } from '../api';
import { addProduct, CountLine, toSubmit } from '../model/count-session';

export function CountPage() {
  const { id = '', cellId = '' } = useParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const toast = useToast();
  const [lines, setLines] = useState<CountLine[]>(() => loadCount(id, cellId));
  useEffect(() => saveCount(id, cellId, lines), [id, cellId, lines]);
  const [problem, setProblem] = useState<string | null>(null);
  usePageTitle('Count a cell');
  const claim = useQuery({ queryKey: ['inventory-claim', id, cellId], queryFn: () => claimCell(id, cellId), retry: false, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false });
  const submit = useMutation({
    mutationFn: (body: Parameters<typeof submitCount>[2]) => submitCount(id, cellId, body),
    onSuccess: async () => {
      clearCount(id, cellId);
      toast({ message: `Count saved for ${claim.data?.code}` });
      await client.invalidateQueries({ queryKey: inventoryKeys.all });
      navigate(`/inventory/${id}`, { replace: true });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'RECOUNT_REQUIRED') setLines([]);
    },
  });
  const confirm = () => {
    const result = toSubmit(lines);
    setProblem(result.ok ? null : result.problem);
    if (result.ok) submit.mutate({ lines: result.lines });
  };
  const patch = (key: string, value: Partial<CountLine>) => setLines((current) => current.map((l) => (l.key === key ? { ...l, ...value } : l)));
  return (
    <QueryState isLoading={claim.isLoading} error={claim.error} onRetry={() => claim.refetch()}>
      {claim.data && (
        <>
          <div className="row page-head">
            <h1>Cell <span className="mono">{claim.data.code}</span></h1>
            <span className="spacer" />
            <Link to={`/inventory/${id}`}>← Back to cells</Link>
          </div>
          {submit.error ? <ErrorBanner error={submit.error} failed="Count not saved" /> : null}
          {problem && <div className="banner banner-error" role="alert">{problem}</div>}
          <div className="panel">
            <ProductSearch placeholder="Scan or search a product" onPick={(product) => setLines((current) => addProduct(current, product))} />
            {lines.length === 0 && <p className="hint">Scan what you see in this cell. Each scan adds one; you can also type the quantity.</p>}
            <ul className="count-list">
              {lines.map((line) => (
                <li key={line.key} className="count-tile count-line">
                  <span className="count-tile-main">
                    <span className="count-name">{line.name}</span>
                    <span className="hint mono">{line.sku}</span>
                  </span>
                  {line.isBatch && (
                    <label className="field">Lot number<input value={line.lotNumber} onChange={(e) => patch(line.key, { lotNumber: e.target.value })} /></label>
                  )}
                  <span className="with-unit">
                    <input className="count-qty" inputMode={line.unit === 'KG' ? 'decimal' : 'numeric'} aria-label={`Counted, ${line.name}`} value={line.counted} onChange={(e) => patch(line.key, { counted: e.target.value })} />
                    {unitLabel(line.unit)}
                  </span>
                  <button type="button" className="btn btn-icon btn-danger" aria-label={`Remove ${line.name}`} onClick={() => setLines((current) => current.filter((l) => l.key !== line.key))}>✕</button>
                </li>
              ))}
            </ul>
            <div className="row editor-actions">
              <span className="spacer" />
              <button className="btn btn-primary" type="button" disabled={submit.isPending} onClick={confirm}>{lines.length ? 'Confirm count' : 'The cell is empty'}</button>
            </div>
          </div>
        </>
      )}
    </QueryState>
  );
}
