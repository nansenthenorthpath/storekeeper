import { normalizeQty, Unit } from '../../../shared/lib/quantity';

export interface CountLine {
  key: string;
  productId: string;
  sku: string;
  name: string;
  unit: Unit;
  isBatch: boolean;
  lotNumber: string;
  counted: string;
}

interface Scanned {
  id: string;
  sku: string;
  name: string;
  unit: Unit;
  isBatch: boolean;
}

let sequence = 0;

function plusOne(value: string): string {
  const number = Number(normalizeQty(value));
  return Number.isFinite(number) ? String(Math.round((number + 1) * 1000) / 1000) : '1';
}

export function addProduct(lines: readonly CountLine[], product: Scanned): CountLine[] {
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = lines[index]!;
    if (line.productId === product.id) return lines.map((l, i) => (i === index ? { ...l, counted: plusOne(l.counted) } : l));
  }
  return [...lines, { key: `line-${++sequence}`, productId: product.id, sku: product.sku, name: product.name, unit: product.unit, isBatch: product.isBatch, lotNumber: '', counted: '1' }];
}

export type SubmitResult =
  | { ok: true; lines: Array<{ productId: string; counted: string; lotNumber?: string }> }
  | { ok: false; problem: string };

export function toSubmit(lines: readonly CountLine[]): SubmitResult {
  const out: Array<{ productId: string; counted: string; lotNumber?: string }> = [];
  for (const line of lines) {
    const counted = normalizeQty(line.counted);
    if (!counted) return { ok: false, problem: `${line.name}: enter the quantity` };
    if (line.unit === 'PCS' && !/^\d+$/.test(counted)) return { ok: false, problem: `${line.name}: whole numbers only` };
    if (!/^\d+(\.\d{1,3})?$/.test(counted)) return { ok: false, problem: `${line.name}: up to 3 decimal places` };
    if (line.isBatch && !line.lotNumber.trim()) return { ok: false, problem: `${line.name}: enter the lot number` };
    out.push({ productId: line.productId, counted, ...(line.isBatch ? { lotNumber: line.lotNumber.trim() } : {}) });
  }
  return { ok: true, lines: out };
}
