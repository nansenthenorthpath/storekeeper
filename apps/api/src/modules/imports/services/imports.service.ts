import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AccessScope, assertWarehouse, warehouseFilter } from '../../../common/access-scope';
import { badRequest, notFound } from '../../../common/errors/app-error';
import { PrismaService } from '../../../infra/database/prisma.service';
import { CatalogService } from '../../catalog';
import { DocumentsService } from '../../documents';
import { checkAgainstProduct } from '../domain/check-row';
import type { CreateRowProductDto, ImportListPage, ImportListQuery, ImportRowPage, ImportRowQuery, ImportView } from '../dto/imports.dto';
import { ImportQueue } from './import-queue';

@Injectable()
export class ImportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly documents: DocumentsService,
    private readonly queue: ImportQueue,
  ) {}

  async upload(scope: AccessScope, warehouseId: string, file?: { originalname: string; buffer: Buffer }): Promise<ImportView> {
    assertWarehouse(scope, warehouseId);
    await this.catalog.getWarehouse(warehouseId);
    if (!file || !/\.(csv|xlsx)$/i.test(file.originalname)) throw badRequest('UNSUPPORTED_FILE', 'Choose a CSV or XLSX file');
    const job = await this.prisma.importJob.create({
      data: { warehouseId, authorId: scope.userId, filename: file.originalname, file: new Uint8Array(file.buffer) },
      select: { id: true },
    });
    await this.queue.add(job.id);
    return this.get(scope, job.id);
  }

  async list(scope: AccessScope, query: ImportListQuery): Promise<ImportListPage> {
    const ids = warehouseFilter(scope);
    const where = ids ? { warehouseId: { in: [...ids] } } : {};
    const size = query.pageSize ?? 10;
    const [total, jobs] = await Promise.all([
      this.prisma.importJob.count({ where }),
      this.prisma.importJob.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: ((query.page ?? 1) - 1) * size,
        take: size,
        select: { id: true, warehouseId: true, filename: true, status: true, createdAt: true, warehouse: { select: { name: true } }, document: { select: { id: true } } },
      }),
    ]);
    return {
      total,
      items: jobs.map(({ document, warehouse, createdAt, ...job }) => ({ ...job, warehouse: warehouse.name, createdAt: createdAt.toISOString(), documentId: document?.id ?? null })),
    };
  }

  async get(scope: AccessScope, id: string): Promise<ImportView> {
    const job = await this.prisma.importJob.findUnique({
      where: { id },
      select: { id: true, warehouseId: true, filename: true, status: true, totalRows: true, processedRows: true, error: true, document: { select: { id: true } } },
    });
    if (!job) throw notFound('Import');
    assertWarehouse(scope, job.warehouseId);
    const groups = await this.prisma.importRow.groupBy({ by: ['status'], where: { importId: id }, _count: true });
    const count = (status: string) => groups.find((g) => g.status === status)?._count ?? 0;
    const { document, ...rest } = job;
    return { ...rest, documentId: document?.id ?? null, matched: count('MATCHED'), unmatched: count('UNMATCHED'), invalid: count('INVALID') };
  }

  async rows(scope: AccessScope, id: string, query: ImportRowQuery): Promise<ImportRowPage> {
    await this.get(scope, id);
    const where = { importId: id, status: query.status };
    const size = query.pageSize ?? 10;
    const [total, items] = await Promise.all([
      this.prisma.importRow.count({ where }),
      this.prisma.importRow.findMany({ where, orderBy: { rowNumber: 'asc' }, skip: ((query.page ?? 1) - 1) * size, take: size }),
    ]);
    return { total, items };
  }

  async map(scope: AccessScope, id: string, rowNumber: number, productId: string): Promise<ImportView> {
    const row = await this.unmatchedRow(scope, id, rowNumber);
    const [product] = await this.catalog.productsByIds([productId]);
    if (!product) throw notFound('Product');
    const same = await this.prisma.importRow.findMany({ where: { importId: id, status: 'UNMATCHED', sku: row.sku, barcode: row.barcode } });
    const byReason = new Map<string | null, number[]>();
    for (const r of same) {
      const reason = checkAgainstProduct(r, product);
      byReason.set(reason, [...(byReason.get(reason) ?? []), r.rowNumber]);
    }
    await this.prisma.$transaction(
      [...byReason].map(([reason, numbers]) =>
        this.prisma.importRow.updateMany({
          where: { importId: id, status: 'UNMATCHED', rowNumber: { in: numbers } },
          data: { productId, reason, status: reason ? 'INVALID' : 'MATCHED' },
        }),
      ),
    );
    return this.get(scope, id);
  }

  async createProduct(scope: AccessScope, id: string, rowNumber: number, dto: CreateRowProductDto): Promise<ImportView> {
    const row = await this.unmatchedRow(scope, id, rowNumber);
    const product = await this.catalog.createProduct({ ...dto, sku: row.sku || row.barcode, barcodes: row.barcode ? [row.barcode] : [] });
    return this.map(scope, id, rowNumber, product.id);
  }

  async draft(scope: AccessScope, id: string, cellId: string): Promise<{ documentId: string }> {
    const view = await this.get(scope, id);
    if (view.documentId) return { documentId: view.documentId };
    if (view.status !== 'READY') throw badRequest('IMPORT_NOT_READY', 'Wait until the file has been read');
    const rows = await this.prisma.importRow.findMany({ where: { importId: id, status: 'MATCHED' }, orderBy: { rowNumber: 'asc' } });
    if (!rows.length) throw badRequest('NOTHING_TO_IMPORT', 'No rows are matched to products yet');
    try {
      const doc = await this.documents.create(
        scope,
        {
          type: 'RECEIPT',
          warehouseId: view.warehouseId,
          comment: `Imported from ${view.filename}`.slice(0, 1000),
          lines: rows.map((r) => ({ productId: r.productId!, cellId, qty: r.qty, price: r.price, lotNumber: r.lotNumber || null, expiresOn: r.expiresOn || null })),
        },
        id,
      );
      return { documentId: doc.id };
    } catch (error) {
      const existing = await this.prisma.importJob.findUnique({ where: { id }, select: { document: { select: { id: true } } } });
      if (existing?.document) return { documentId: existing.document.id };
      throw error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' ? badRequest('IMPORT_BUSY', 'This import is already being turned into a draft. Try again') : error;
    }
  }

  private async unmatchedRow(scope: AccessScope, id: string, rowNumber: number) {
    await this.get(scope, id);
    const row = await this.prisma.importRow.findUnique({ where: { importId_rowNumber: { importId: id, rowNumber } } });
    if (!row || row.status !== 'UNMATCHED') throw notFound('Unmatched row');
    return row;
  }
}
