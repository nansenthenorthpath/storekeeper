import { addQty, normalizeQty, qtyError, Unit } from '../../../shared/lib/quantity';
import type { DocumentView } from '../api';

type ShippedLine = Pick<DocumentView['lines'][number], 'sku' | 'productName' | 'unit' | 'allocations'>;

export interface ShippedLot {
  lotId: string;
  lotNumber: string;
  expiresOn: string | null;
  sku: string;
  productName: string;
  unit: Unit;
  qty: string;
}

export function shippedLots(lines: ShippedLine[]): ShippedLot[] {
  const lots = new Map<string, ShippedLot>();
  for (const { sku, productName, unit, allocations } of lines) {
    for (const { lotId, lotNumber, expiresOn, qty } of allocations) {
      const lot = lots.get(lotId);
      lots.set(lotId, lot ? { ...lot, qty: addQty(lot.qty, qty) } : { lotId, lotNumber, expiresOn, sku, productName, unit, qty });
    }
  }
  return [...lots.values()];
}

const QTY = /^\d+(\.\d{1,3})?$/;

const toThousandths = (value: string): bigint => {
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
};

export function shortage(shipped: string, input: string): string | null {
  const actual = normalizeQty(input);
  if (!QTY.test(actual)) return null;
  const missing = toThousandths(shipped) - toThousandths(actual);
  if (missing <= 0n) return '0';
  const rest = (missing % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return rest ? `${missing / 1000n}.${rest}` : `${missing / 1000n}`;
}

const isZero = (value: string) => /^0+(\.0+)?$/.test(value);

export interface ReceiveRowErrors {
  qty?: string;
  cellId?: string;
}

export function receiveRowErrors(row: { shipped: string; unit: Unit; qty: string; cellId: string }): ReceiveRowErrors {
  const qty = normalizeQty(row.qty);
  if (isZero(qty)) return {};
  const problem = qtyError(qty, row.unit);
  if (problem) return { qty: problem };
  const [whole = '0', fraction = ''] = qty.split('.');
  if (toThousandths(`${whole}.${fraction.slice(0, 3)}`) > toThousandths(row.shipped)) return { qty: 'Не більше, ніж відправлено' };
  return row.cellId ? {} : { cellId: 'Оберіть комірку' };
}

export function receiveBody(rows: { lotId: string; qty: string; cellId: string }[]) {
  return {
    lines: rows.map((row) => {
      const qty = normalizeQty(row.qty);
      return isZero(qty) ? { lotId: row.lotId, qty: '0' } : { lotId: row.lotId, qty: String(qty).replace(/^(\d+)\.0+$/, '$1'), cellId: row.cellId };
    }),
  };
}
