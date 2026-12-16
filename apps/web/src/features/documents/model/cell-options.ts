import { addQty, formatQty, Unit, unitLabel } from '../../../shared/lib/quantity';

export interface CellLot {
  cellId: string;
  available: string;
  expired: boolean;
}

interface Cell {
  id: string;
  code: string;
  isBlocked: boolean;
}

export interface CellOption {
  value: string;
  label: string;
  disabled: boolean;
}

export interface CellGroup {
  label: string;
  options: CellOption[];
}

interface Input {
  cells: readonly Cell[];
  lots: readonly CellLot[];
  unit: Unit;
  mode: 'take' | 'put';
  includeExpired: boolean;
  allowBlocked?: boolean;
  selected: string;
}

export function cellOptions({ cells, lots, unit, mode, includeExpired, allowBlocked = false, selected }: Input): CellGroup[] {
  const held = new Map<string, string | null>();
  for (const lot of lots) {
    const usable = includeExpired || !lot.expired;
    const before = held.get(lot.cellId) ?? null;
    held.set(lot.cellId, usable ? addQty(before ?? '0', lot.available) : before);
  }
  const withProduct: CellOption[] = [];
  const others: CellOption[] = [];
  for (const cell of cells) {
    const qty = held.get(cell.id);
    const blocked = cell.isBlocked ? ' · blocked' : '';
    if (qty === undefined) {
      others.push({ value: cell.id, label: `${cell.code}${blocked}`, disabled: cell.isBlocked });
    } else if (qty === null) {
      withProduct.push({ value: cell.id, label: `${cell.code} · expired${blocked}`, disabled: true });
    } else {
      withProduct.push({ value: cell.id, label: `${cell.code} · ${formatQty(qty)} ${unitLabel(unit)}${blocked}`, disabled: cell.isBlocked && !allowBlocked });
    }
  }
  const groups: CellGroup[] = [];
  if (withProduct.length) groups.push({ label: 'With this product', options: withProduct });
  if (mode === 'put' && others.length) groups.push({ label: 'Other cells', options: others });
  if (selected && !groups.some((g) => g.options.some((o) => o.value === selected))) {
    const cell = cells.find((c) => c.id === selected);
    groups.push({ label: 'Selected', options: [{ value: selected, label: cell ? `${cell.code} · 0 ${unitLabel(unit)}` : '…', disabled: false }] });
  }
  return groups;
}
