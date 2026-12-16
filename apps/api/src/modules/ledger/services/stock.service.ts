import { Inject, Injectable, Optional } from '@nestjs/common';
import { CountingCells } from '../../../common/contracts/counting-cells';
import { Prisma } from '@prisma/client';
import { Decimal } from 'decimal.js';
import { AccessScope, assertWarehouse, warehouseFilter } from '../../../common/access-scope';
import { dec, fmt } from '../../../common/decimal';
import { CLOCK, Clock } from '../../../infra/clock/clock';
import { PrismaService } from '../../../infra/database/prisma.service';
import { isExpired } from '../domain/expiry';
import { StockItemView, StockPage, StockQuery } from '../dto/stock.dto';

@Injectable()
export class StockService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Optional() private readonly countingCells?: CountingCells,
  ) {}

  async list(scope: AccessScope, query: StockQuery): Promise<StockPage> {
    if (query.warehouseId) assertWarehouse(scope, query.warehouseId);
    const allowed = warehouseFilter(scope);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 50;
    const term = query.q?.trim();
    const where: Prisma.WarehouseProductStockWhereInput = {
      warehouseId: query.warehouseId ?? (allowed ? { in: allowed } : undefined),
      productId: query.productId,
      ...(query.status === 'low' ? { belowMin: true, onHand: { gt: 0 } } : {}),
      ...(query.status === 'out' ? { onHand: { lte: 0 } } : {}),
      product: term
        ? {
            OR: [
              { name: { contains: term, mode: 'insensitive' } },
              { sku: { startsWith: term, mode: 'insensitive' } },
              { barcodes: { some: { code: term } } },
            ],
          }
        : undefined,
    };
    const [total, rows] = await Promise.all([
      this.prisma.warehouseProductStock.count({ where }),
      this.prisma.warehouseProductStock.findMany({
        where,
        include: { product: true, warehouse: { select: { name: true, timeZone: true } } },
        orderBy: [{ product: { sku: 'asc' } }, { warehouseId: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    const balances = rows.length
      ? await this.prisma.stockBalance.findMany({
          where: {
            OR: rows.map((r) => ({ warehouseId: r.warehouseId, productId: r.productId })),
            qty: { gt: 0 },
          },
          include: { cell: { select: { code: true, kind: true, isBlocked: true } }, lot: true },
        })
      : [];
    const masked = scope.role === 'STOREKEEPER' && this.countingCells ? await this.countingCells.maskedCellIds() : new Set<string>();
    const now = this.clock.now();
    const items: StockItemView[] = rows.map((row) => {
      const mine = balances.filter((b) => b.warehouseId === row.warehouseId && b.productId === row.productId);
      const storage = mine.filter((b) => b.cell.kind === 'STORAGE');
      const reserved = storage.reduce((sum, b) => sum.plus(dec(b.reserved)), new Decimal(0));
      const lotExpired = (b: (typeof storage)[number]) =>
        isExpired(b.lot.expiresOn ? b.lot.expiresOn.toISOString().slice(0, 10) : null, now, row.warehouse.timeZone);
      let usable = new Decimal(0);
      let blocked = new Decimal(0);
      let expired = new Decimal(0);
      for (const b of storage) {
        const free = dec(b.qty).minus(dec(b.reserved));
        if (b.cell.isBlocked) blocked = blocked.plus(free);
        else if (lotExpired(b)) expired = expired.plus(free);
        else usable = usable.plus(free);
      }
      const inTransit = mine.filter((b) => b.cell.kind === 'TRANSIT').reduce((sum, b) => sum.plus(dec(b.qty)), new Decimal(0));
      return {
        warehouseId: row.warehouseId,
        warehouseName: row.warehouse.name,
        productId: row.productId,
        sku: row.product.sku,
        name: row.product.name,
        unit: row.product.unit,
        isBatch: row.product.isBatch,
        onHand: fmt(row.onHand),
        reserved: reserved.toFixed(),
        available: dec(row.onHand).minus(reserved).toFixed(),
        usable: usable.toFixed(),
        blocked: blocked.toFixed(),
        expired: expired.toFixed(),
        inTransit: inTransit.toFixed(),
        minQty: fmt(row.minQty),
        belowMin: row.belowMin,
        timeZone: row.warehouse.timeZone,
        lots: storage
          .filter((b) => !masked.has(b.cellId))
          .sort((a, b) => a.cell.code.localeCompare(b.cell.code) || a.lot.createdAt.getTime() - b.lot.createdAt.getTime())
          .map((b) => ({
            cellId: b.cellId,
            cellCode: b.cell.code,
            lotId: b.lotId,
            number: b.lot.number,
            expiresOn: b.lot.expiresOn ? b.lot.expiresOn.toISOString().slice(0, 10) : null,
            unitCost: fmt(b.lot.unitCost),
            implicit: b.lot.isImplicit,
            qty: fmt(b.qty),
            reserved: fmt(b.reserved),
            available: dec(b.qty).minus(dec(b.reserved)).toFixed(),
            cellBlocked: b.cell.isBlocked,
            expired: lotExpired(b),
          })),
      };
    });
    return { items, total, page, pageSize };
  }
}
