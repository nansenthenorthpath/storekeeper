import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AccessScope, assertWarehouse, canAccessWarehouse, warehouseFilter } from '../../../common/access-scope';
import { dec, fmt } from '../../../common/decimal';
import { badRequest, conflict, forbidden, notFound } from '../../../common/errors/app-error';
import { localDate, localYear } from '../../../common/time/local-date';
import { CLOCK, Clock } from '../../../infra/clock/clock';
import { PrismaService, Tx } from '../../../infra/database/prisma.service';
import { CatalogService } from '../../catalog';
import { LedgerService } from '../../ledger';
import { displayNumber, DocumentType } from '../domain/state-machine';
import {
  CreateDocumentDto,
  DocumentLineInput,
  DocumentPage,
  DocumentQuery,
  DocumentSummary,
  DocumentView,
  UpdateDocumentDto,
} from '../dto/document.dto';
import { nextNumber } from '../repositories/documents.repo';

const summaryInclude = {
  author: { select: { name: true } },
  warehouse: { select: { name: true } },
  targetWarehouse: { select: { name: true } },
  shipper: { select: { name: true } },
  receiver: { select: { name: true } },
  approver: { select: { name: true } },
  canceller: { select: { name: true } },
  _count: { select: { lines: true } },
} as const;
type SummaryRow = Prisma.DocumentGetPayload<{ include: typeof summaryInclude }>;

type Access = 'source' | 'target' | 'read';

function assertAccess(scope: AccessScope, doc: { type: DocumentType; status: string; warehouseId: string; targetWarehouseId: string | null }, access: Access): void {
  const asTarget = doc.targetWarehouseId !== null && canAccessWarehouse(scope, doc.targetWarehouseId);
  if (access === 'target' && doc.targetWarehouseId) return assertWarehouse(scope, doc.targetWarehouseId);
  if (access === 'read' && asTarget && doc.status !== 'DRAFT') return;
  assertWarehouse(scope, doc.warehouseId);
}

const isoDate = (value: Date) => value.toISOString().slice(0, 10);

function toSummary(row: SummaryRow): DocumentSummary {
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    warehouseId: row.warehouseId,
    targetWarehouseId: row.targetWarehouseId,
    warehouseName: row.warehouse.name,
    targetWarehouseName: row.targetWarehouse?.name ?? null,
    parentId: row.parentId,
    shippedAt: row.shippedAt?.toISOString() ?? null,
    shippedByName: row.shipper?.name ?? null,
    receivedByName: row.receiver?.name ?? null,
    number: row.number,
    displayNumber: displayNumber(row.type, row.year, row.number),
    date: isoDate(row.date),
    authorId: row.authorId,
    authorName: row.author.name,
    comment: row.comment,
    reason: row.reason,
    reviewNote: row.reviewNote,
    approvedByName: row.approver?.name ?? null,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    cancelReason: row.cancelReason,
    cancelledByName: row.canceller?.name ?? null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    postedAt: row.postedAt?.toISOString() ?? null,
    lineCount: row._count.lines,
  };
}

