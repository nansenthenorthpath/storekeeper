import type { ReactNode } from 'react';

interface Props {
  isLoading: boolean;
  error: unknown;
  isEmpty?: boolean;
  emptyText?: string;
  onRetry?: () => void;
  children: ReactNode;
}

export function QueryState({ isLoading, error, isEmpty, emptyText = 'Нічого не знайдено', onRetry, children }: Props) {
  if (isLoading) return <div className="state state-loading" role="status">Завантаження…</div>;
  if (error) {
    return (
      <div className="state state-error" role="alert">
        {error instanceof Error ? error.message : 'Помилка'}
        {onRetry && (
          <button type="button" className="btn btn-small" onClick={onRetry}>
            Спробувати ще раз
          </button>
        )}
      </div>
    );
  }
  if (isEmpty) return <div className="state state-empty">{emptyText}</div>;
  return <>{children}</>;
}
