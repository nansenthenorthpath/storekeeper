import { createBrowserRouter } from 'react-router-dom';
import { AdminPage } from '../features/admin';
import { LoginPage, RequireAuth } from '../features/auth';
import { DocumentEditorPage, DocumentsPage } from '../features/documents';
import { CountPage, InventoryListPage, InventoryPage } from '../features/inventory';
import { ReportsPage } from '../features/reports';
import { HomePage } from '../features/home';
import { ImportNewPage, ImportPage } from '../features/imports';
import { StockPage } from '../features/stock';
import { SettingsPage } from '../features/settings';
import { AppShell } from './AppShell';
import { HomeRedirect } from './HomeRedirect';
import { RouteError } from './RouteError';

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage />, errorElement: <RouteError /> },
  {
    element: <RequireAuth />,
    errorElement: <RouteError />,
    children: [
      {
        element: <AppShell />,
        children: [
          {
            errorElement: <RouteError />,
            children: [
          { index: true, element: <HomeRedirect /> },
          { path: 'home', element: <HomePage /> },
          { path: 'imports/new', element: <ImportNewPage /> },
          { path: 'imports/:id', element: <ImportPage /> },
          { path: 'documents', element: <DocumentsPage /> },
          { path: 'documents/new', element: <DocumentEditorPage /> },
          { path: 'documents/:id', element: <DocumentEditorPage /> },
          { path: 'stock', element: <StockPage /> },
          { path: 'inventory', element: <InventoryListPage /> },
          { path: 'inventory/:id', element: <InventoryPage /> },
          { path: 'inventory/:id/cells/:cellId', element: <CountPage /> },
          { path: 'reports', element: <ReportsPage /> },
          { path: 'admin', element: <AdminPage /> },
          { path: 'settings', element: <SettingsPage /> },
          { path: '*', element: <div className="state">Page not found</div> },
            ],
          },
        ],
      },
    ],
  },
]);
