export interface RowValues {
  qty: string;
  price: string;
  lotNumber: string;
  expiresOn: string;
}

export function checkValues(row: RowValues): string | null {
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(row.qty) || Number(row.qty) <= 0) return 'Quantity must be a positive number';
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(row.price)) return 'Price must be a number, zero or more';
  if (row.expiresOn && (!/^\d{4}-\d{2}-\d{2}$/.test(row.expiresOn) || Number.isNaN(Date.parse(row.expiresOn)))) return 'Expiry date must look like 2027-03-31';
  if (row.lotNumber.length > 64) return 'Lot number is longer than 64 characters';
  return null;
}

export function checkAgainstProduct(row: RowValues, product: { unit: string; isBatch: boolean }): string | null {
  if (product.unit === 'PCS' && !Number.isInteger(Number(row.qty))) return 'Pieces must be a whole number';
  if (product.isBatch && (!row.lotNumber || !row.expiresOn)) return 'This product needs a lot number and an expiry date';
  return null;
}
