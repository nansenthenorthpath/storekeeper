import type { ReactNode } from 'react';
import { errorText } from '../api-client/error-text';
import { text } from '../i18n/text';

interface Props {
  isLoading: boolean;
  error: unknown;
  isEmpty?: boolean;
  emptyText?: string;
  emptyAction?: ReactNode;
  onRetry?: () => void;
  children: ReactNode;
}

export function QueryState({ isLoading, error, isEmpty, emptyText = 'Nothing found', emptyAction, onRetry, children }: Props) {
  if (isLoading) {
    return (
      <div className="skeleton" role="status" aria-label={text.states.loading}>
        {Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton-row" />)}
      </div>
    );
  }
  if (error) {
    return (
      <div className="state state-error" role="alert">
        <span>{errorText(error)}</span>
        {onRetry && (
          <button type="button" className="btn" onClick={onRetry}>
            {text.states.retry}
          </button>
        )}
      </div>
    );
  }
  if (isEmpty) {
    return (
      <div className="state state-empty">
        <span>{emptyText}</span>
        {emptyAction}
      </div>
    );
  }
  return <>{children}</>;
}
