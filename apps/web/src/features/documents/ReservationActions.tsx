import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../shared/api-client/client';
import { ErrorBanner } from '../../shared/ui/ErrorBanner';
import { documentKeys, DocumentView, postDocument, releaseDocument } from './api';
import { lineProblemText } from './model/line-problem';

export function ReservationActions({ document }: { document: DocumentView }) {
  const client = useQueryClient();
  const action = useMutation({
    mutationFn: (kind: 'post' | 'release') => (kind === 'post' ? postDocument(document.id) : releaseDocument(document.id)),
    onSuccess: (updated) => {
      client.setQueryData(documentKeys.one(updated.id), updated);
      void client.invalidateQueries({ queryKey: ['stock'] });
      void client.invalidateQueries({ queryKey: documentKeys.all, refetchType: 'none' });
    },
    onError: (error) => {
      if (error instanceof ApiError && (error.code === 'RESERVATION_EXPIRED' || error.code === 'INVALID_TRANSITION')) {
        void client.invalidateQueries({ queryKey: documentKeys.one(document.id) });
      }
    },
  });
  const problems = action.error instanceof ApiError ? (action.error.details?.lines ?? []) : [];
  return (
    <div className="panel" style={{ marginTop: '1rem' }}>
      {problems.length ? (
        <div className="banner banner-error" role="alert">
          Cannot post. These lines are in the way:
          <ul>
            {problems.map((problem, i) => {
              const line = document.lines.find((l) => l.id === problem.lineId);
              return (
                <li key={`${problem.lineId}:${i}`}>
                  {line ? `${line.position + 1}. ${line.sku} ${line.productName}: ` : ''}
                  {lineProblemText(problem)}
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <ErrorBanner error={action.error} />
      )}
      <div className="row">
        <span className="hint">
          {document.reservedUntil ? `Stock is reserved until ${new Date(document.reservedUntil).toLocaleString('en-GB')}` : 'Stock is reserved'}
        </span>
        <span className="spacer" />
        <button className="btn" onClick={() => action.mutate('release')} disabled={action.isPending}>Release reservation</button>
        <button className="btn btn-primary" onClick={() => action.mutate('post')} disabled={action.isPending}>Post</button>
      </div>
    </div>
  );
}
