export type Unit = 'PCS' | 'KG';

const qtyFormat = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 3 });
const moneyFormat = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const normalizeQty = (input: string): string => input.trim().replace(',', '.');

export function qtyError(input: string, unit: Unit): string | null {
  const value = normalizeQty(input);
  if (!/^\d+(\.\d+)?$/.test(value)) return 'Введіть число';
  if (Number(value) <= 0) return 'Кількість має бути більшою за нуль';
  const decimals = value.split('.')[1]?.length ?? 0;
  if (unit === 'PCS' && decimals > 0 && !/^0+$/.test(value.split('.')[1]!)) return 'Для штук — лише цілі числа';
  if (unit === 'KG' && decimals > 3) return 'Для кілограмів — до 3 знаків після коми';
  return null;
}

export const formatQty = (value: string | number): string => qtyFormat.format(Number(value));
export const formatMoney = (value: string | number): string => moneyFormat.format(Number(value));
export const unitLabel = (unit: Unit): string => (unit === 'KG' ? 'кг' : 'шт');

const toThousandths = (value: string): bigint => {
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
};

export function addQty(a: string, b: string): string {
  const sum = toThousandths(a) + toThousandths(b);
  const rest = (sum % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return rest ? `${sum / 1000n}.${rest}` : `${sum / 1000n}`;
}
