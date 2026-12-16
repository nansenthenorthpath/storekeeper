export type Unit = 'PCS' | 'KG';

const qtyFormat = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 3 });
const moneyFormat = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const normalizeQty = (input: string): string => input.trim().replace(',', '.');

export function qtyError(input: string, unit: Unit): string | null {
  const value = normalizeQty(input);
  if (!/^\d+(\.\d+)?$/.test(value)) return 'Enter a number';
  if (Number(value) <= 0) return 'Quantity must be greater than zero';
  const decimals = value.split('.')[1]?.length ?? 0;
  if (unit === 'PCS' && decimals > 0 && !/^0+$/.test(value.split('.')[1]!)) return 'Pieces must be whole numbers';
  if (unit === 'KG' && decimals > 3) return 'Kilograms: up to 3 decimal places';
  return null;
}

export const formatQty = (value: string | number): string => qtyFormat.format(Number(value));
export const formatMoney = (value: string | number): string => moneyFormat.format(Number(value));
export const unitLabel = (unit: Unit): string => (unit === 'KG' ? 'kg' : 'pcs');

const toThousandths = (value: string): bigint => {
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
};

export function addQty(a: string, b: string): string {
  const sum = toThousandths(a) + toThousandths(b);
  const rest = (sum % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return rest ? `${sum / 1000n}.${rest}` : `${sum / 1000n}`;
}
