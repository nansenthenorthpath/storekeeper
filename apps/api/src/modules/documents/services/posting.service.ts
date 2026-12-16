import { Inject, Injectable } from '@nestjs/common';
import type { Document } from '@prisma/client';
import { Decimal } from 'decimal.js';
import type { AccessScope } from '../../../common/access-scope';
import { AppError, conflict, notFound } from '../../../common/errors/app-error';
import { CLOCK, Clock } from '../../../infra/clock/clock';
import { PrismaService, Tx } from '../../../infra/database/prisma.service';
import { CatalogService } from '../../catalog';
import { ApplyRequest, InboundLine, LedgerService, LineIssue, LinePick, MoveLine, OutboundLine, PostingError } from '../../ledger';
import { WRITE_OFF_APPROVAL_LIMIT } from '../domain/approval';
import { canTransition, displayNumber, DocumentStatus, DocumentType } from '../domain/state-machine';
import { DocumentView } from '../dto/document.dto';
import { lockDocument } from '../repositories/documents.repo';
import { DocumentsService } from './documents.service';

const isoDate = (value: Date) => value.toISOString().slice(0, 10);

const MOVEMENT: Partial<Record<DocumentType, Pick<ApplyRequest, 'kind' | 'category'>>> = {
  RECEIPT: { kind: 'RECEIPT', category: 'RECEIPT' },
  SHIPMENT: { kind: 'SHIPMENT', category: 'SHIPMENT' },
  CELL_MOVE: { kind: 'CELL_MOVE', category: 'INTERNAL' },
  WRITE_OFF: { kind: 'WRITE_OFF', category: 'WRITE_OFF' },
};

const RESERVATION_TTL_MS = 24 * 3_600_000;

const invalid = (status: string, type: DocumentType, verb: string): AppError =>
  conflict('INVALID_TRANSITION', `A ${status.toLowerCase()} ${type.toLowerCase()} cannot be ${verb}`);

