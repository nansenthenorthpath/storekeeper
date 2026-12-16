import { Link } from 'react-router-dom';
import { formatQty, unitLabel } from '../../shared/lib/quantity';
import type { DocumentView } from './api';

export function TransferDetails({ document }: { document: DocumentView }) {
  const act = document.discrepancy;
  return (
    <>
      {document.parentId && <p><Link to={`/documents/${document.parentId}`}>Transfer this report belongs to</Link></p>}
      {document.type === 'TRANSFER' && (
        <p>
          {document.warehouseName} → {document.targetWarehouseName ?? '—'}
          {document.shippedByName ? ` · shipped by ${document.shippedByName}` : ''}
          {document.shippedAt ? `, ${new Date(document.shippedAt).toLocaleString('en-GB')}` : ''}
          {document.receivedByName ? ` · received by ${document.receivedByName}` : ''}
        </p>
      )}
      {act && (
        <div className="banner banner-warn" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
          Discrepancy report <Link className="mono" to={`/documents/${act.id}`}>{act.displayNumber}</Link>
          <ul>
            {act.lines.map((line) => (
              <li key={line.lotId}>
                <span className="mono">{line.sku}</span> {line.productName} · {line.lotNumber}: {formatQty(line.qty)} {unitLabel(line.unit)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
