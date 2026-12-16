import { Decimal } from 'decimal.js';
import type { Tx } from '../../../infra/database/prisma.service';
import type { Candidate } from '../domain/fefo';

interface CandidateRow {
  cell_id: string;
  cell_code: string;
  lot_id: string;
  available: { toString(): string };
  expires_on: string | null;
  lot_created_at: Date;
}

export async function findCandidates(tx: Tx, warehouseId: string, productId: string): Promise<Candidate[]> {
  const rows = await tx.$queryRaw<CandidateRow[]>`
    SELECT b.cell_id, c.code AS cell_code, b.lot_id, b.qty - b.reserved AS available,
           to_char(l.expires_on, 'YYYY-MM-DD') AS expires_on, l.created_at AS lot_created_at
    FROM stock_balances b
    JOIN cells c ON c.id = b.cell_id
    JOIN lots l ON l.id = b.lot_id
    WHERE b.warehouse_id = ${warehouseId}::uuid
      AND b.product_id = ${productId}::uuid
      AND b.qty > b.reserved
      AND c.kind = 'STORAGE'
      AND NOT c.is_blocked`;
  return rows.map((row) => ({
    cellId: row.cell_id,
    cellCode: row.cell_code,
    lotId: row.lot_id,
    available: new Decimal(row.available.toString()),
    expiresOn: row.expires_on,
    lotCreatedAt: row.lot_created_at,
  }));
}
