import { PAGE_SIZES, rangeLabel } from '../lib/paging';
import type { ReactNode } from 'react';

export function TableWrap({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="table-wrap" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}

interface PagerProps {
  page: number;
  size: number;
  total: number;
  capped?: boolean;
  onPage: (page: number) => void;
  onSize: (size: number) => void;
}

export function Pager({ page, size, total, capped, onPage, onSize }: PagerProps) {
  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <div className="list-footer">
      <label className="rows-select">
        Rows
        <select aria-label="Rows" value={size} onChange={(e) => onSize(Number(e.target.value))}>
          {PAGE_SIZES.map((option) => <option key={option}>{option}</option>)}
        </select>
      </label>
      <span className="hint">{`${rangeLabel(page, size, total)}${capped ? '+' : ''}`}</span>
      <span className="spacer" />
      <button type="button" className="btn btn-small" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        <span aria-hidden="true">←</span> Previous
      </button>
      <button type="button" className="btn btn-small" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next <span aria-hidden="true">→</span>
      </button>
    </div>
  );
}
