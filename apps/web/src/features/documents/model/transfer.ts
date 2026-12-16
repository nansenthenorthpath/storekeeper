import type { DocumentView } from '../api';

export function targetError(sourceId: string, targetId: string): string | null {
  if (!targetId) return 'Choose a destination warehouse';
  if (targetId === sourceId) return 'The destination must differ from the source warehouse';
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
