import type { CountLine } from './count-session';

const keyOf = (inventoryId: string, cellId: string) => `storekeeper.count.${inventoryId}.${cellId}`;

export function loadCount(inventoryId: string, cellId: string): CountLine[] {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(keyOf(inventoryId, cellId)) ?? '[]');
    return Array.isArray(value) ? (value as CountLine[]).map((line, index) => ({ ...line, key: `saved-${index}` })) : [];
  } catch {
    return [];
  }
}

export function saveCount(inventoryId: string, cellId: string, lines: readonly CountLine[]): void {
  if (lines.length) sessionStorage.setItem(keyOf(inventoryId, cellId), JSON.stringify(lines));
  else clearCount(inventoryId, cellId);
}

export function clearCount(inventoryId: string, cellId: string): void {
  sessionStorage.removeItem(keyOf(inventoryId, cellId));
}
