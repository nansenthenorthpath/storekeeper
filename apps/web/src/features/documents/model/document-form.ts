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
  targetCellId: string;
  lotNumber: string;
  expiresOn: string;
  qty: string;
  price: string;
}

export interface FormValues {
  comment: string;
  reason: string;
  lines: LineValues[];
}

const MONEY = /^\d{1,12}([.,]\d{1,2})?$/;

export function documentSchema(type: DocumentType, { allowEmpty = false } = {}) {
  const line = z
    .object({
      productId: z.string().uuid(),
      sku: z.string(),
      productName: z.string(),
      unit: z.enum(['PCS', 'KG']),
      isBatch: z.boolean(),
      cellId: z.string(),
      targetCellId: z.string(),
      lotNumber: z.string(),
      expiresOn: z.string(),
      qty: z.string(),
      price: z.string().trim().regex(MONEY, 'Price: up to 2 decimal places'),
    })
    .superRefine((value, ctx) => {
      const problem = qtyError(value.qty, value.unit);
      if (problem) ctx.addIssue({ code: 'custom', path: ['qty'], message: problem });
      if ((type === 'RECEIPT' || type === 'CELL_MOVE') && !value.cellId) ctx.addIssue({ code: 'custom', path: ['cellId'], message: 'Choose a cell' });
      if (type === 'CELL_MOVE') {
        if (!value.targetCellId) ctx.addIssue({ code: 'custom', path: ['targetCellId'], message: 'Choose a cell' });
        else if (value.targetCellId === value.cellId) ctx.addIssue({ code: 'custom', path: ['targetCellId'], message: 'Choose a different cell' });
      }
    });
  return z.object({
    comment: z.string().max(1000),
    reason: type === 'WRITE_OFF' ? z.string().trim().min(1, 'Enter the write-off reason').max(1000) : z.string(),
    lines: z.array(line).min(allowEmpty ? 0 : 1, 'Add at least one line'),
  });
}

export function draftProblem(values: FormValues, type: DocumentType): string | null {
  const parsed = documentSchema(type, { allowEmpty: true }).safeParse(values);
  if (parsed.success) return null;
  const issue = parsed.error.issues[0]!;
  const [field, index] = issue.path;
  return field === 'lines' && typeof index === 'number' ? `line ${index + 1}: ${issue.message}` : issue.message;
}

export function toDraftBody(values: FormValues, type: DocumentType) {
  return {
    comment: values.comment,
    reason: type === 'WRITE_OFF' ? values.reason.trim() : undefined,
    lines: values.lines.map(toLineInput),
  };
}

export type DraftBody = ReturnType<typeof toDraftBody>;

export function toLineInput(line: LineValues): LineInput {
  return {
    productId: line.productId,
    cellId: line.cellId || null,
    targetCellId: line.targetCellId || null,
    lotNumber: line.lotNumber.trim() || null,
    expiresOn: line.expiresOn || null,
    qty: normalizeQty(line.qty),
    price: normalizeQty(line.price),
  };
}

export function fromDocument(doc: DocumentView): FormValues {
  return {
    comment: doc.comment ?? '',
    reason: doc.reason ?? '',
    lines: doc.lines.map((l) => ({
      productId: l.productId,
      sku: l.sku,
      productName: l.productName,
      unit: l.unit,
      isBatch: l.isBatch,
      cellId: l.cellId ?? '',
      targetCellId: l.targetCellId ?? '',
      lotNumber: l.lotNumber ?? '',
      expiresOn: l.expiresOn ?? '',
      qty: l.qty,
      price: l.price,
    })),
  };
}
