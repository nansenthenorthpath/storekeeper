import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Realtime } from '../../../common/contracts/realtime';
import { PrismaService } from '../../../infra/database/prisma.service';
import { checkAgainstProduct, checkValues } from '../domain/check-row';
import { ImportFileError, RawRow, readRows } from '../domain/read-file';

const BATCH = 500;

@Injectable()
export class ImportProcessor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: Realtime,
  ) {}

  async process(id: string): Promise<void> {
    const job = await this.prisma.importJob.findUnique({ where: { id } });
    if (!job || job.status === 'READY' || job.status === 'FAILED') return;
    let rows: RawRow[];
    try {
      rows = await readRows(job.filename, Buffer.from(job.file));
    } catch (error) {
      if (!(error instanceof ImportFileError)) throw error;
      await this.prisma.importJob.update({ where: { id }, data: { status: 'FAILED', error: error.message } });
      this.realtime.changed(`import:${id}`);
      return;
    }
    await this.prisma.importJob.update({ where: { id }, data: { status: 'PARSING', totalRows: rows.length } });
    for (let start = 0; start < rows.length; start += BATCH) {
      const batch = rows.slice(start, start + BATCH);
      const data = await this.classify(id, batch);
      await this.prisma.$transaction([
        this.prisma.importRow.createMany({ data, skipDuplicates: true }),
        this.prisma.importJob.update({ where: { id }, data: { processedRows: start + batch.length } }),
      ]);
      this.realtime.changed(`import:${id}`);
    }
    await this.prisma.importJob.update({ where: { id }, data: { status: 'READY' } });
    this.realtime.changed(`import:${id}`);
  }

  private async classify(importId: string, rows: RawRow[]): Promise<Prisma.ImportRowCreateManyInput[]> {
    const skus = [...new Set(rows.map((r) => r.sku).filter(Boolean))];
    const codes = [...new Set(rows.map((r) => r.barcode).filter(Boolean))];
    const [bySku, byCode] = await Promise.all([
      this.prisma.product.findMany({ where: { sku: { in: skus } } }),
      this.prisma.barcode.findMany({ where: { code: { in: codes } }, include: { product: true } }),
    ]);
    const skuMap = new Map(bySku.map((p) => [p.sku, p]));
    const codeMap = new Map(byCode.map((b) => [b.code, b.product]));
    return rows.map((row) => {
      const product = skuMap.get(row.sku) ?? codeMap.get(row.barcode);
      const reason = !row.sku && !row.barcode ? 'No SKU or barcode' : (checkValues(row) ?? (product ? checkAgainstProduct(row, product) : null));
      return { ...row, importId, productId: product?.id ?? null, reason, status: reason ? 'INVALID' : product ? 'MATCHED' : 'UNMATCHED' };
    });
  }
}
