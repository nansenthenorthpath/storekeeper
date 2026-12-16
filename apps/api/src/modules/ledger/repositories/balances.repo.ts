import { Prisma } from '@prisma/client';
import { Decimal } from 'decimal.js';
import { conflict } from '../../../common/errors/app-error';
import type { Tx } from '../../../infra/database/prisma.service';
import type { Candidate } from '../domain/fefo';

interface CandidateRow {
  cell_id: string;
  cell_code: string;
  cell_blocked: boolean;
  lot_id: string;
  available: { toString(): string };
  expires_on: string | null;
  lot_created_at: Date;
}

export async function findCandidates(tx: Tx, warehouseId: string, productId: string): Promise<Candidate[]> {
  const rows = await tx.$queryRaw<CandidateRow[]>`
    SELECT b.cell_id, c.code AS cell_code, c.is_blocked AS cell_blocked, b.lot_id, b.qty - b.reserved AS available,
           to_char(l.expires_on, 'YYYY-MM-DD') AS expires_on, l.created_at AS lot_created_at
    FROM stock_balances b
    JOIN cells c ON c.id = b.cell_id
    JOIN lots l ON l.id = b.lot_id
    WHERE b.warehouse_id = ${warehouseId}::uuid
      AND b.product_id = ${productId}::uuid
      AND b.qty > b.reserved
      AND c.kind = 'STORAGE'
      AND NOT EXISTS (SELECT 1 FROM cell_count_holds h WHERE h.cell_id = c.id AND h.expires_at > clock_timestamp())
    FOR SHARE OF c`;
  return rows.map((row) => ({
    cellId: row.cell_id,
    cellCode: row.cell_code,
    cellBlocked: row.cell_blocked,
    lotId: row.lot_id,
    available: new Decimal(row.available.toString()),
    expiresOn: row.expires_on,
    lotCreatedAt: row.lot_created_at,
  }));
}

export async function lockCells(tx: Tx, cellIds: readonly string[]): Promise<Map<string, boolean>> {
  const sorted = [...new Set(cellIds)].sort();
  if (!sorted.length) return new Map();
  const rows = await tx.$queryRaw<Array<{ id: string; is_blocked: boolean }>>`
    SELECT id, is_blocked FROM cells
    WHERE id IN (${Prisma.join(sorted.map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY id
    FOR SHARE`;
  const held = await tx.$queryRaw<Array<{ id: string; code: string }>>`
    SELECT c.id, c.code FROM cell_count_holds h JOIN cells c ON c.id = h.cell_id
    WHERE h.expires_at > clock_timestamp() AND h.cell_id IN (${Prisma.join(sorted.map((id) => Prisma.sql`${id}::uuid`))})`;
  if (held.length) throw conflict('CELL_ON_COUNT_HOLD', `Cell ${held.map((c) => c.code).join(', ')} is frozen for a stock count. Try again in a few minutes`);
  return new Map(rows.map((row) => [row.id, row.is_blocked]));
}

export async function warehouseToday(tx: Tx, warehouseId: string): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ today: string }>>`
    SELECT to_char((now() AT TIME ZONE w.time_zone)::date, 'YYYY-MM-DD') AS today FROM warehouses w WHERE w.id = ${warehouseId}::uuid`;
  return rows[0]!.today;
}
