import { PrismaClient } from '@prisma/client';
import { CheckpointService } from '../src/modules/reporting/services/checkpoint.service';

const PER_PRODUCT = 167;

async function main() {
  const db = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL });
  const started = Date.now();
  try {
    const [row] = await db.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM stock_movements`;
    if (row!.n >= 1_000_000n) return void console.log(`History already present: ${row!.n} movements`);
    const warehouses = await db.warehouse.findMany();
    for (const w of warehouses) {
      await db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
          await tx.$executeRaw`
            INSERT INTO documents (id, type, status, warehouse_id, year, number, date, author_id, posted_at, comment)
            SELECT gen_random_uuid(), 'RECEIPT', 'POSTED', ${w.id}::uuid, 2000, 900001, current_date, id, now(), 'Generated history'
            FROM users LIMIT 1`;
          await tx.$executeRaw`
            CREATE TEMP TABLE h ON COMMIT DROP AS
            SELECT p.id AS product_id, p.unit, gen_random_uuid() AS lot_id, p.is_batch,
              (SELECT array_agg(id ORDER BY code) FROM cells WHERE warehouse_id = ${w.id}::uuid AND kind = 'STORAGE') AS cells,
              row_number() OVER (ORDER BY p.sku)::int AS k, random() AS shift
            FROM products p`;
          await tx.$executeRaw`
            INSERT INTO lots (id, product_id, number, unit_cost, is_implicit)
            SELECT lot_id, product_id, 'HIST-' || k, 10 + k % 50, NOT is_batch FROM h`;
          await tx.$executeRaw`
            INSERT INTO stock_movements (document_id, kind, category, warehouse_id, cell_id, product_id, unit, lot_id, qty, amount, occurred_at)
            SELECT d.id, x.cat::"MovementKind", x.cat::"MovementCategory", ${w.id}::uuid, h.cells[1 + h.k % cardinality(h.cells)], h.product_id, h.unit, h.lot_id,
              x.qty, x.qty * (10 + h.k % 50), now() - interval '365 days' + (i + h.shift) * (interval '364 days' / ${PER_PRODUCT}::int)
            FROM h
            CROSS JOIN generate_series(0, ${PER_PRODUCT}::int - 1) i
            CROSS JOIN LATERAL (SELECT
              CASE i % 3 WHEN 0 THEN 10 WHEN 1 THEN -4 ELSE -6 END AS qty,
              CASE WHEN i % 3 = 0 THEN 'RECEIPT' WHEN i % 30 = 29 THEN 'WRITE_OFF' ELSE 'SHIPMENT' END AS cat) x
            CROSS JOIN (SELECT id FROM documents WHERE warehouse_id = ${w.id}::uuid AND year = 2000 AND number = 900001) d
            ORDER BY 11`;
          await tx.$executeRaw`
            INSERT INTO stock_balances (cell_id, product_id, lot_id, warehouse_id, unit, qty)
            SELECT m.cell_id, m.product_id, m.lot_id, m.warehouse_id, m.unit, sum(m.qty)
            FROM stock_movements m JOIN h ON h.lot_id = m.lot_id GROUP BY 1, 2, 3, 4, 5`;
          await tx.$executeRaw`
            INSERT INTO warehouse_product_stock AS s (warehouse_id, product_id, on_hand)
            SELECT ${w.id}::uuid, m.product_id, sum(m.qty) FROM stock_movements m JOIN h ON h.lot_id = m.lot_id GROUP BY 2
            ON CONFLICT (warehouse_id, product_id) DO UPDATE SET on_hand = s.on_hand + EXCLUDED.on_hand`;
          await tx.$executeRaw`UPDATE warehouse_product_stock SET below_min = on_hand < min_qty WHERE warehouse_id = ${w.id}::uuid`;
        },
        { timeout: 600_000 },
      );
      console.log(`${w.name}: done in ${Math.round((Date.now() - started) / 1000)}s`);
    }
    await db.$executeRaw`ANALYZE`;
    const months = await new CheckpointService(db as never).buildClosed();
    const [check] = await db.$queryRaw<Array<{ movements: bigint; differences: bigint }>>`
      SELECT (SELECT count(*) FROM stock_movements) AS movements, count(*) AS differences
      FROM (SELECT cell_id, product_id, lot_id, sum(qty) AS qty FROM stock_movements GROUP BY 1, 2, 3) m
      FULL JOIN stock_balances b USING (cell_id, product_id, lot_id)
      WHERE coalesce(m.qty, 0) <> coalesce(b.qty, 0)`;
    await db.$executeRaw`ANALYZE`;
    console.log(`${check!.movements} movements, ${months} monthly checkpoints, ${check!.differences} reconciliation differences, ${Math.round((Date.now() - started) / 1000)}s`);
    if (check!.differences > 0n) process.exit(1);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
