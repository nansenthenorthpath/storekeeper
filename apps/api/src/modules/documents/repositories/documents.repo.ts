import type { Tx } from '../../../infra/database/prisma.service';
import type { DocumentType } from '../domain/state-machine';

export async function lockDocument(tx: Tx, documentId: string): Promise<{ status: string } | undefined> {
  const rows = await tx.$queryRaw<Array<{ status: string }>>`
    SELECT status::text AS status FROM documents WHERE id = ${documentId}::uuid FOR UPDATE`;
  return rows[0];
}

export async function nextNumber(tx: Tx, type: DocumentType, warehouseId: string, year: number): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ last: number }>>`
    INSERT INTO document_counters (type, warehouse_id, year, last)
    VALUES (${type}::"DocumentType", ${warehouseId}::uuid, ${year}, 1)
    ON CONFLICT (type, warehouse_id, year) DO UPDATE SET last = document_counters.last + 1
    RETURNING last`;
  return rows[0]!.last;
}

export async function lockReservedDocument(tx: Tx, documentId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM documents WHERE id = ${documentId}::uuid AND status = 'RESERVED' FOR UPDATE SKIP LOCKED`;
  return rows.length > 0;
}
