import { parse } from 'csv-parse/sync';
import { readSheet } from 'read-excel-file/node';

export class ImportFileError extends Error {}

export interface RawRow {
  rowNumber: number;
  sku: string;
  barcode: string;
  name: string;
  qty: string;
  price: string;
  lotNumber: string;
  expiresOn: string;
}

const COLUMNS = { sku: 'sku', barcode: 'barcode', name: 'name', qty: 'qty', quantity: 'qty', price: 'price', lot: 'lotNumber', expires: 'expiresOn' } as const;

function text(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).trim();
}

export async function readRows(filename: string, file: Buffer, maxRows = 10_000): Promise<RawRow[]> {
  let table: unknown[][];
  try {
    table = filename.toLowerCase().endsWith('.xlsx')
      ? ((await readSheet(file)) as unknown[][])
      : (parse(file, { bom: true, relax_column_count: true, skip_empty_lines: false, delimiter: [',', ';'] }) as unknown[][]);
  } catch {
    throw new ImportFileError('The file could not be read. Check that it is a valid CSV or XLSX file');
  }
  const [head = [], ...body] = table;
  const keys = head.map((h) => COLUMNS[text(h).toLowerCase() as keyof typeof COLUMNS]);
  if (!keys.includes('qty') || !keys.includes('price') || !(keys.includes('sku') || keys.includes('barcode'))) {
    throw new ImportFileError('The file needs a header row with qty, price and sku or barcode columns');
  }
  const rows: RawRow[] = [];
  body.forEach((cells, index) => {
    if (!cells.some((c) => text(c))) return;
    const row: RawRow = { rowNumber: index + 2, sku: '', barcode: '', name: '', qty: '', price: '', lotNumber: '', expiresOn: '' };
    keys.forEach((key, i) => {
      if (key) row[key] = text(cells[i]);
    });
    rows.push(row);
  });
  if (rows.length > maxRows) throw new ImportFileError('The file has more than 10,000 rows');
  return rows;
}
