import { FormEvent, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Schemas } from '../../shared/api-client/client';
import { session } from '../../shared/lib/session';
import { usePageTitle } from '../../shared/lib/use-page-title';
import { useMe } from '../auth';
import { WarehouseSelect } from '../catalog';
import { RecentImports } from './RecentImports';

export function ImportNewPage() {
  usePageTitle('Import invoice');
  const me = useMe();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [chosen, setChosen] = useState(params.get('warehouseId') ?? '');
  const warehouseId = chosen || me.data?.warehouseIds[0] || '';
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file || !warehouseId || busy) return;
    setBusy(true);
    setError('');
    const body = new FormData();
    body.set('warehouseId', warehouseId);
    body.set('file', file);
    const response = await fetch('/api/imports', { method: 'POST', body, headers: { authorization: `Bearer ${session.token()}` } }).catch(() => null);
    if (response?.ok) return void navigate(`/imports/${((await response.json()) as Schemas['ImportView']).id}`, { replace: true });
    const problem = (await response?.json().catch(() => null)) as { message?: string } | null;
    setError(response?.status === 413 ? 'The file is larger than 10 MB' : (problem?.message ?? 'No connection to the server'));
    setBusy(false);
  }

  return (
    <div className="import-new">
    <h1 className="visually-hidden">Import invoice</h1>
    <form className="panel form-narrow" onSubmit={submit}>
      <label className="field">Warehouse<WarehouseSelect value={warehouseId} onChange={setChosen} /></label>
      <label className="field">
        Supplier file
        <input type="file" accept=".csv,.xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <p className="hint">CSV or XLSX, up to 10,000 rows. The first row names the columns: sku or barcode, qty, price, and for lot-tracked products lot and expires (2027-03-31).</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button className="btn btn-primary" disabled={!file || !warehouseId || busy}>{busy ? 'Uploading…' : 'Upload'}</button>
      </div>
    </form>
    <RecentImports />
    </div>
  );
}
