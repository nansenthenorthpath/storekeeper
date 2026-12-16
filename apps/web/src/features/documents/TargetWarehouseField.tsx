import { useDestinationWarehouses } from '../catalog';
import type { DocumentView } from './api';

interface Props {
  sourceId: string;
  value: string;
  onChange: (warehouseId: string) => void;
  document?: DocumentView;
  disabled?: boolean;
  error: string | null;
}

export function TargetWarehouseField({ sourceId, value, onChange, document, disabled, error }: Props) {
  const warehouses = useDestinationWarehouses();
  return (
    <label className="field">
      To warehouse
      {document ? (
        <select value={document.targetWarehouseId ?? ''} disabled>
          <option value={document.targetWarehouseId ?? ''}>{document.targetWarehouseName ?? '—'}</option>
        </select>
      ) : (
        <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-invalid={Boolean(error)}>
          <option value="">Choose a warehouse</option>
          {warehouses.data?.filter((w) => w.id !== sourceId).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      )}
      {error && <span className="line-message">{error}</span>}
    </label>
  );
}
