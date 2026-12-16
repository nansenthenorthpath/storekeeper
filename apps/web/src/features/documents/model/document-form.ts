import { z } from 'zod';
import { normalizeQty, qtyError, Unit } from '../../../shared/lib/quantity';
import type { DocumentType, DocumentView, LineInput } from '../api';

export interface LineValues {
  productId: string;
  sku: string;
  productName: string;
  unit: Unit;
  isBatch: boolean;
  cellId: string;
  lotNumber: string;
  expiresOn: string;
  qty: string;
  price: string;
}

export interface FormValues {
  comment: string;
  lines: LineValues[];
}

const MONEY = /^\d{1,12}([.,]\d{1,2})?$/;

export function documentSchema(type: DocumentType) {
  const line = z
    .object({
      productId: z.string().uuid(),
      sku: z.string(),
      productName: z.string(),
      unit: z.enum(['PCS', 'KG']),
      isBatch: z.boolean(),
      cellId: z.string(),
      lotNumber: z.string(),
      expiresOn: z.string(),
      qty: z.string(),
      price: z.string().trim().regex(MONEY, 'Ціна: до 2 знаків після коми'),
    })
    .superRefine((value, ctx) => {
      const problem = qtyError(value.qty, value.unit);
      if (problem) ctx.addIssue({ code: 'custom', path: ['qty'], message: problem });
      if (type === 'RECEIPT' && !value.cellId) ctx.addIssue({ code: 'custom', path: ['cellId'], message: 'Оберіть комірку' });
    });
  return z.object({ comment: z.string().max(1000), lines: z.array(line).min(1, 'Додайте хоча б один рядок') });
}

export function toLineInput(line: LineValues): LineInput {
  return {
    productId: line.productId,
    cellId: line.cellId || null,
    lotNumber: line.lotNumber.trim() || null,
    expiresOn: line.expiresOn || null,
    qty: normalizeQty(line.qty),
    price: normalizeQty(line.price),
  };
}

export function fromDocument(doc: DocumentView): FormValues {
  return {
    comment: doc.comment ?? '',
    lines: doc.lines.map((l) => ({
      productId: l.productId,
      sku: l.sku,
      productName: l.productName,
      unit: l.unit,
      isBatch: l.isBatch,
      cellId: l.cellId ?? '',
      lotNumber: l.lotNumber ?? '',
      expiresOn: l.expiresOn ?? '',
      qty: l.qty,
      price: l.price,
    })),
  };
}
