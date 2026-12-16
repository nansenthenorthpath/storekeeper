import { Inject, Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import type { AccessScope } from '../../../common/access-scope';
import { AppError, conflict, notFound } from '../../../common/errors/app-error';
import { localDate, localYear } from '../../../common/time/local-date';
import { CLOCK, Clock } from '../../../infra/clock/clock';
import { PrismaService, Tx } from '../../../infra/database/prisma.service';
import { CatalogService } from '../../catalog';
import { LedgerService, LinePick, ReceivedLot } from '../../ledger';
import { canTransition, DocumentStatus } from '../domain/state-machine';
import { DocumentView, ReceivedLotInput, ReceiveTransferDto } from '../dto/document.dto';
import { lockDocument, nextNumber } from '../repositories/documents.repo';
import { DocumentsService } from './documents.service';

interface ShippedLot {
  productId: string;
  unit: 'PCS' | 'KG';
  qty: Decimal;
}

interface LineProblem {
  index: number;
  code: string;
  message: string;
}

const refused = (problems: LineProblem[]) => {
  const codes = new Set(problems.map((p) => p.code));
  return new AppError(409, codes.size === 1 ? problems[0]!.code : 'RECEIVE_FAILED', `${problems.length} line(s) cannot be received`, { lines: problems });
};

@Injectable()
export class TransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly ledger: LedgerService,
    private readonly documents: DocumentsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async ship(scope: AccessScope, id: string): Promise<DocumentView> {
    const doc = await this.documents.header(scope, id, 'source');
    await this.prisma.transaction(async (tx) => {
      const status = await this.lockStatus(tx, id);
      if (doc.type !== 'TRANSFER' || !canTransition(doc.type, status, 'IN_TRANSIT')) throw this.invalid(status, 'shipped');
      const lines = await tx.documentLine.findMany({ where: { documentId: id }, orderBy: { position: 'asc' } });
      if (!lines.length) throw conflict('EMPTY_DOCUMENT', 'Add at least one line before shipping');
      const picks = await this.ledger.ship(tx, {
        documentId: id,
        sourceWarehouseId: doc.warehouseId,
        targetWarehouseId: doc.targetWarehouseId!,
        lines: lines.map((line) => ({ ref: line.id, productId: line.productId, unit: line.unit, qty: new Decimal(line.qty.toString()), cellId: line.cellId, lotId: line.lotId })),
      });
      await this.writeAllocations(tx, picks);
      await tx.document.update({ where: { id }, data: { status: 'IN_TRANSIT', shippedAt: this.clock.now(), shippedBy: scope.userId, version: { increment: 1 } } });
    });
    return this.documents.get(scope, id);
  }

  async receive(scope: AccessScope, id: string, dto: ReceiveTransferDto): Promise<DocumentView> {
    const doc = await this.documents.header(scope, id, 'target');
    const warehouseId = doc.targetWarehouseId;
    if (doc.type !== 'TRANSFER' || !warehouseId) throw this.invalid(doc.status, 'received');
    const warehouse = await this.catalog.getWarehouse(warehouseId);
    await this.prisma.transaction(async (tx) => {
      const status = await this.lockStatus(tx, id);
      if (!canTransition(doc.type, status, 'POSTED') || status !== 'IN_TRANSIT') throw this.invalid(status, 'received');
      const shipped = await this.shippedLots(tx, id);
      const entries = await this.validate(warehouseId, shipped, dto.lines);
      const { blocked } = await this.ledger.receive(tx, {
        documentId: id,
        warehouseId,
        productIds: [...shipped.values()].map((lot) => lot.productId),
        entries,
      });
      if (blocked.length) throw refused(blocked.map((index) => ({ index, code: 'CELL_BLOCKED', message: 'The cell is blocked' })));

      const short = [...shipped.entries()]
        .map(([lotId, lot]) => ({ lotId, productId: lot.productId, unit: lot.unit, qty: entries.filter((e) => e.lotId === lotId).reduce((left, e) => left.minus(e.qty), lot.qty) }))
        .filter((item) => item.qty.gt(0));
      const now = this.clock.now();
      if (short.length) {
        const year = localYear(now, warehouse.timeZone);
        const act = await tx.document.create({
          data: {
            type: 'DISCREPANCY',
            warehouseId,
            parentId: id,
            year,
            number: await nextNumber(tx, 'DISCREPANCY', warehouseId, year),
            date: new Date(`${localDate(now, warehouse.timeZone)}T00:00:00Z`),
            authorId: scope.userId,
          },
        });
        await tx.documentLine.createMany({
          data: short.map((item, position) => ({ documentId: act.id, position, productId: item.productId, unit: item.unit, lotId: item.lotId, qty: item.qty.toFixed(), price: '0' })),
        });
        const transitCellId = await this.ledger.writeOffTransit(tx, { documentId: act.id, warehouseId, items: short });
        const actLines = await tx.documentLine.findMany({ where: { documentId: act.id } });
        await tx.lineAllocation.createMany({
          data: actLines.map((line) => ({ lineId: line.id, cellId: transitCellId, lotId: line.lotId!, qty: line.qty, auto: true })),
        });
        await tx.document.update({ where: { id: act.id }, data: { status: 'POSTED', postedAt: now } });
      }
      await tx.document.update({ where: { id }, data: { status: 'POSTED', postedAt: now, receivedBy: scope.userId, version: { increment: 1 } } });
    });
    return this.documents.get(scope, id);
  }

  private async shippedLots(tx: Tx, id: string): Promise<Map<string, ShippedLot>> {
    const lines = await tx.documentLine.findMany({ where: { documentId: id }, include: { allocations: true } });
    const shipped = new Map<string, ShippedLot>();
    for (const line of lines) {
      for (const allocation of line.allocations) {
        const lot = shipped.get(allocation.lotId) ?? { productId: line.productId, unit: line.unit, qty: new Decimal(0) };
        lot.qty = lot.qty.plus(allocation.qty.toString());
        shipped.set(allocation.lotId, lot);
      }
    }
    return shipped;
  }

  private async validate(warehouseId: string, shipped: Map<string, ShippedLot>, lines: ReceivedLotInput[]): Promise<ReceivedLot[]> {
    const cells = new Map((await this.catalog.cellsByIds([...new Set(lines.map((l) => l.cellId).filter(Boolean) as string[])])).map((c) => [c.id, c]));
    const problems: LineProblem[] = [];
    const entries: ReceivedLot[] = [];
    const total = new Map<string, Decimal>();
    lines.forEach((line, index) => {
      const problem = (code: string, message: string) => problems.push({ index, code, message });
      const lot = shipped.get(line.lotId);
      if (!lot) return void problem('LOT_NOT_IN_TRANSFER', 'This lot was not shipped with the transfer');
      const qty = new Decimal(line.qty);
      if (lot.unit === 'PCS' && !qty.isInteger()) return void problem('FRACTIONAL_PIECES', 'Pieces must be whole numbers');
      const sum = (total.get(line.lotId) ?? new Decimal(0)).plus(qty);
      total.set(line.lotId, sum);
      if (sum.gt(lot.qty)) return void problem('OVER_RECEIVED', 'More than was shipped');
      if (qty.isZero()) return;
      if (!line.cellId) return void problem('CELL_REQUIRED', 'Choose the cell the goods go into');
      const cell = cells.get(line.cellId);
      if (!cell || cell.warehouseId !== warehouseId || cell.kind !== 'STORAGE') return void problem('CELL_NOT_IN_WAREHOUSE', 'Cell is not a storage cell of this warehouse');
      entries.push({ index, productId: lot.productId, unit: lot.unit, lotId: line.lotId, cellId: line.cellId, qty });
    });
    if (problems.length) throw refused(problems);
    const counted = new Set(lines.map((line) => line.lotId));
    if ([...shipped.keys()].some((lotId) => !counted.has(lotId))) throw conflict('LOTS_NOT_COUNTED', 'Enter the received quantity for every shipped lot, zero if none arrived');
    return entries;
  }

  private async writeAllocations(tx: Tx, picks: Map<string, LinePick[]>): Promise<void> {
    await tx.lineAllocation.createMany({
      data: [...picks.entries()].flatMap(([lineId, list]) => list.map((p) => ({ lineId, cellId: p.cellId, lotId: p.lotId, qty: p.qty.toFixed(), auto: p.auto }))),
    });
  }

  private async lockStatus(tx: Tx, id: string): Promise<DocumentStatus> {
    const locked = await lockDocument(tx, id);
    if (!locked) throw notFound('Document');
    return locked.status as DocumentStatus;
  }

  private invalid(status: string, verb: string): AppError {
    return conflict('INVALID_TRANSITION', `A ${status.toLowerCase()} document cannot be ${verb}`);
  }
}
