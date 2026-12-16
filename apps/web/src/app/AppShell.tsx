import type { ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, call } from '../shared/api-client/client';
import { useLiveRoom } from '../shared/lib/realtime/use-live-room';
import { Shortcuts } from './Shortcuts';
import { motion } from 'motion/react';
import { NavLink, Outlet } from 'react-router-dom';
import { Brand } from '../shared/ui/Brand';
import { Glass } from '../shared/ui/Glass';
import { DirectoryIcon, HomeIcon, InventoryIcon, ReportsIcon, DocumentsIcon, StockIcon } from '../shared/ui/icons';
import { springs } from '../shared/ui/motion';
import { session } from '../shared/lib/session';
import { AccountMenu, useMe } from '../features/auth';
import { AppearanceMenu } from '../shared/ui/AppearanceMenu';
import { OfflineBanner } from '../shared/ui/OfflineBanner';

function Tab({ to, label, icon, badge = 0 }: { to: string; label: string; icon: ReactNode; badge?: number }) {
  return (
    <NavLink to={to}>
      {({ isActive }) => (
        <>
          {isActive && <motion.span className="nav-thumb" layoutId="nav-thumb" transition={springs.snappy} aria-hidden="true" />}
          <span className="nav-icon">{icon}</span>
          <span className="nav-label">{label}</span>
          {badge > 0 && <span className="nav-badge"><span aria-hidden="true">{badge > 99 ? '99+' : badge}</span><span className="visually-hidden">, {badge} unread</span></span>}
        </>
      )}
    </NavLink>
  );
}

export function AppShell() {
  const me = useMe();
  const client = useQueryClient();
  const role = me.data?.role;
  const staff = Boolean(role && role !== 'ADMIN');
  const unread = useQuery({ queryKey: ['notifications', 'unread'], enabled: staff, queryFn: () => call(api.GET('/api/notifications/unread')) });
  useLiveRoom(staff && me.data ? `user:${me.data.id}` : null, () => void client.invalidateQueries({ queryKey: ['notifications'] }));
  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <Glass strong className="topbar-material" aria-hidden="true" />
        <Brand />
        <nav aria-label="Main">
          <Glass strong className="nav-material" aria-hidden="true" />
          {role && role !== 'ADMIN' && <Tab to="/home" label="Home" badge={unread.data?.count} icon={<HomeIcon size={22} />} />}
          {role !== 'ADMIN' && <Tab to="/documents" label="Documents" icon={<DocumentsIcon size={22} />} />}
          <Tab to="/stock" label="Stock" icon={<StockIcon size={22} />} />
          {role && role !== 'ADMIN' && <Tab to="/inventory" label="Inventory" icon={<InventoryIcon size={22} />} />}
          {role === 'MANAGER' && <Tab to="/reports" label="Reports" icon={<ReportsIcon size={22} />} />}
          {role === 'ADMIN' && <Tab to="/admin" label="Directory" icon={<DirectoryIcon size={22} />} />}
        </nav>
        <div className="topbar-end">
          <AppearanceMenu />
          {me.data && (
            <AccountMenu
              name={me.data.name}
              email={me.data.email}
              role={me.data.role}
              onSignOut={() => {
                session.clear();
                client.clear();
              }}
            />
          )}
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <OfflineBanner />
        <Outlet />
      </main>
      <Shortcuts />
    </div>
  );
}