interface LineIssue {
  index: number;
  code: string;
  message: string;
}

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly ledger: LedgerService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async create(scope: AccessScope, dto: CreateDocumentDto, importId?: string): Promise<DocumentView> {
    assertWarehouse(scope, dto.warehouseId);
    const reason = dto.reason?.trim() || null;
    if (dto.type === 'WRITE_OFF' && !reason) throw badRequest('REASON_REQUIRED', 'A write-off needs a reason');
    const targetWarehouseId = dto.type === 'TRANSFER' ? dto.targetWarehouseId : undefined;
    if (dto.type === 'TRANSFER') {
      if (!targetWarehouseId) throw badRequest('TARGET_WAREHOUSE_REQUIRED', 'Choose the warehouse the goods go to');
      if (targetWarehouseId === dto.warehouseId) throw badRequest('SAME_WAREHOUSE', 'Source and destination warehouse are the same');
      await this.catalog.getWarehouse(targetWarehouseId);
    }
    const warehouse = await this.catalog.getWarehouse(dto.warehouseId);
    const lines = await this.validateLines(dto.type, dto.warehouseId, dto.lines);
    const now = this.clock.now();
    const year = localYear(now, warehouse.timeZone);
    const id = await this.prisma.$transaction(async (tx) => {
      const number = await nextNumber(tx, dto.type, dto.warehouseId, year);
      const doc = await tx.document.create({
        data: {
          type: dto.type,
          warehouseId: dto.warehouseId,
          targetWarehouseId,
          year,
          number,
          date: new Date(`${localDate(now, warehouse.timeZone)}T00:00:00Z`),
          authorId: scope.userId,
          comment: dto.comment,
          reason,
          importId,
        },
      });
      await this.insertLines(tx, doc.id, dto.type, lines);
      return doc.id;
    }, { maxWait: 15_000, timeout: importId ? 120_000 : 30_000 });
    return this.get(scope, id);
  }

  async update(scope: AccessScope, id: string, dto: UpdateDocumentDto): Promise<DocumentView> {
    const doc = await this.header(scope, id);
    if (doc.status !== 'DRAFT') throw conflict('NOT_A_DRAFT', 'Only a draft can be edited');
    if (doc.type === 'WRITE_OFF' && dto.reason !== undefined && !dto.reason.trim()) throw badRequest('REASON_REQUIRED', 'A write-off needs a reason');
    const lines = dto.lines ? await this.validateLines(doc.type, doc.warehouseId, dto.lines) : undefined;
    await this.prisma.transaction(async (tx) => {
      const { count } = await tx.document.updateMany({
        where: { id, version: dto.version, status: 'DRAFT' },
        data: { comment: dto.comment, reason: dto.reason?.trim(), version: { increment: 1 } },
      });
      if (count === 0) throw conflict('STALE_VERSION', 'The document was changed by someone else; reload it');
      if (lines) {
        await tx.documentLine.deleteMany({ where: { documentId: id } });
        await this.insertLines(tx, id, doc.type, lines);
      }
    });
    return this.get(scope, id);
  }

  async remove(scope: AccessScope, id: string): Promise<void> {
    const doc = await this.header(scope, id);
    if (doc.status !== 'DRAFT') throw conflict('NOT_A_DRAFT', 'Only a draft can be deleted');
    if (doc.authorId !== scope.userId) throw forbidden('NOT_AUTHOR', 'Only the author can delete a draft');
    const { count } = await this.prisma.document.deleteMany({ where: { id, status: 'DRAFT' } });
    if (count === 0) throw conflict('NOT_A_DRAFT', 'Only a draft can be deleted');
  }

  async header(scope: AccessScope, id: string, access: Access = 'source') {
    const doc = await this.prisma.document.findUnique({ where: { id } });
    if (!doc) throw notFound('Document');
    assertAccess(scope, doc, access);
    return doc;
  }

  async get(scope: AccessScope, id: string): Promise<DocumentView> {
    const row = await this.prisma.document.findUnique({
      where: { id },
      include: { ...summaryInclude, lines: { orderBy: { position: 'asc' }, include: { allocations: true } } },
    });
    if (!row) throw notFound('Document');
    assertAccess(scope, row, 'read');
    const allocations = row.lines.flatMap((l) => l.allocations);
    const [products, cells, lots] = await Promise.all([
      this.catalog.productsByIds([...new Set(row.lines.map((l) => l.productId))]),
      this.catalog.cellsByIds([...new Set([...row.lines.flatMap((l) => [l.cellId, l.targetCellId]), ...allocations.map((a) => a.cellId)].filter(Boolean) as string[])]),
      this.ledger.lotsByIds(this.prisma, [...new Set([...row.lines.map((l) => l.lotId), ...allocations.map((a) => a.lotId)].filter(Boolean) as string[])]),
    ]);
    const product = new Map(products.map((p) => [p.id, p]));
    const cell = new Map(cells.map((c) => [c.id, c]));
    const lot = new Map(lots.map((l) => [l.id, l]));
    return {
      ...toSummary(row),
      discrepancy: row.type === 'TRANSFER' ? await this.discrepancyOf(id) : null,
      reservedUntil: row.status === 'RESERVED' ? ((await this.ledger.reservedUntil(this.prisma, id))?.toISOString() ?? null) : null,
      lines: row.lines.map((line) => {
        const p = product.get(line.productId);
        const l = line.lotId ? lot.get(line.lotId) : undefined;
        return {
          id: line.id,
          position: line.position,
          productId: line.productId,
          sku: p?.sku ?? '',
          productName: p?.name ?? '',
          unit: line.unit,
          isBatch: p?.isBatch ?? false,
          cellId: line.cellId,
          cellCode: line.cellId ? (cell.get(line.cellId)?.code ?? null) : null,
          targetCellId: line.targetCellId,
          targetCellCode: line.targetCellId ? (cell.get(line.targetCellId)?.code ?? null) : null,
          lotId: line.lotId,
          lotNumber: l?.number ?? line.lotNumber,
          expiresOn: l?.expiresOn ? isoDate(l.expiresOn) : line.expiresOn ? isoDate(line.expiresOn) : null,
          qty: fmt(line.qty),
          price: fmt(line.price),
          allocations: line.allocations.map((a) => {
            const al = lot.get(a.lotId);
            return {
              cellId: a.cellId,
              cellCode: cell.get(a.cellId)?.code ?? '',
              lotId: a.lotId,
              lotNumber: al?.number ?? '',
              expiresOn: al?.expiresOn ? isoDate(al.expiresOn) : null,
              qty: fmt(a.qty),
              auto: a.auto,
            };
          }),
        };
      }),
    };
  }

  private async discrepancyOf(transferId: string): Promise<DocumentView['discrepancy']> {
    const act = await this.prisma.document.findFirst({
      where: { parentId: transferId, type: 'DISCREPANCY' },
      include: { lines: { orderBy: { position: 'asc' } } },
    });
    if (!act) return null;
    const lotIds = act.lines.map((l) => l.lotId!);
    const [products, lots] = await Promise.all([
      this.catalog.productsByIds([...new Set(act.lines.map((l) => l.productId))]),
      this.ledger.lotsByIds(this.prisma, [...new Set(lotIds)]),
    ]);
    const product = new Map(products.map((p) => [p.id, p]));
    const lot = new Map(lots.map((l) => [l.id, l]));
    return {
      id: act.id,
      displayNumber: displayNumber(act.type, act.year, act.number),
      lines: act.lines.map((l) => ({
        productId: l.productId,
        sku: product.get(l.productId)?.sku ?? '',
        productName: product.get(l.productId)?.name ?? '',
        unit: l.unit,
        lotId: l.lotId!,
        lotNumber: lot.get(l.lotId!)?.number ?? '',
        qty: fmt(l.qty),
      })),
    };
  }

  async list(scope: AccessScope, query: DocumentQuery): Promise<DocumentPage> {
    if (query.warehouseId) assertWarehouse(scope, query.warehouseId);
    const allowed = warehouseFilter(scope);
    const limit = query.limit ?? 50;
    const cursor = query.cursor ? this.decodeCursor(query.cursor) : undefined;
    const rows = await this.prisma.document.findMany({
      where: {
        AND: [
          query.warehouseId || allowed
            ? {
                OR: [
                  { warehouseId: query.warehouseId ?? { in: allowed } },
                  { targetWarehouseId: query.warehouseId ?? { in: allowed }, status: { not: 'DRAFT' } },
                ],
              }
            : {},
          { type: query.type, status: query.status },
          query.from || query.to
            ? { date: { gte: query.from ? new Date(`${query.from}T00:00:00Z`) : undefined, lte: query.to ? new Date(`${query.to}T00:00:00Z`) : undefined } }
            : {},
          cursor
            ? { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] }
            : {},
        ],
      },
      include: summaryInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map(toSummary),
      nextCursor: rows.length > limit && last ? Buffer.from(JSON.stringify([last.createdAt.toISOString(), last.id])).toString('base64url') : null,
    };
  }

  private decodeCursor(cursor: string): { createdAt: Date; id: string } {
    try {
      const [createdAt, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString()) as [string, string];
      return { createdAt: new Date(createdAt), id };
    } catch {
      throw badRequest('INVALID_CURSOR', 'The page cursor is invalid');
    }
  }

  private async validateLines(type: DocumentType, warehouseId: string, lines: DocumentLineInput[]) {
    const issues: LineIssue[] = [];
    const [products, cells, lots] = await Promise.all([
      this.catalog.productsByIds([...new Set(lines.map((l) => l.productId))]),
      this.catalog.cellsByIds([...new Set(lines.flatMap((l) => [l.cellId, l.targetCellId]).filter(Boolean) as string[])]),
      this.ledger.lotsByIds(this.prisma, [...new Set(lines.map((l) => l.lotId).filter(Boolean) as string[])]),
    ]);
    const product = new Map(products.map((p) => [p.id, p]));
    const cell = new Map(cells.map((c) => [c.id, c]));
    const lot = new Map(lots.map((l) => [l.id, l]));
    const result = lines.map((line, index) => {
      const p = product.get(line.productId);
      const issue = (code: string, message: string) => issues.push({ index, code, message });
      if (!p) issue('UNKNOWN_PRODUCT', 'Product does not exist');
      if (dec(line.qty).lte(0)) issue('QTY_NOT_POSITIVE', 'Quantity must be greater than zero');
      if (p?.unit === 'PCS' && !dec(line.qty).isInteger()) issue('FRACTIONAL_PIECES', 'Pieces must be whole numbers');
      if (line.cellId) {
        const c = cell.get(line.cellId);
        if (!c || c.warehouseId !== warehouseId || c.kind !== 'STORAGE') issue('CELL_NOT_IN_WAREHOUSE', 'Cell is not a storage cell of this warehouse');
      } else if (type === 'RECEIPT') {
        issue('CELL_REQUIRED', 'Choose the cell the goods go into');
      } else if (type === 'CELL_MOVE') {
        issue('CELL_REQUIRED', 'Choose the cell the goods come from');
      }
      if (type === 'CELL_MOVE') {
        const target = line.targetCellId ? cell.get(line.targetCellId) : undefined;
        if (!line.targetCellId) issue('TARGET_CELL_REQUIRED', 'Choose the cell the goods go into');
        else if (!target || target.warehouseId !== warehouseId || target.kind !== 'STORAGE') issue('CELL_NOT_IN_WAREHOUSE', 'Cell is not a storage cell of this warehouse');
        else if (line.targetCellId === line.cellId) issue('SAME_CELL', 'Source and target cell are the same');
      }
      if (line.lotId) {
        const l = lot.get(line.lotId);
        if (!l || l.productId !== line.productId) issue('LOT_NOT_OF_PRODUCT', 'Lot does not belong to this product');
      }
      return { ...line, unit: p?.unit ?? 'PCS' };
    });
    if (issues.length) throw badRequest('VALIDATION_FAILED', 'Some lines are invalid', { lines: issues });
    return result;
  }

  private async insertLines(tx: Tx, documentId: string, type: DocumentType, lines: Array<DocumentLineInput & { unit: 'PCS' | 'KG' }>): Promise<void> {
    if (!lines.length) return;
    await tx.documentLine.createMany({
      data: lines.map((line, position) => ({
        documentId,
        position,
        productId: line.productId,
        unit: line.unit,
        cellId: line.cellId ?? null,
        targetCellId: type === 'CELL_MOVE' ? (line.targetCellId ?? null) : null,
        lotId: line.lotId ?? null,
        lotNumber: line.lotNumber?.trim() || null,
        expiresOn: line.expiresOn ? new Date(`${line.expiresOn}T00:00:00Z`) : null,
        qty: line.qty,
        price: line.price,
      })),
    });
  }
}
