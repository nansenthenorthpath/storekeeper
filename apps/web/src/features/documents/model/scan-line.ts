import { normalizeQty } from '../../../shared/lib/quantity';

interface ScannedProduct {
  id: string;
}

export type ScanResult = { kind: 'append'; qty: string } | { kind: 'increment'; index: number; qty: string };

function addOne(value: string): string {
  const normalized = normalizeQty(value);
  if (!/^\d+(\.\d{1,3})?$/.test(normalized)) return '1';
  const [whole = '0', fraction = ''] = normalized.split('.');
  const thousandths = BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0')) + 1000n;
  const text = (thousandths / 1000n).toString();
  const rest = (thousandths % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return rest ? `${text}.${rest}` : text;
}

export function scanIntoLines(lines: ReadonlyArray<{ productId: string; qty: string }>, product: ScannedProduct): ScanResult {
  for (let index = lines.length - 1; index >= 0; index--) {
    if (lines[index]!.productId === product.id) return { kind: 'increment', index, qty: addOne(lines[index]!.qty) };
  }
  return { kind: 'append', qty: '1' };
}
