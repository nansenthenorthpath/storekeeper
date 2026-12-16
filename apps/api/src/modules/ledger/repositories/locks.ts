import { Prisma } from '@prisma/client';
import type { Tx } from '../../../infra/database/prisma.service';

export async function lockStockRowsIn(tx: Tx, scopes: ReadonlyArray<{ warehouseId: string; productIds: readonly string[] }>): Promise<void> {
  const byWarehouse = new Map<string, string[]>();
  for (const { warehouseId, productIds } of scopes) byWarehouse.set(warehouseId, [...(byWarehouse.get(warehouseId) ?? []), ...productIds]);
  for (const warehouseId of [...byWarehouse.keys()].sort()) await lockStockRows(tx, warehouseId, byWarehouse.get(warehouseId)!);
}

export async function lockStockRows(tx: Tx, warehouseId: string, productIds: readonly string[]): Promise<void> {
  const sorted = [...new Set(productIds)].sort();
  for (const productId of sorted) {
    await tx.$executeRaw`
      INSERT INTO warehouse_product_stock (warehouse_id, product_id)
      VALUES (${warehouseId}::uuid, ${productId}::uuid)
      ON CONFLICT DO NOTHING`;
  }
  if (!sorted.length) return;
  await tx.$queryRaw`
    SELECT 1 FROM warehouse_product_stock
    WHERE warehouse_id = ${warehouseId}::uuid AND product_id IN (${Prisma.join(sorted.map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY product_id
    FOR UPDATE`;
}
