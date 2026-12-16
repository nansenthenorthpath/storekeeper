import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { ApiError } from './shared/api-client/client';
import { router } from './app/router';
import '@fontsource-variable/inter';
import './shared/styles/tokens.css';
import './shared/styles/base.css';
import './shared/styles/glass.css';
import './shared/styles/ui.css';
import { MotionConfig } from 'motion/react';
import { applyPreferences, readPreferences } from './shared/lib/preferences';
import { ToastProvider } from './shared/ui/Toast';

applyPreferences(readPreferences());

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false,
      retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 429) && count < 2,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </MotionConfig>
    </QueryClientProvider>
  </StrictMode>,
);
