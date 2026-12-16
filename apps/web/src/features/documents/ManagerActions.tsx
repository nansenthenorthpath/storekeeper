import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '../../shared/api-client/client';
import { ErrorBanner } from '../../shared/ui/ErrorBanner';
import { approveDocument, documentKeys, DocumentView, rejectDocument, reverseDocument } from './api';
import { lineProblemText } from './model/line-problem';

type Ask = 'reject' | 'reverse' | null;

export function ManagerActions({ document }: { document: DocumentView }) {
  const client = useQueryClient();
  const [ask, setAsk] = useState<Ask>(null);
  const [text, setText] = useState('');
  const action = useMutation({
    mutationFn: (kind: 'approve' | 'reject' | 'reverse') =>
      kind === 'approve' ? approveDocument(document.id) : kind === 'reject' ? rejectDocument(document.id, text) : reverseDocument(document.id, text),
    onSuccess: (updated) => {
      setAsk(null);
      setText('');
      client.setQueryData(documentKeys.one(updated.id), updated);
      void client.invalidateQueries({ queryKey: ['stock'] });
      void client.invalidateQueries({ queryKey: documentKeys.all, refetchType: 'none' });
    },
  });

  if (document.type === 'DISCREPANCY') return null;
  if (document.status !== 'PENDING_APPROVAL' && document.status !== 'POSTED') return null;
  const problems = action.error instanceof ApiError ? (action.error.details?.lines ?? []) : [];
  const open = (next: Ask) => {
    action.reset();
    setText('');
    setAsk(next);
  };

  return (
    <div className="panel" style={{ marginTop: '1rem' }}>
      {problems.length ? (
        <div className="banner banner-error" role="alert">
          {action.variables === 'reverse' ? 'Cannot reverse. These lines are in the way:' : 'Cannot approve:'}
          <ul>
            {problems.map((problem) => {
              const line = document.lines.find((l) => l.id === problem.lineId);
              return (
                <li key={problem.lineId}>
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
      {ask ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            action.mutate(ask);
          }}
        >
          <label className="field">
            {ask === 'reject' ? 'What the storekeeper should fix' : 'Reason for reversal'}
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} autoFocus maxLength={1000} />
          </label>
          <div className="row" style={{ marginTop: '0.5rem' }}>
            <span className="spacer" />
            <button type="button" className="btn" onClick={() => open(null)} disabled={action.isPending}>Cancel</button>
            <button type="submit" className="btn btn-danger" disabled={action.isPending || !text.trim()}>
              {ask === 'reject' ? 'Reject' : 'Reverse'}
            </button>
          </div>
        </form>
      ) : (
        <div className="row">
          <span className="hint">
            {document.status === 'PENDING_APPROVAL' ? 'This write-off over 10,000 UAH is waiting for your decision.' : 'Reversing restores the stock and keeps the history.'}
          </span>
          <span className="spacer" />
          {document.status === 'PENDING_APPROVAL' ? (
            <>
              <button className="btn btn-danger" onClick={() => open('reject')} disabled={action.isPending}>Reject</button>
              <button className="btn btn-primary" onClick={() => action.mutate('approve')} disabled={action.isPending}>
                {action.isPending ? 'Approving…' : 'Approve and post'}
              </button>
            </>
          ) : (
            <button className="btn btn-danger" onClick={() => open('reverse')}>Reverse</button>
          )}
        </div>
      )}
    </div>
  );
}