@Injectable()
export class PostingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly ledger: LedgerService,
    private readonly documents: DocumentsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async post(scope: AccessScope, id: string): Promise<DocumentView> {
    const doc = await this.documents.header(scope, id);
    await this.prisma.transaction(async (tx) => {
      const status = await this.lockStatus(tx, id);
      if (doc.type === 'TRANSFER') throw invalid(status, doc.type, 'posted directly; ship and receive it');
      if (status === 'PENDING_APPROVAL' || !canTransition(doc.type, status, 'POSTED')) throw invalid(status, doc.type, 'posted');
      if (status === 'RESERVED') await this.consumeReservation(tx, doc);
      else await this.applyLines(tx, doc);
      if (doc.type === 'WRITE_OFF') {
        const amount = await this.ledger.documentCost(tx, id);
        if (amount.gt(WRITE_OFF_APPROVAL_LIMIT)) throw this.approvalRequired(amount);
      }
      await tx.document.update({ where: { id }, data: { status: 'POSTED', postedAt: this.clock.now(), version: { increment: 1 } } });
    });
    return this.documents.get(scope, id);
  }

  async reserve(scope: AccessScope, id: string): Promise<DocumentView> {
    const doc = await this.documents.header(scope, id);
    await this.prisma.transaction(async (tx) => {
      const status = await this.lockStatus(tx, id);
      if (!canTransition(doc.type, status, 'RESERVED')) throw invalid(status, doc.type, 'reserved');
      const lines = await tx.documentLine.findMany({ where: { documentId: id }, orderBy: { position: 'asc' } });
      if (!lines.length) throw conflict('EMPTY_DOCUMENT', 'Add at least one line before reserving');
      const picks = await this.ledger.reserve(tx, {
        documentId: id,
        warehouseId: doc.warehouseId,
        expiresAt: new Date(this.clock.now().getTime() + RESERVATION_TTL_MS),
        lines: lines.map((line) => ({ ref: line.id, productId: line.productId, unit: line.unit, qty: new Decimal(line.qty.toString()), cellId: line.cellId, lotId: line.lotId })),
      });
      await this.writeAllocations(tx, id, picks);
      await tx.document.update({ where: { id }, data: { status: 'RESERVED', version: { increment: 1 } } });
    });
    return this.documents.get(scope, id);
  }

  async release(scope: AccessScope, id: string): Promise<DocumentView> {
    const doc = await this.documents.header(scope, id);
    await this.prisma.transaction(async (tx) => {
      const status = await this.lockStatus(tx, id);
      if (status !== 'RESERVED') throw invalid(status, doc.type, 'released');
      await this.releaseLocked(tx, id, doc.warehouseId);
    });
    return this.documents.get(scope, id);
  }

  async releaseLocked(tx: Tx, id: string, warehouseId: string): Promise<void> {
    await this.ledger.release(tx, id, warehouseId);
    await tx.lineAllocation.deleteMany({ where: { line: { documentId: id } } });
    await tx.document.update({ where: { id }, data: { status: 'DRAFT', version: { increment: 1 } } });
  }

  private async consumeReservation(tx: Tx, doc: Document): Promise<void> {
    const lines = await tx.documentLine.findMany({ where: { documentId: doc.id }, orderBy: { position: 'asc' }, include: { allocations: true } });
    await this.ledger.consume(tx, {
      documentId: doc.id,
      warehouseId: doc.warehouseId,
      ...MOVEMENT.SHIPMENT!,
      now: this.clock.now(),
      lines: lines.map((line) => ({ ref: line.id, allocations: line.allocations.map((a) => ({ cellId: a.cellId, lotId: a.lotId })) })),
    });
  }

  private async writeAllocations(tx: Tx, documentId: string, picks: Map<string, LinePick[]>): Promise<void> {
    await tx.lineAllocation.deleteMany({ where: { line: { documentId } } });
    await tx.lineAllocation.createMany({
      data: [...picks.entries()].flatMap(([lineId, list]) =>
        list.map((p) => ({ lineId, cellId: p.cellId, lotId: p.lotId, qty: p.qty.toFixed(), auto: p.auto })),
      ),
    });
  }

  async submit(scope: AccessScope, id: string): Promise<DocumentView> {
    const doc = await this.documents.header(scope, id);
    await this.prisma.transaction(async (tx) => {
      const status = await this.lockStatus(tx, id);
      if (!canTransition(doc.type, status, 'PENDING_APPROVAL')) throw invalid(status, doc.type, 'sent for approval');
      await tx.$executeRaw`SAVEPOINT cost_preview`;
      await this.applyLines(tx, doc);
      const amount = await this.ledger.documentCost(tx, id);
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT cost_preview`;
      if (amount.lte(WRITE_OFF_APPROVAL_LIMIT)) throw conflict('APPROVAL_NOT_REQUIRED', 'This write-off is under the limit and can be posted directly');
      await tx.document.update({ where: { id }, data: { status: 'PENDING_APPROVAL', reviewNote: null, version: { increment: 1 } } });
    });
    return this.documents.get(scope, id);
  }

  async approve(scope: AccessScope, id: string): Promise<DocumentView> {
    const doc = await this.documents.header(scope, id);
    await this.prisma.transaction(async (tx) => {
      const status = await this.lockStatus(tx, id);
      if (status !== 'PENDING_APPROVAL') throw invalid(status, doc.type, 'approved');
      await this.applyLines(tx, doc);
      const now = this.clock.now();
      await tx.document.update({ where: { id }, data: { status: 'POSTED', postedAt: now, approvedBy: scope.userId, approvedAt: now, version: { increment: 1 } } });
    });
    return this.documents.get(scope, id);
  }

  async reject(scope: AccessScope, id: string, note: string): Promise<DocumentView> {
    const doc = await this.documents.header(scope, id);
    await this.prisma.transaction(async (tx) => {
      const status = await this.lockStatus(tx, id);
      if (status !== 'PENDING_APPROVAL') throw invalid(status, doc.type, 'rejected');
      await tx.document.update({ where: { id }, data: { status: 'DRAFT', reviewNote: note, version: { increment: 1 } } });
    });
    return this.documents.get(scope, id);
  }

  async reverse(scope: AccessScope, id: string, reason: string): Promise<DocumentView> {
    const doc = await this.documents.header(scope, id);
    await this.prisma.transaction(async (tx) => {
      const status = await this.lockStatus(tx, id);
      if (!canTransition(doc.type, status, 'CANCELLED')) throw invalid(status, doc.type, 'reversed');
      if (doc.type === 'DISCREPANCY' && doc.parentId) throw conflict('REVERSE_WITH_TRANSFER', 'A discrepancy act is reversed together with its transfer');
      const acts = doc.type === 'TRANSFER' ? await tx.document.findMany({ where: { parentId: id, type: 'DISCREPANCY', status: 'POSTED' }, select: { id: true } }) : [];
      const actIds = acts.map((act) => act.id);
      const blockers = await this.ledger.reverse(tx, [id, ...actIds]);
      if (blockers.length) {
        const lines = await tx.documentLine.findMany({ where: { documentId: id }, orderBy: { position: 'asc' }, include: { allocations: true } });
        const issues: LineIssue[] = [];
        for (const line of lines) {
          const touches = (cellId: string, lotId: string) =>
            line.allocations.some((a) => a.lotId === lotId && (doc.type === 'TRANSFER' || a.cellId === cellId || line.targetCellId === cellId));
          const blocker = blockers.find((b) => touches(b.cellId, b.lotId));
          if (!blocker) continue;
          issues.push({
            lineId: line.id,
            code: blocker.code,
            message: blocker.code === 'CELL_BLOCKED' ? 'The cell is blocked' : 'These goods are no longer in the cell',
            requested: blocker.requested,
            available: blocker.available,
          });
        }
        throw new PostingError(issues);
      }
      await tx.document.updateMany({
        where: { id: { in: [id, ...actIds] } },
        data: { status: 'CANCELLED', cancelReason: reason, cancelledBy: scope.userId, cancelledAt: this.clock.now(), version: { increment: 1 } },
      });
    });
    return this.documents.get(scope, id);
  }

  private approvalRequired(amount: Decimal): AppError {
    return new AppError(409, 'APPROVAL_REQUIRED', 'This write-off is over the limit and needs manager approval', {
      amount: amount.toFixed(2),
      limit: WRITE_OFF_APPROVAL_LIMIT.toFixed(2),
    });
  }

  private async lockStatus(tx: Tx, id: string): Promise<DocumentStatus> {
    const locked = await lockDocument(tx, id);
    if (!locked) throw notFound('Document');
    return locked.status as DocumentStatus;
  }

  private async applyLines(tx: Tx, doc: Document): Promise<void> {
    const movement = MOVEMENT[doc.type];
    if (!movement) throw invalid(doc.status, doc.type, 'posted here');
    const lines = await tx.documentLine.findMany({ where: { documentId: doc.id }, orderBy: { position: 'asc' } });
    if (!lines.length) throw conflict('EMPTY_DOCUMENT', 'Add at least one line before posting');
    const products = new Map((await this.catalog.productsByIds(lines.map((l) => l.productId))).map((p) => [p.id, p]));

    const inbound: InboundLine[] = [];
    const outbound: OutboundLine[] = [];
    const moves: MoveLine[] = [];
    const issues: LineIssue[] = [];
    for (const line of lines) {
      const product = products.get(line.productId)!;
      const base = { ref: line.id, productId: line.productId, unit: line.unit, qty: new Decimal(line.qty.toString()) };
      if (doc.type === 'CELL_MOVE') {
        moves.push({ ...base, fromCellId: line.cellId!, toCellId: line.targetCellId!, lotId: line.lotId });
      } else if (doc.type !== 'RECEIPT') {
        outbound.push({ ...base, cellId: line.cellId, lotId: line.lotId });
      } else if (line.lotId) {
        inbound.push({ ...base, cellId: line.cellId!, lot: { lotId: line.lotId } });
      } else if (product.isBatch && (!line.lotNumber || !line.expiresOn)) {
        issues.push({ lineId: line.id, code: 'LOT_REQUIRED', message: 'Enter the lot number and expiry date' });
      } else {
        inbound.push({
          ...base,
          cellId: line.cellId!,
          lot: product.isBatch
            ? { number: line.lotNumber!, expiresOn: isoDate(line.expiresOn!), unitCost: new Decimal(line.price.toString()), implicit: false }
            : { number: `${displayNumber(doc.type, doc.year, doc.number)}/${line.position + 1}`, expiresOn: null, unitCost: new Decimal(line.price.toString()), implicit: true },
        });
      }
    }
    if (issues.length) throw new PostingError(issues);

    const picks = await this.ledger.apply(tx, { documentId: doc.id, warehouseId: doc.warehouseId, ...movement, inbound, outbound, moves });

    for (const line of inbound) {
      if (!('lotId' in line.lot)) {
        await tx.documentLine.update({ where: { id: line.ref }, data: { lotId: picks.get(line.ref)![0]!.lotId } });
      }
    }
    await this.writeAllocations(tx, doc.id, picks);
  }
}
