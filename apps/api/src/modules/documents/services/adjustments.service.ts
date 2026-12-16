import { Inject, Injectable } from '@nestjs/common';
import { localDate, localYear } from '../../../common/time/local-date';
import { CLOCK, Clock } from '../../../infra/clock/clock';
import type { Tx } from '../../../infra/database/prisma.service';
import { CatalogService } from '../../catalog';
import { CostResolution, CountDifference, CountingService } from '../../ledger';
import { nextNumber } from '../repositories/documents.repo';

@Injectable()
export class AdjustmentsService {
  constructor(
    private readonly catalog: CatalogService,
    private readonly counting: CountingService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async createAndPost(tx: Tx, input: { warehouseId: string; authorId: string; differences: readonly CountDifference[]; resolutions: ReadonlyMap<string, CostResolution> }): Promise<string> {
    const { warehouseId } = input;
    const warehouse = await this.catalog.getWarehouse(warehouseId);
    const now = this.clock.now();
    const year = localYear(now, warehouse.timeZone);
    const doc = await tx.document.create({
      data: { type: 'ADJUSTMENT', warehouseId, year, number: await nextNumber(tx, 'ADJUSTMENT', warehouseId, year), date: new Date(`${localDate(now, warehouse.timeZone)}T00:00:00Z`), authorId: input.authorId },
    });
    const movements = await this.counting.adjust(tx, doc.id, warehouseId, input.differences, input.resolutions);
    for (const [position, m] of movements.entries()) {
      const shortage = m.qty.lt(0);
      await tx.documentLine.create({
        data: {
          documentId: doc.id, position, productId: m.productId, unit: m.unit, lotId: m.lotId, qty: m.qty.abs().toFixed(), price: '0',
          cellId: shortage ? m.cellId : null, targetCellId: shortage ? null : m.cellId,
          allocations: { create: { cellId: m.cellId, lotId: m.lotId, qty: m.qty.abs().toFixed(), auto: true } },
        },
      });
    }
    await tx.document.update({ where: { id: doc.id }, data: { status: 'POSTED', postedAt: now } });
    return doc.id;
  }
}
