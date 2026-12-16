import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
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

function Tab({ to, label, icon }: { to: string; label: string; icon: ReactNode }) {
  return (
    <NavLink to={to}>
      {({ isActive }) => (
        <>
          {isActive && <motion.span className="nav-thumb" layoutId="nav-thumb" transition={springs.snappy} aria-hidden="true" />}
          <span className="nav-icon">{icon}</span>
          <span className="nav-label">{label}</span>
        </>
      )}
    </NavLink>
  );
}

export function AppShell() {
  const me = useMe();
  const client = useQueryClient();
  const role = me.data?.role;
  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <Glass strong className="topbar-material" aria-hidden="true" />
        <Brand />
        <nav aria-label="Main">
          <Glass strong className="nav-material" aria-hidden="true" />
          {role && role !== 'ADMIN' && <Tab to="/home" label="Home" icon={<HomeIcon size={22} />} />}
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
    </div>
  );
}
