import { useWarehouses } from './api';

interface Props {
  value: string;
  onChange: (warehouseId: string) => void;
  allowAll?: boolean;
  disabled?: boolean;
}

export function WarehouseSelect({ value, onChange, allowAll = false, disabled }: Props) {
  const warehouses = useWarehouses();
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled || warehouses.isLoading} aria-label="Warehouse">
      {allowAll && <option value="">All warehouses</option>}
      {!allowAll && !value && <option value="">Choose a warehouse</option>}
      {warehouses.data?.map((w) => (
        <option key={w.id} value={w.id}>
          {w.name}
        </option>
      ))}
    </select>
  );
}
