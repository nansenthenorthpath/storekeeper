import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

export function OfflineBanner() {
  const online = useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
  );
  if (online) return null;
  return (
    <div className="banner banner-warn" role="status">
      Немає зʼєднання. Зміни не збережуться, доки звʼязок не повернеться.
    </div>
  );
}
