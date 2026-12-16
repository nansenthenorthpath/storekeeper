import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';

const VIRTUALIZE_ABOVE = 60;

export interface Reveal {
  index: number;
}

interface Props {
  ids: readonly string[];
  columns: number;
  empty: ReactNode;
  reveal: Reveal | null;
  renderRow: (index: number, ref?: (element: HTMLTableRowElement | null) => void) => ReactNode;
}

function Spacer({ height, columns }: { height: number; columns: number }) {
  if (height <= 0) return null;
  return (
    <tr className="virtual-spacer" aria-hidden="true">
      <td colSpan={columns} style={{ height }} />
    </tr>
  );
}

export function LinesBody({ ids, columns, empty, reveal, renderRow }: Props) {
  const body = useRef<HTMLTableSectionElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  const virtual = ids.length > VIRTUALIZE_ABOVE;
  const rows = useWindowVirtualizer<HTMLTableRowElement>({
    count: virtual ? ids.length : 0,
    estimateSize: () => (window.innerWidth <= 720 ? 280 : 76),
    getItemKey: (index) => ids[index] ?? index,
    overscan: 8,
    scrollMargin,
  });

  useLayoutEffect(() => {
    const element = body.current;
    if (!element || !virtual) return;
    const measure = () => setScrollMargin(Math.round(element.getBoundingClientRect().top + window.scrollY));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, [virtual]);

  useEffect(() => {
    if (!reveal) return;
    if (virtual) rows.scrollToIndex(reveal.index, { align: 'center' });
    else body.current?.querySelector(`[data-line-index="${reveal.index}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [reveal]);

  if (ids.length === 0) return <tbody ref={body}>{empty}</tbody>;
  if (!virtual) return <tbody ref={body}>{ids.map((_, index) => renderRow(index))}</tbody>;

  const items = rows.getVirtualItems();
  const first = items[0];
  const last = items[items.length - 1];
  return (
    <tbody ref={body}>
      <Spacer height={first ? first.start - scrollMargin : 0} columns={columns} />
      {items.map((item) => renderRow(item.index, rows.measureElement))}
      <Spacer height={last ? rows.getTotalSize() - (last.end - scrollMargin) : 0} columns={columns} />
    </tbody>
  );
}
