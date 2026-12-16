import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { badRequest } from '../../../common/errors/app-error';
import { PrismaService } from '../../../infra/database/prisma.service';
import type { BelowMinReport, ExpiringReport, ReportQuery, StockAtReport, TurnoverReport, TurnoverRow } from '../dto/reports.dto';

const inWarehouse = (column: Prisma.Sql, id?: string) => (id ? Prisma.sql`AND ${column} = ${id}::uuid` : Prisma.empty);
const paged = (query: ReportQuery, all: boolean) => (all ? Prisma.empty : Prisma.sql`LIMIT ${query.pageSize ?? 10} OFFSET ${((query.page ?? 1) - 1) * (query.pageSize ?? 10)}`);
const FIELDS = ['opening', 'receipts', 'shipments', 'writeOffs', 'transfersIn', 'transfersOut', 'adjustments', 'closing'] as const;
const CATEGORY = { receipts: 'RECEIPT', shipments: 'SHIPMENT', writeOffs: 'WRITE_OFF', transfersIn: 'TRANSFER_IN', transfersOut: 'TRANSFER_OUT', adjustments: 'ADJUSTMENT' } as const;

type Row = Record<string, string | number | boolean | null>;

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async stockAt(query: ReportQuery, all = false): Promise<StockAtReport> {
    const at = query.at ? new Date(query.at) : new Date();
    const like = `%${(query.q ?? '').replace(/[\\%_]/g, '\\$&')}%`;
    const matching = query.q
      ? Prisma.sql`WHERE pr.sku ILIKE ${like} OR pr.name ILIKE ${like} OR EXISTS (SELECT 1 FROM barcodes bc WHERE bc.product_id = pr.id AND bc.code = ${query.q})`
      : Prisma.empty;
    const rows = await this.prisma.$queryRaw<Row[]>`
      WITH base AS (
        SELECT w.id AS warehouse_id, w.name AS warehouse, coalesce(k.at, '-infinity') AS since
        FROM warehouses w
        LEFT JOIN LATERAL (SELECT max(month_start) AS at FROM checkpoint_marks WHERE warehouse_id = w.id AND month_start <= ${at}) k ON true
        WHERE true ${inWarehouse(Prisma.sql`w.id`, query.warehouseId)}
      ), parts AS (
        SELECT b.warehouse_id, p.product_id, p.lot_id, p.transit, p.qty, p.amount
        FROM base b JOIN balance_checkpoints p ON p.warehouse_id = b.warehouse_id AND p.month_start = b.since
        UNION ALL
        SELECT b.warehouse_id, m.product_id, m.lot_id, c.kind = 'TRANSIT', sum(m.qty), sum(m.amount)
        FROM base b JOIN stock_movements m ON m.warehouse_id = b.warehouse_id AND m.occurred_at >= b.since AND m.occurred_at <= ${at}
        JOIN cells c ON c.id = m.cell_id
        GROUP BY 1, 2, 3, 4
      ), sums AS (
        SELECT warehouse_id, product_id, lot_id,
          coalesce(sum(qty) FILTER (WHERE NOT transit), 0) AS qty, coalesce(sum(amount) FILTER (WHERE NOT transit), 0) AS amount,
          coalesce(sum(qty) FILTER (WHERE transit), 0) AS transit_qty
        FROM parts GROUP BY 1, 2, 3
        HAVING coalesce(sum(qty) FILTER (WHERE NOT transit), 0) <> 0 OR coalesce(sum(qty) FILTER (WHERE transit), 0) <> 0
      ), page AS (
        SELECT s.*, count(*) OVER () AS total, sum(s.amount) OVER () AS total_amount
        FROM sums s JOIN products pr ON pr.id = s.product_id ${matching}
        ORDER BY pr.sku, s.warehouse_id, s.lot_id ${paged(query, all)}
      )
      SELECT b.warehouse, pr.sku, pr.name, pr.unit::text AS unit, pr.id AS "productId",
        CASE WHEN l.is_implicit THEN NULL ELSE l.number END AS "lotNumber",
        trim_scale(s.qty)::text AS qty, round(s.amount, 2)::text AS value, trim_scale(s.transit_qty)::text AS "inTransit",
        s.total::int AS total, round(s.total_amount, 2)::text AS "totalValue"
      FROM page s JOIN base b ON b.warehouse_id = s.warehouse_id JOIN products pr ON pr.id = s.product_id JOIN lots l ON l.id = s.lot_id
      ORDER BY pr.sku, s.warehouse_id, s.lot_id`;
    return {
      total: Number(rows[0]?.total ?? 0),
      totals: { value: String(rows[0]?.totalValue ?? '0.00') },
      rows: rows.map(({ total: _t, totalValue: _v, ...row }) => row as unknown as StockAtReport['rows'][number]),
    };
  }

  async turnover(query: ReportQuery, all = false): Promise<TurnoverReport> {
    const { from, to } = query;
    if (!from || !to || from > to) throw badRequest('INVALID_PERIOD', 'Choose a start date and an end date on or after it');
    const col = (name: string, category: string) => Prisma.raw(`coalesce(sum(qty) FILTER (WHERE category = '${category}'), 0) AS "${name}_qty", coalesce(sum(amount) FILTER (WHERE category = '${category}'), 0) AS "${name}_amount"`);
    const out = Prisma.raw(FIELDS.map((f) => `trim_scale("${f}_qty")::text AS "${f}_qty", round("${f}_amount", 2)::text AS "${f}_amount", round(sum("${f}_amount") OVER (), 2)::text AS "${f}_total"`).join(', '));
    const rows = await this.prisma.$queryRaw<Row[]>`
      WITH base AS (
        SELECT w.id AS warehouse_id, w.name AS warehouse, b.start_at, b.end_at, k.at AS since, f.lo, f.hi
        FROM warehouses w
        CROSS JOIN LATERAL (SELECT (${from}::date)::timestamp AT TIME ZONE w.time_zone AS start_at, (${to}::date + 1)::timestamp AT TIME ZONE w.time_zone AS end_at) b
        LEFT JOIN LATERAL (SELECT max(month_start) AS at FROM checkpoint_marks WHERE warehouse_id = w.id AND month_start <= b.start_at) k ON true
        LEFT JOIN LATERAL (
          SELECT min(month_start) AS lo, max(month_start) AS hi FROM checkpoint_marks
          WHERE warehouse_id = w.id AND month_start >= b.start_at AND month_start <= b.end_at
        ) f ON true
        WHERE true ${inWarehouse(Prisma.sql`w.id`, query.warehouseId)}
      ), parts AS (
        SELECT b.warehouse_id, p.product_id, 'OPENING' AS category, p.qty, p.amount
        FROM base b JOIN balance_checkpoints p ON p.warehouse_id = b.warehouse_id AND p.month_start = b.since AND NOT p.transit
        UNION ALL
        SELECT b.warehouse_id, m.product_id, 'OPENING', sum(m.qty), sum(m.amount)
        FROM base b JOIN stock_movements m ON m.warehouse_id = b.warehouse_id AND m.occurred_at >= coalesce(b.since, '-infinity') AND m.occurred_at < b.start_at
        JOIN cells c ON c.id = m.cell_id AND c.kind = 'STORAGE'
        GROUP BY 1, 2
        UNION ALL
        SELECT b.warehouse_id, t.product_id, t.category::text, t.qty, t.amount
        FROM base b JOIN turnover_monthly t ON t.warehouse_id = b.warehouse_id AND t.month_end > b.lo AND t.month_end <= b.hi
        UNION ALL
        SELECT b.warehouse_id, m.product_id, m.category::text, sum(m.qty), sum(m.amount)
        FROM base b JOIN stock_movements m ON m.warehouse_id = b.warehouse_id AND m.occurred_at >= b.start_at AND m.occurred_at < coalesce(b.lo, b.end_at)
        JOIN cells c ON c.id = m.cell_id AND c.kind = 'STORAGE'
        GROUP BY 1, 2, 3
        UNION ALL
        SELECT b.warehouse_id, m.product_id, m.category::text, sum(m.qty), sum(m.amount)
        FROM base b JOIN stock_movements m ON m.warehouse_id = b.warehouse_id AND m.occurred_at >= b.hi AND m.occurred_at < b.end_at
        JOIN cells c ON c.id = m.cell_id AND c.kind = 'STORAGE'
        GROUP BY 1, 2, 3
      ), sums AS (
        SELECT warehouse_id, product_id,
          ${col('opening', 'OPENING')}, ${col('receipts', CATEGORY.receipts)}, ${col('shipments', CATEGORY.shipments)}, ${col('writeOffs', CATEGORY.writeOffs)},
          ${col('transfersIn', CATEGORY.transfersIn)}, ${col('transfersOut', CATEGORY.transfersOut)}, ${col('adjustments', CATEGORY.adjustments)},
          coalesce(sum(qty), 0) AS "closing_qty", coalesce(sum(amount), 0) AS "closing_amount"
        FROM parts GROUP BY 1, 2
        HAVING bool_or(qty <> 0)
      ), whole AS (
        SELECT s.*, ${out}, count(*) OVER () AS total FROM sums s
      )
      SELECT s.*, b.warehouse, pr.sku, pr.name, pr.unit::text AS unit
      FROM whole s JOIN base b ON b.warehouse_id = s.warehouse_id JOIN products pr ON pr.id = s.product_id
      ORDER BY pr.sku, s.warehouse_id ${paged(query, all)}`;
    const text = (row: Row | undefined, key: string, fallback: string) => String(row?.[key] ?? fallback);
    return {
      total: Number(rows[0]?.total ?? 0),
      totals: Object.fromEntries(FIELDS.map((f) => [f, text(rows[0], `${f}_total`, '0.00')])) as unknown as TurnoverReport['totals'],
      rows: rows.map((row) => ({
        warehouse: String(row.warehouse), sku: String(row.sku), name: String(row.name), unit: row.unit as 'PCS' | 'KG',
        ...Object.fromEntries(FIELDS.map((f) => [f, { qty: text(row, `${f}_qty`, '0'), amount: text(row, `${f}_amount`, '0.00') }])),
      }) as unknown as TurnoverRow),
    };
  }

  async expiring(query: ReportQuery, all = false): Promise<ExpiringReport> {
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT w.name AS warehouse, pr.sku, pr.name, pr.unit::text AS unit, l.number AS "lotNumber", to_char(l.expires_on, 'YYYY-MM-DD') AS "expiresOn",
        trim_scale(sum(b.qty))::text AS qty, round(sum(b.qty) * l.unit_cost, 2)::text AS value,
        (count(*) OVER ())::int AS total, round(sum(sum(b.qty) * l.unit_cost) OVER (), 2)::text AS "totalValue"
      FROM stock_balances b
      JOIN cells c ON c.id = b.cell_id AND c.kind = 'STORAGE'
      JOIN warehouses w ON w.id = b.warehouse_id
      JOIN lots l ON l.id = b.lot_id
      JOIN products pr ON pr.id = b.product_id
      WHERE b.qty > 0 AND l.expires_on IS NOT NULL
        AND l.expires_on <= (now() AT TIME ZONE w.time_zone)::date + ${query.days ?? 30}::int
        ${inWarehouse(Prisma.sql`w.id`, query.warehouseId)}
      GROUP BY w.id, w.name, pr.id, l.id
      ORDER BY l.expires_on, pr.sku, l.id ${paged(query, all)}`;
    return {
      total: Number(rows[0]?.total ?? 0),
      totals: { value: String(rows[0]?.totalValue ?? '0.00') },
      rows: rows.map(({ total: _t, totalValue: _v, ...row }) => row as unknown as ExpiringReport['rows'][number]),
    };
  }

  async belowMin(query: ReportQuery, all = false): Promise<BelowMinReport> {
    const rows = await this.prisma.$queryRaw<Row[]>`
      WITH x AS (
        SELECT s.warehouse_id, s.product_id, s.min_qty,
          s.on_hand - coalesce((SELECT sum(b.reserved) FROM stock_balances b WHERE b.warehouse_id = s.warehouse_id AND b.product_id = s.product_id), 0) AS available
        FROM warehouse_product_stock s
        WHERE s.min_qty > 0 ${inWarehouse(Prisma.sql`s.warehouse_id`, query.warehouseId)}
      )
      SELECT w.name AS warehouse, pr.id AS "productId", pr.sku, pr.name, pr.unit::text AS unit,
        trim_scale(x.available)::text AS available, trim_scale(x.min_qty)::text AS "minQty", trim_scale(x.min_qty - x.available)::text AS missing,
        (count(*) OVER ())::int AS total
      FROM x JOIN warehouses w ON w.id = x.warehouse_id JOIN products pr ON pr.id = x.product_id
      WHERE x.available < x.min_qty
      ORDER BY pr.sku, w.id ${paged(query, all)}`;
    return {
      total: Number(rows[0]?.total ?? 0),
      rows: rows.map(({ total: _t, ...row }) => row as unknown as BelowMinReport['rows'][number]),
    };
  }
}
