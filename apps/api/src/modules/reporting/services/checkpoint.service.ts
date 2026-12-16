import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infra/database/prisma.service';

@Injectable()
export class CheckpointService {
  constructor(private readonly prisma: PrismaService) {}

  async buildClosed(): Promise<number> {
    let built = 0;
    const due = await this.prisma.$queryRaw<Array<{ id: string; month_end: Date }>>`
      SELECT w.id, (m AT TIME ZONE w.time_zone) AS month_end
      FROM warehouses w
      CROSS JOIN LATERAL (SELECT min(occurred_at) AS first FROM stock_movements s WHERE s.warehouse_id = w.id) f
      CROSS JOIN LATERAL generate_series(
        date_trunc('month', f.first AT TIME ZONE w.time_zone) + interval '1 month',
        date_trunc('month', (now() - interval '1 hour') AT TIME ZONE w.time_zone),
        interval '1 month') m
      WHERE f.first IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM checkpoint_marks k WHERE k.warehouse_id = w.id AND k.month_start = (m AT TIME ZONE w.time_zone))
      ORDER BY w.id, m`;
    for (const { id, month_end } of due) {
      built += await this.prisma.$transaction(
        async (tx) => {
          const inserted = await tx.$executeRaw`
            INSERT INTO checkpoint_marks (warehouse_id, month_start) VALUES (${id}::uuid, ${month_end}) ON CONFLICT DO NOTHING`;
          if (!inserted) return 0;
          const [prev] = await tx.$queryRaw<Array<{ at: Date | null }>>`
            SELECT max(month_start) AS at FROM checkpoint_marks WHERE warehouse_id = ${id}::uuid AND month_start < ${month_end}`;
          const since = prev!.at ?? new Date(0);
          await tx.$executeRaw`
            INSERT INTO balance_checkpoints (warehouse_id, month_start, product_id, lot_id, transit, qty, amount)
            SELECT ${id}::uuid, ${month_end}, product_id, lot_id, transit, sum(qty), sum(amount) FROM (
              SELECT product_id, lot_id, transit, qty, amount FROM balance_checkpoints WHERE warehouse_id = ${id}::uuid AND month_start = ${since}
              UNION ALL
              SELECT m.product_id, m.lot_id, c.kind = 'TRANSIT', m.qty, m.amount FROM stock_movements m JOIN cells c ON c.id = m.cell_id
              WHERE m.warehouse_id = ${id}::uuid AND m.occurred_at >= ${since} AND m.occurred_at < ${month_end}
            ) x GROUP BY product_id, lot_id, transit HAVING sum(qty) <> 0 OR sum(amount) <> 0`;
          await tx.$executeRaw`
            INSERT INTO turnover_monthly (warehouse_id, month_end, product_id, category, qty, amount)
            SELECT ${id}::uuid, ${month_end}, m.product_id, m.category, sum(m.qty), sum(m.amount)
            FROM stock_movements m JOIN cells c ON c.id = m.cell_id
            WHERE m.warehouse_id = ${id}::uuid AND m.occurred_at >= ${since} AND m.occurred_at < ${month_end} AND c.kind = 'STORAGE'
            GROUP BY m.product_id, m.category`;
          return 1;
        },
        { timeout: 120_000 },
      );
    }
    return built;
  }
}
