import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, call, Schemas } from '../../shared/api-client/client';
import { formatQty, unitLabel } from '../../shared/lib/quantity';
import { useLiveRoom } from '../../shared/lib/realtime/use-live-room';
import { usePageTitle } from '../../shared/lib/use-page-title';
import { QueryState } from '../../shared/ui/QueryState';
import { useMe } from '../auth';

type State = { isLoading: boolean; error: Error | null; refetch: () => unknown };

function Card({ title, query, empty, count, action, children }: { title: string; query: State; empty: string; count: number | undefined; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel home-card" aria-label={title}>
      <header>
        <h2>{title}</h2>
        {action}
      </header>
      <QueryState isLoading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} isEmpty={count === 0} emptyText={empty}>
        <ul>{children}</ul>
      </QueryState>
    </section>
  );
}

function DocumentItems({ items }: { items: Schemas['DocumentSummary'][] | undefined }) {
  return (
    <>
      {items?.map((d) => (
        <li key={d.id}>
          <Link to={`/documents/${d.id}`}>
            <span className="mono">{d.displayNumber}</span>
            <span className="hint">{d.targetWarehouseName ? `${d.warehouseName} → ${d.targetWarehouseName}` : d.warehouseName}</span>
          </Link>
        </li>
      ))}
    </>
  );
}

export function HomePage() {
  usePageTitle('Home');
  const me = useMe();
  const client = useQueryClient();
  const userId = me.data?.id;
  const refresh = () => void client.invalidateQueries({ queryKey: ['notifications'] });
  useLiveRoom(userId ? `user:${userId}` : null, refresh);
  const alerts = useQuery({ queryKey: ['notifications', 'list'], queryFn: () => call(api.GET('/api/notifications', { params: { query: { pageSize: 10 } } })) });
  const expiring = useQuery({ queryKey: ['notifications', 'expiring'], queryFn: () => call(api.GET('/api/notifications/expiring')) });
  const approvals = useQuery({ queryKey: ['documents', 'home', 'PENDING_APPROVAL'], queryFn: () => call(api.GET('/api/documents', { params: { query: { status: 'PENDING_APPROVAL', limit: 10 } } })) });
  const transit = useQuery({ queryKey: ['documents', 'home', 'IN_TRANSIT'], queryFn: () => call(api.GET('/api/documents', { params: { query: { status: 'IN_TRANSIT', limit: 10 } } })) });
  const read = useMutation({
    mutationFn: (id: string | null) => (id ? call(api.POST('/api/notifications/{id}/read', { params: { path: { id } } })) : call(api.POST('/api/notifications/read-all'))),
    onSuccess: refresh,
  });
  const mine = new Set(me.data?.warehouseIds ?? []);
  const incoming = transit.data?.items.filter((d) => me.data?.role !== 'STOREKEEPER' || (d.targetWarehouseId && mine.has(d.targetWarehouseId)));
  const unread = alerts.data?.items.filter((n) => !n.readAt).length ?? 0;
  return (
    <>
      <h1 className="visually-hidden">Home</h1>
      <div className="home-grid">
        <Card title="Below minimum" query={alerts} count={alerts.data?.items.length} empty="No low-stock alerts" action={unread > 0 && <button type="button" className="btn btn-small" onClick={() => read.mutate(null)}>Mark all read</button>}>
          {alerts.data?.items.map((n) => (
            <li key={n.id} className="home-alert" data-unread={!n.readAt}>
              <div>
                <span className="mono">{n.sku}</span> {n.productName}
                <span className="hint">{n.warehouse} · {new Date(n.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</span>
              </div>
              {!n.readAt && <button type="button" className="btn btn-small" aria-label={`Mark ${n.sku} read`} onClick={() => read.mutate(n.id)}>Mark read</button>}
            </li>
          ))}
        </Card>
        <Card title="Expiring within 7 days" query={expiring} count={expiring.data?.items.length} empty="Nothing expires this week">
          {expiring.data?.items.map((lot) => (
            <li key={`${lot.warehouse}-${lot.lotId}`} className="home-alert">
              <div>
                <span className="mono">{lot.sku}</span> {lot.name}
                <span className="hint">Lot {lot.lotNumber} · {formatQty(lot.qty)} {unitLabel(lot.unit)} · {new Date(lot.expiresOn).toLocaleDateString('en-GB')} · {lot.warehouse}</span>
              </div>
            </li>
          ))}
        </Card>
        <Card title="Waiting for approval" query={approvals} count={approvals.data?.items.length} empty="No documents are waiting">
          <DocumentItems items={approvals.data?.items} />
        </Card>
        <Card title="On the way here" query={transit} count={incoming?.length} empty="No goods are in transit">
          <DocumentItems items={incoming} />
        </Card>
      </div>
    </>
  );
}
