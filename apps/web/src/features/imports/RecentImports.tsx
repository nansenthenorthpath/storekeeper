import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, call } from '../../shared/api-client/client';
import { QueryState } from '../../shared/ui/QueryState';
import { Pager, TableWrap } from '../../shared/ui/TableWrap';

const LABEL = { UPLOADED: 'Waiting', PARSING: 'Reading', READY: 'Ready', FAILED: 'Failed' } as const;

export function RecentImports() {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const list = useQuery({
    queryKey: ['imports', 'list', page, size],
    queryFn: () => call(api.GET('/api/imports', { params: { query: { page, pageSize: size } } })),
    placeholderData: keepPreviousData,
  });
  return (
    <section className="panel" aria-label="Past imports">
      <h2 className="panel-title">Past imports</h2>
      <QueryState isLoading={list.isLoading} error={list.error} isEmpty={list.data?.items.length === 0} emptyText="Files you upload will appear here." onRetry={() => list.refetch()}>
        {list.data && (
          <>
            <TableWrap label="Past imports"><table className="cards">
              <thead><tr><th>File</th><th>Warehouse</th><th>Uploaded</th><th>Result</th></tr></thead>
              <tbody>{list.data.items.map((job) => (
                <tr key={job.id}>
                  <td className="wide" data-label="File"><Link to={`/imports/${job.id}`}>{job.filename}</Link></td>
                  <td data-label="Warehouse">{job.warehouse}</td>
                  <td data-label="Uploaded">{new Date(job.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                  <td data-label="Result">{job.documentId ? <Link to={`/documents/${job.documentId}`}>Receipt created</Link> : LABEL[job.status]}</td>
                </tr>
              ))}</tbody>
            </table></TableWrap>
            <Pager page={page} size={size} total={list.data.total} onPage={setPage} onSize={(next) => { setSize(next); setPage(1); }} />
          </>
        )}
      </QueryState>
    </section>
  );
}
