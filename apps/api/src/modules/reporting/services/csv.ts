const NUMERIC = /^-?\d+(\.\d+)?$/;

function cell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (!NUMERIC.test(text) && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows: ReadonlyArray<object>): string {
  const flat = rows.map((row) =>
    Object.fromEntries(Object.entries(row).flatMap(([key, value]) => (value && typeof value === 'object' ? Object.entries(value).map(([k, v]) => [`${key} ${k}`, v]) : [[key, value]]))),
  );
  if (!flat.length) return '';
  const headers = Object.keys(flat[0]!);
  return [headers, ...flat.map((row) => headers.map((h) => row[h]))].map((line) => line.map(cell).join(',')).join('\r\n');
}
