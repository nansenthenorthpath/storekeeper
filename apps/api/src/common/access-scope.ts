import { forbidden } from './errors/app-error';

export type Role = 'STOREKEEPER' | 'MANAGER' | 'ADMIN';

export interface AccessScope {
  userId: string;
  role: Role;
  warehouseIds: readonly string[] | 'ALL';
}

export function canAccessWarehouse(scope: AccessScope, warehouseId: string): boolean {
  return scope.warehouseIds === 'ALL' || scope.warehouseIds.includes(warehouseId);
}

export function assertWarehouse(scope: AccessScope, warehouseId: string): void {
  if (!canAccessWarehouse(scope, warehouseId)) {
    throw forbidden('FORBIDDEN_WAREHOUSE', 'You are not assigned to this warehouse');
  }
}

export function warehouseFilter(scope: AccessScope): string[] | undefined {
  return scope.warehouseIds === 'ALL' ? undefined : [...scope.warehouseIds];
}
