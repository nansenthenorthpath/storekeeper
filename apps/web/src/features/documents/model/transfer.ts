import type { DocumentView } from '../api';

export function targetError(sourceId: string, targetId: string): string | null {
  if (!targetId) return 'Оберіть склад призначення';
  if (targetId === sourceId) return 'Склад призначення має відрізнятися від складу відправлення';
  return null;
}

export function canReceive(
  document: Pick<DocumentView, 'type' | 'status' | 'targetWarehouseId'>,
  me: { role: string; warehouseIds: readonly string[] } | undefined,
): boolean {
  return (
    document.type === 'TRANSFER' &&
    document.status === 'IN_TRANSIT' &&
    me?.role === 'STOREKEEPER' &&
    document.targetWarehouseId !== null &&
    me.warehouseIds.includes(document.targetWarehouseId)
  );
}
