import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { usePageTitle } from '../../../shared/lib/use-page-title';
import { ErrorBanner } from '../../../shared/ui/ErrorBanner';
import { Pill } from '../../../shared/ui/Pill';
import { QueryState } from '../../../shared/ui/QueryState';
import { useMe } from '../../auth';
import { useWarehouses } from '../../catalog';
import { startInventory, useInventories } from '../api';
import { INVENTORY_STATUS } from '../model/labels';

function StartForm() {
  const navigate = useNavigate();
  const warehouses = useWarehouses();
  const [warehouseId, setWarehouseId] = useState('');
  const [zones, setZones] = useState('');
  const start = useMutation({
    mutationFn: () => {
      const list = zones.split(',').map((z) => z.trim()).filter(Boolean);
      return startInventory({ warehouseId: warehouseId || warehouses.data![0]!.id, ...(list.length ? { zones: list } : {}) });
    },
    onSuccess: (created) => navigate(`/inventory/${created.id}`),
  });
  return (
    <form className="panel row" onSubmit={(e) => { e.preventDefault(); start.mutate(); }}>
      <label className="field">
        Warehouse
        <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
          {warehouses.data?.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </label>
      <label className="field" style={{ flex: 1 }}>
        Zones
        <input value={zones} onChange={(e) => setZones(e.target.value)} placeholder="All zones, or e.g. A, B" />
      </label>
      <button className="btn btn-primary" disabled={start.isPending || !warehouses.data?.length}>Start inventory</button>
      {start.error ? <ErrorBanner error={start.error} failed="Inventory not started" /> : null}
    </form>
  );
}

export function InventoryListPage() {
  usePageTitle('Inventory');
  const me = useMe();
  const list = useInventories();
  const manager = me.data?.role === 'MANAGER';
  return (
    <>
      <h1 className="visually-hidden">Inventory</h1>
      {manager && <StartForm />}
      <QueryState isLoading={list.isLoading} error={list.error} onRetry={() => list.refetch()} isEmpty={list.data?.length === 0} emptyText={manager ? 'No inventories yet' : 'Nothing to count right now'}>
        <ul className="count-list">
          {list.data?.map((item) => (
            <li key={item.id}>
              <Link className="count-tile count-tile-link" to={`/inventory/${item.id}`}>
                <span className="count-tile-main">
                  <strong>{item.warehouseName}</strong>
                  <span className="hint">{new Date(item.createdAt).toLocaleString('en-GB')} · {item.createdByName}</span>
                </span>
                <span className="hint">{item.countedCells} of {item.totalCells} cells</span>
                <Pill status={INVENTORY_STATUS[item.status]} />
              </Link>
            </li>
          ))}
        </ul>
      </QueryState>
    </>
  );
}
