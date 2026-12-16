import { Thumb } from '../../shared/ui/motion';
import { usePageTitle } from '../../shared/lib/use-page-title';
import { Link, useSearchParams } from 'react-router-dom';
import { ProductsPanel } from './ProductsPanel';
import { UsersPanel } from './UsersPanel';
import { WarehousesPanel } from './WarehousesPanel';

const TABS = [
  { id: 'warehouses', label: 'Warehouses and cells' },
  { id: 'products', label: 'Products' },
  { id: 'users', label: 'Users' },
] as const;

export function AdminPage() {
  usePageTitle('Directory');
  const [params] = useSearchParams();
  const tab = params.get('tab') ?? 'warehouses';
  return (
    <>
      <h1 className="visually-hidden">Directory</h1>
      <div className="tabs">
        {TABS.map((t) => (
          <Link key={t.id} to={`?tab=${t.id}`} className={tab === t.id ? 'active' : ''} aria-current={tab === t.id ? 'page' : undefined}>
            {tab === t.id && <Thumb id="thumb-admin-tab" />}
            <span className="thumb-label">{t.label}</span>
          </Link>
        ))}
      </div>
      {tab === 'warehouses' && <WarehousesPanel />}
      {tab === 'products' && <ProductsPanel />}
      {tab === 'users' && <UsersPanel />}
    </>
  );
}
