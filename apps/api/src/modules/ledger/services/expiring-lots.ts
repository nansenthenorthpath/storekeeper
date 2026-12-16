import { Prisma } from '@prisma/client';

export interface ExpiringLot {
  lotId: string;
  sku: string;
  name: string;
  unit: 'PCS' | 'KG';
  lotNumber: string;
  expiresOn: string;
  qty: string;
}

export function findExpiringLots(db: Prisma.TransactionClient, warehouseId: string, from: string, withinDays: number): Promise<ExpiringLot[]> {
  return db.$queryRaw<ExpiringLot[]>`
    SELECT l.id AS "lotId", p.sku, p.name, p.unit::text AS unit, l.number AS "lotNumber",
      to_char(l.expires_on, 'YYYY-MM-DD') AS "expiresOn", trim_scale(sum(b.qty))::text AS qty
    FROM stock_balances b
    JOIN cells c ON c.id = b.cell_id AND c.kind = 'STORAGE'
    JOIN lots l ON l.id = b.lot_id
    JOIN products p ON p.id = b.product_id
    WHERE b.warehouse_id = ${warehouseId}::uuid AND b.qty > 0
      AND l.expires_on BETWEEN ${from}::date AND ${from}::date + ${withinDays}::int
    GROUP BY l.id, p.id
    ORDER BY l.expires_on, p.sku`;
}
