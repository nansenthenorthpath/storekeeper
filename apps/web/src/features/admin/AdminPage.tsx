import { usePageTitle } from '../../shared/lib/use-page-title';
import { NavLink, useSearchParams } from 'react-router-dom';
import { ProductsPanel } from './ProductsPanel';
import { UsersPanel } from './UsersPanel';
import { WarehousesPanel } from './WarehousesPanel';

const TABS = [
  { id: 'warehouses', label: 'Склади й комірки' },
  { id: 'products', label: 'Товари' },
  { id: 'users', label: 'Користувачі' },
] as const;

export function AdminPage() {
  usePageTitle('Довідники');
  const [params] = useSearchParams();
  const tab = params.get('tab') ?? 'warehouses';
  return (
    <>
      <h1>Довідники</h1>
      <div className="tabs">
        {TABS.map((t) => (
          <NavLink key={t.id} to={`?tab=${t.id}`} className={tab === t.id ? 'active' : ''} end>
            {t.label}
          </NavLink>
        ))}
      </div>
      {tab === 'warehouses' && <WarehousesPanel />}
      {tab === 'products' && <ProductsPanel />}
      {tab === 'users' && <UsersPanel />}
    </>
  );
}
