import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import type { AccessScope } from '../../../common/access-scope';
import { conflict, notFound } from '../../../common/errors/app-error';
import { PrismaService } from '../../../infra/database/prisma.service';
import { CatalogService } from '../../catalog';
import { InboundLine, LedgerService, LineIssue, OutboundLine, PostingError } from '../../ledger';
import { canTransition, displayNumber } from '../domain/state-machine';
import { DocumentView } from '../dto/document.dto';
import { lockDocument } from '../repositories/documents.repo';
import { DocumentsService } from './documents.service';

const isoDate = (value: Date) => value.toISOString().slice(0, 10);

@Injectable()
export class PostingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly ledger: LedgerService,
    private readonly documents: DocumentsService,
  ) {}

  async post(scope: AccessScope, id: string): Promise<DocumentView> {
    const doc = await this.documents.header(scope, id);
    await this.prisma.transaction(async (tx) => {
      const locked = await lockDocument(tx, id);
      if (!locked) throw notFound('Document');
      if (!canTransition(doc.type, locked.status as never, 'POSTED')) {
        throw conflict('INVALID_TRANSITION', `A ${locked.status.toLowerCase()} ${doc.type.toLowerCase()} cannot be posted`);
      }
      const lines = await tx.documentLine.findMany({ where: { documentId: id }, orderBy: { position: 'asc' } });
      if (!lines.length) throw conflict('EMPTY_DOCUMENT', 'Add at least one line before posting');
      const products = new Map((await this.catalog.productsByIds(lines.map((l) => l.productId))).map((p) => [p.id, p]));

      const inbound: InboundLine[] = [];
      const outbound: OutboundLine[] = [];
      const issues: LineIssue[] = [];
      for (const line of lines) {
        const product = products.get(line.productId)!;
        const qty = new Decimal(line.qty.toString());
        if (doc.type === 'RECEIPT') {
          if (line.lotId) {
            inbound.push({ ref: line.id, cellId: line.cellId!, productId: line.productId, unit: line.unit, qty, lot: { lotId: line.lotId } });
          } else if (product.isBatch && (!line.lotNumber || !line.expiresOn)) {
            issues.push({ lineId: line.id, code: 'LOT_REQUIRED', message: 'Enter the lot number and expiry date' });
          } else {
            inbound.push({
              ref: line.id,
              cellId: line.cellId!,
              productId: line.productId,
              unit: line.unit,
              qty,
              lot: product.isBatch
                ? { number: line.lotNumber!, expiresOn: isoDate(line.expiresOn!), unitCost: new Decimal(line.price.toString()), implicit: false }
                : {
                    number: `${displayNumber(doc.type, doc.year, doc.number)}/${line.position + 1}`,
                    expiresOn: null,
                    unitCost: new Decimal(line.price.toString()),
                    implicit: true,
                  },
            });
          }
        } else {
          outbound.push({ ref: line.id, productId: line.productId, unit: line.unit, qty, cellId: line.cellId, lotId: line.lotId });
        }
      }
      if (issues.length) throw new PostingError(issues);

      const picks = await this.ledger.apply(tx, {
        documentId: id,
        warehouseId: doc.warehouseId,
        kind: doc.type === 'RECEIPT' ? 'RECEIPT' : 'SHIPMENT',
        category: doc.type === 'RECEIPT' ? 'RECEIPT' : 'SHIPMENT',
        inbound,
        outbound,
      });

      for (const line of inbound) {
        if (!('lotId' in line.lot)) {
          await tx.documentLine.update({ where: { id: line.ref }, data: { lotId: picks.get(line.ref)![0]!.lotId } });
        }
      }
      await tx.lineAllocation.createMany({
        data: [...picks.entries()].flatMap(([lineId, list]) =>
          list.map((p) => ({ lineId, cellId: p.cellId, lotId: p.lotId, qty: p.qty.toFixed(), auto: p.auto })),
        ),
      });
      await tx.document.update({ where: { id }, data: { status: 'POSTED', postedAt: new Date(), version: { increment: 1 } } });
    });
    return this.documents.get(scope, id);
  }
}
