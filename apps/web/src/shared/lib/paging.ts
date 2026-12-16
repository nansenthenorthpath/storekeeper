export const PAGE_SIZES = [10, 20, 50, 100] as const;

export function pageSizeFrom(value: string | null): number {
  return PAGE_SIZES.find((size) => String(size) === value) ?? PAGE_SIZES[0];
}

export function rangeLabel(page: number, size: number, total: number): string {
  if (total === 0) return '0 of 0';
  return `${(page - 1) * size + 1}–${Math.min(page * size, total)} of ${total}`;
}
