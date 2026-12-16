import { Injectable, OnModuleInit } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { AccessScope, assertWarehouse, warehouseFilter } from '../../../common/access-scope';
import { badRequest, conflict, notFound } from '../../../common/errors/app-error';
import { Realtime } from '../../../common/contracts/realtime';
import { PrismaService, Tx } from '../../../infra/database/prisma.service';
import { CatalogService } from '../../catalog';
import { AdjustmentsService } from '../../documents';
import { CountDifference, CountingService } from '../../ledger';
import { CompleteInventoryDto, DifferenceRow, DifferencesView, InventorySummary, InventoryView, StartInventoryDto, SubmitCountDto } from '../dto/inventory.dto';

const LEASE = "interval '30 minutes'";

@Injectable()
export class InventoryService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly counting: CountingService,
    private readonly adjustments: AdjustmentsService,
    private readonly realtime: Realtime,
  ) {}

  onModuleInit(): void {
    this.realtime.registerRoom('inventory', async (scope, id) => {
      if (scope.role === 'ADMIN') return false;
      await this.header(scope, id);
      return true;
    });
  }

  private async write<T>(id: string, work: (tx: Tx) => Promise<T>): Promise<T> {
    const result = await this.prisma.transaction(work);
    this.realtime.changed(`inventory:${id}`);
    return result;
  }

  async start(scope: AccessScope, dto: StartInventoryDto): Promise<InventoryView> {
    await this.catalog.getWarehouse(dto.warehouseId);
    const cells = await this.prisma.cell.findMany({
      where: { warehouseId: dto.warehouseId, kind: 'STORAGE', ...(dto.zones?.length ? { zone: { in: dto.zones } } : {}), ...(dto.cellIds?.length ? { id: { in: dto.cellIds } } : {}) },
      select: { id: true },
    });
    if (!cells.length) throw badRequest('NO_CELLS', 'There are no storage cells in this selection');
    try {
      const created = await this.prisma.inventory.create({
        data: { warehouseId: dto.warehouseId, createdBy: scope.userId },
      }).then(async (inventory) => {
        await this.prisma.inventoryCell
          .createMany({ data: cells.map((c) => ({ inventoryId: inventory.id, cellId: c.id, warehouseId: dto.warehouseId })) })
          .catch(async (error: unknown) => {
            await this.prisma.inventory.delete({ where: { id: inventory.id } });
            throw error;
          });
        return inventory;
      });
      return this.get(scope, created.id);
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw conflict('CELL_IN_INVENTORY', 'Some of these cells are already in an active inventory');
      throw error;
    }
  }

  async list(scope: AccessScope): Promise<InventorySummary[]> {
    const allowed = warehouseFilter(scope);
    const rows = await this.prisma.inventory.findMany({
      where: { ...(allowed ? { warehouseId: { in: allowed } } : {}), ...(scope.role === 'STOREKEEPER' ? { status: 'ACTIVE' as const } : {}) },
      include: { warehouse: true, creator: true, cells: { select: { status: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((row) => this.summary(row));
  }

  async get(scope: AccessScope, id: string): Promise<InventoryView> {
    const row = await this.prisma.inventory.findUnique({
      where: { id },
      include: { warehouse: true, creator: true, cells: { include: { cell: { include: { countHold: true } }, counter: true, attempts: { select: { counterId: true } } }, orderBy: { cell: { code: 'asc' } } } },
    });
    if (!row) throw notFound('Inventory');
    assertWarehouse(scope, row.warehouseId);
    const now = new Date();
    return {
      ...this.summary(row),
      cells: row.cells.map((c) => {
        const live = c.leaseExpiresAt !== null && c.leaseExpiresAt > now;
        return {
          cellId: c.cellId, code: c.cell.code, zone: c.cell.zone, status: c.status,
          counterName: live ? (c.counter?.name ?? null) : null,
          mine: live && c.counterId === scope.userId,
          countedByMe: c.attempts.some((a) => a.counterId === scope.userId),
          held: Boolean(c.cell.countHold && c.cell.countHold.expiresAt > now),
        };
      }),
    };
  }

  async claim(scope: AccessScope, id: string, cellId: string) {
    await this.header(scope, id);
    return this.write(id, async (tx) => {
      await this.counting.lockCellForCount(tx, cellId);
      await this.assertActive(tx, id);
      if (await tx.countAttempt.findFirst({ where: { inventoryId: id, cellId, counterId: scope.userId } })) {
        throw conflict('ALREADY_COUNTED_BY_YOU', 'You already counted this cell; a recount goes to someone else');
      }
      const claimed = await tx.$executeRawUnsafe(
        `UPDATE inventory_cells SET counter_id = $3::uuid, claimed_at = clock_timestamp(), lease_expires_at = clock_timestamp() + ${LEASE}
         WHERE inventory_id = $1::uuid AND cell_id = $2::uuid AND status = 'PENDING'
           AND (counter_id IS NULL OR lease_expires_at <= clock_timestamp())`,
        id, cellId, scope.userId,
      );
      const row = await tx.inventoryCell.findUnique({ where: { inventoryId_cellId: { inventoryId: id, cellId } }, include: { cell: true } });
      if (!row) throw notFound('Cell');
      if (row.status !== 'PENDING') throw conflict('CELL_NOT_PENDING', 'This cell is not waiting for a count');
      if (!claimed && row.counterId !== scope.userId) throw conflict('CELL_CLAIMED', 'Someone else is counting this cell');
      return { cellId, code: row.cell.code };
    });
  }

  async submit(scope: AccessScope, id: string, cellId: string, dto: SubmitCountDto) {
    await this.header(scope, id);
    const accepted = await this.write(id, async (tx) => {
      await this.counting.lockCellForCount(tx, cellId);
      await this.assertActive(tx, id);
      const row = await tx.inventoryCell.findUnique({ where: { inventoryId_cellId: { inventoryId: id, cellId } } });
      if (!row || row.status !== 'PENDING' || row.counterId !== scope.userId) throw conflict('NOT_CLAIMED', 'Start counting this cell first');
      const book = await this.counting.bookQuantities(tx, cellId);
      const products = [...new Set([...book.map((b) => b.productId), ...dto.lines.map((l) => l.productId)])];
      if (await this.counting.hasMovementsSince(tx, cellId, id, products)) {
        await tx.$executeRawUnsafe(
          `UPDATE inventory_cells SET claimed_at = clock_timestamp(), lease_expires_at = clock_timestamp() + ${LEASE} WHERE inventory_id = $1::uuid AND cell_id = $2::uuid`,
          id, cellId,
        );
        return false;
      }
      const lines = await this.countLines(tx, book, dto);
      const attempt = await tx.countAttempt.create({ data: { inventoryId: id, cellId, counterId: scope.userId, lines: { create: lines } } });
      await tx.inventoryCell.update({
        where: { inventoryId_cellId: { inventoryId: id, cellId } },
        data: { status: 'COUNTED', chosenAttemptId: attempt.id, counterId: null, claimedAt: null, leaseExpiresAt: null },
      });
      await this.counting.releaseHolds(tx, id, cellId);
      return true;
    });
    if (!accepted) throw conflict('RECOUNT_REQUIRED', 'Goods moved in this cell while you were counting. Please count it again');
    return { accepted: true };
  }

  async release(scope: AccessScope, id: string, cellId: string): Promise<InventoryView> {
    await this.header(scope, id);
    await this.prisma.inventoryCell.updateMany({
      where: { inventoryId: id, cellId, ...(scope.role === 'MANAGER' ? {} : { counterId: scope.userId }) },
      data: { counterId: null, claimedAt: null, leaseExpiresAt: null },
    });
    this.realtime.changed(`inventory:${id}`);
    return this.get(scope, id);
  }

  async setStatus(scope: AccessScope, id: string, cellId: string, status: 'PENDING' | 'EXCLUDED'): Promise<InventoryView> {
    await this.header(scope, id);
    await this.write(id, async (tx) => {
      await this.counting.lockCellForCount(tx, cellId);
      await this.assertActive(tx, id);
      await tx.inventoryCell.update({ where: { inventoryId_cellId: { inventoryId: id, cellId } }, data: { status, counterId: null, claimedAt: null, leaseExpiresAt: null } });
    });
    return this.get(scope, id);
  }

  async choose(scope: AccessScope, id: string, cellId: string, attemptId: string): Promise<InventoryView> {
    await this.header(scope, id);
    await this.write(id, async (tx) => {
      await this.assertActive(tx, id);
      if (!(await tx.countAttempt.findFirst({ where: { id: attemptId, inventoryId: id, cellId } }))) throw notFound('Count');
      await tx.inventoryCell.update({ where: { inventoryId_cellId: { inventoryId: id, cellId } }, data: { chosenAttemptId: attemptId, status: 'COUNTED', counterId: null, claimedAt: null, leaseExpiresAt: null } });
    });
    return this.get(scope, id);
  }

  async hold(scope: AccessScope, id: string, cellId: string, on: boolean): Promise<InventoryView> {
    await this.header(scope, id);
    await this.write(id, async (tx) => {
      if (on) {
        await this.counting.holdCell(tx, cellId, id, scope.userId);
        await this.assertActive(tx, id);
        const { count } = await tx.inventoryCell.updateMany({ where: { inventoryId: id, cellId, active: true }, data: { counterId: null, claimedAt: null, leaseExpiresAt: null } });
        if (!count) throw notFound('Cell');
      } else {
        await this.counting.releaseHolds(tx, id, cellId);
      }
    });
    return this.get(scope, id);
  }

  async differences(scope: AccessScope, id: string): Promise<DifferencesView> {
    await this.header(scope, id);
    return this.prisma.transaction(async (tx) => {
      const rows: DifferenceRow[] = [];
      let shortage = new Decimal(0);
      let surplus = new Decimal(0);
      for (const { line, cell, difference } of await this.chosenDifferences(tx, id)) {
        const plan = await this.counting.plan(tx, difference);
        const amount = plan.kind === 'ok' ? plan.picks.reduce((sum, p) => sum.plus(p.qty.times(p.unitCost)), new Decimal(0)) : null;
        if (amount?.lt(0)) shortage = shortage.plus(amount.abs());
        if (amount?.gt(0)) surplus = surplus.plus(amount);
        rows.push({
          lineId: line.id, cellId: cell.id, cellCode: cell.code, productId: line.productId, sku: line.product.sku, productName: line.product.name, unit: line.unit, isBatch: line.product.isBatch,
          lotNumber: line.lot && !line.lot.isImplicit ? line.lot.number : line.lotNumber,
          book: new Decimal(line.bookAtSubmit.toString()).toFixed(), counted: new Decimal(line.counted.toString()).toFixed(), diff: difference.diff.toFixed(),
          amount: amount?.toFixed(2) ?? null, needsCost: plan.kind === 'needs-cost', short: plan.kind === 'short',
        });
      }
      const cells = await tx.inventoryCell.findMany({
        where: { inventoryId: id, attempts: { some: {} } },
        include: { cell: true, attempts: { include: { counter: true }, orderBy: { submittedAt: 'asc' } } },
        orderBy: { cell: { code: 'asc' } },
      });
      return {
        rows, shortage: shortage.toFixed(2), surplus: surplus.toFixed(2),
        cells: cells.map((c) => ({ cellId: c.cellId, code: c.cell.code, attempts: c.attempts.map((a) => ({ id: a.id, counterName: a.counter.name, submittedAt: a.submittedAt.toISOString(), chosen: a.id === c.chosenAttemptId })) })),
      };
    });
  }

  async complete(scope: AccessScope, id: string, dto: CompleteInventoryDto): Promise<InventoryView> {
    const header = await this.header(scope, id);
    await this.write(id, async (tx) => {
      await this.lockActive(tx, id);
      const waiting = await tx.inventoryCell.count({ where: { inventoryId: id, status: 'PENDING' } });
      if (waiting) throw conflict('CELLS_NOT_COUNTED', `${waiting} cell(s) are not counted yet; count or exclude them first`);
      await this.counting.releaseHolds(tx, id);
      const differences = (await this.chosenDifferences(tx, id)).map((d) => d.difference).filter((d) => !d.diff.isZero());
      const resolutions = new Map(dto.resolutions.map((r) => [r.lineId, { unitCost: new Decimal(r.unitCost), expiresOn: r.expiresOn ?? null }]));
      const documentId = differences.length ? await this.adjustments.createAndPost(tx, { warehouseId: header.warehouseId, authorId: scope.userId, differences, resolutions }) : null;
      await tx.inventoryCell.updateMany({ where: { inventoryId: id }, data: { active: false } });
      await tx.inventory.update({ where: { id }, data: { status: 'COMPLETED', closedAt: new Date(), closedBy: scope.userId, adjustmentDocumentId: documentId } });
    });
    return this.get(scope, id);
  }

  async cancel(scope: AccessScope, id: string): Promise<InventoryView> {
    await this.header(scope, id);
    await this.write(id, async (tx) => {
      await this.lockActive(tx, id);
      await this.counting.releaseHolds(tx, id);
      await tx.inventoryCell.updateMany({ where: { inventoryId: id }, data: { active: false } });
      await tx.inventory.update({ where: { id }, data: { status: 'CANCELLED', closedAt: new Date(), closedBy: scope.userId } });
    });
    return this.get(scope, id);
  }

  private async countLines(tx: Tx, book: Awaited<ReturnType<CountingService['bookQuantities']>>, dto: SubmitCountDto) {
    const products = new Map((await tx.product.findMany({ where: { id: { in: [...new Set(dto.lines.map((l) => l.productId))] } } })).map((p) => [p.id, p]));
    const lines = new Map<string, { productId: string; unit: 'PCS' | 'KG'; lotId: string | null; lotNumber: string | null; counted: Decimal; bookAtSubmit: Decimal }>();
    for (const b of book) {
      const key = b.isBatch ? `${b.productId}|${b.lotId}` : b.productId;
      const line = lines.get(key) ?? { productId: b.productId, unit: b.unit, lotId: b.isBatch ? b.lotId : null, lotNumber: b.isBatch ? b.lotNumber : null, counted: new Decimal(0), bookAtSubmit: new Decimal(0) };
      line.bookAtSubmit = line.bookAtSubmit.plus(b.qty);
      lines.set(key, line);
    }
    for (const input of dto.lines) {
      const product = products.get(input.productId);
      if (!product) throw badRequest('UNKNOWN_PRODUCT', 'Product does not exist');
      const counted = new Decimal(input.counted);
      if (product.unit === 'PCS' && !counted.isInteger()) throw badRequest('FRACTIONAL_PIECES', 'Pieces must be whole numbers');
      let lotId: string | null = null;
      let lotNumber: string | null = null;
      let key = product.id;
      if (product.isBatch) {
        lotNumber = input.lotNumber?.trim() || null;
        if (!lotNumber) throw badRequest('LOT_REQUIRED', 'Enter the lot number for this product');
        lotId = book.find((b) => b.productId === product.id && b.lotNumber === lotNumber)?.lotId ?? (await tx.lot.findFirst({ where: { productId: product.id, number: lotNumber }, orderBy: { createdAt: 'desc' } }))?.id ?? null;
        key = `${product.id}|${lotId ?? `new:${lotNumber}`}`;
      }
      const line = lines.get(key) ?? { productId: product.id, unit: product.unit, lotId, lotNumber, counted: new Decimal(0), bookAtSubmit: new Decimal(0) };
      line.counted = line.counted.plus(counted);
      lines.set(key, line);
    }
    return [...lines.values()].map((l) => ({ ...l, counted: l.counted.toFixed(), bookAtSubmit: l.bookAtSubmit.toFixed() }));
  }

  private async chosenDifferences(tx: Tx, id: string) {
    const cells = await tx.inventoryCell.findMany({
      where: { inventoryId: id, status: 'COUNTED' },
      include: { cell: true, chosenAttempt: { include: { lines: { include: { product: true, lot: true }, orderBy: { product: { sku: 'asc' } } } } } },
      orderBy: { cell: { code: 'asc' } },
    });
    return cells.flatMap((c) =>
      (c.chosenAttempt?.lines ?? []).map((line) => {
        const difference: CountDifference = {
          ref: line.id, cellId: c.cellId, productId: line.productId, unit: line.unit, isBatch: line.product.isBatch, lotId: line.lotId, lotNumber: line.lotNumber,
          diff: new Decimal(line.counted.toString()).minus(line.bookAtSubmit.toString()),
        };
        return { line, cell: c.cell, difference };
      }),
    );
  }

  private async header(scope: AccessScope, id: string) {
    const row = await this.prisma.inventory.findUnique({ where: { id }, select: { warehouseId: true } });
    if (!row) throw notFound('Inventory');
    assertWarehouse(scope, row.warehouseId);
    return row;
  }

  private async assertActive(tx: Tx, id: string): Promise<void> {
    const rows = await tx.$queryRaw<Array<{ status: string }>>`SELECT status::text AS status FROM inventories WHERE id = ${id}::uuid FOR SHARE`;
    if (rows[0]?.status !== 'ACTIVE') throw conflict('INVENTORY_CLOSED', 'This inventory is already closed');
  }

  private async lockActive(tx: Tx, id: string): Promise<void> {
    const rows = await tx.$queryRaw<Array<{ status: string }>>`SELECT status::text AS status FROM inventories WHERE id = ${id}::uuid FOR UPDATE`;
    if (rows[0]?.status !== 'ACTIVE') throw conflict('INVENTORY_CLOSED', 'This inventory is already closed');
  }

  private summary(row: { id: string; warehouseId: string; status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED'; createdAt: Date; adjustmentDocumentId: string | null; warehouse: { name: string }; creator: { name: string }; cells: Array<{ status: string }> }): InventorySummary {
    return {
      id: row.id, warehouseId: row.warehouseId, warehouseName: row.warehouse.name, status: row.status, createdAt: row.createdAt.toISOString(), createdByName: row.creator.name,
      totalCells: row.cells.filter((c) => c.status !== 'EXCLUDED').length, countedCells: row.cells.filter((c) => c.status === 'COUNTED').length, adjustmentDocumentId: row.adjustmentDocumentId,
    };
  }
}
