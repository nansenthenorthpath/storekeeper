import { useEffect } from 'react';

export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} · STOREKEEPER`;
    return () => {
      document.title = 'STOREKEEPER';
    };
  }, [title]);
}
