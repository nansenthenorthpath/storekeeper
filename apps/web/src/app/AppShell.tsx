import { useQueryClient } from '@tanstack/react-query';
import { NavLink, Outlet } from 'react-router-dom';
import { session } from '../shared/lib/session';
import { useMe } from '../features/auth';
import { OfflineBanner } from '../shared/ui/OfflineBanner';

const ROLE_LABEL = { STOREKEEPER: 'комірник', MANAGER: 'менеджер', ADMIN: 'адміністратор' } as const;

export function AppShell() {
  const me = useMe();
  const client = useQueryClient();
  const role = me.data?.role;
  return (
    <div className="shell">
      <a className="skip-link" href="#main">Перейти до вмісту</a>
      <header className="topbar">
        <span className="brand">STOREKEEPER</span>
        <nav>
          {role !== 'ADMIN' && <NavLink to="/documents">Документи</NavLink>}
          <NavLink to="/stock">Залишки</NavLink>
          {role === 'ADMIN' && <NavLink to="/admin">Довідники</NavLink>}
        </nav>
        <span className="who">
          {me.data?.name} · {role ? ROLE_LABEL[role] : ''}
        </span>
        <button
          className="btn btn-small"
          onClick={() => {
            session.clear();
            client.clear();
          }}
        >
          Вийти
        </button>
      </header>
      <main id="main" tabIndex={-1}>
        <OfflineBanner />
        <Outlet />
      </main>
    </div>
  );
}
