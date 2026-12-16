export type DocumentType = 'RECEIPT' | 'SHIPMENT' | 'CELL_MOVE' | 'TRANSFER' | 'WRITE_OFF' | 'ADJUSTMENT' | 'DISCREPANCY';
export type DocumentStatus = 'DRAFT' | 'RESERVED' | 'PENDING_APPROVAL' | 'IN_TRANSIT' | 'POSTED' | 'CANCELLED';

const COMMON: Array<[DocumentStatus, DocumentStatus]> = [
  ['DRAFT', 'POSTED'],
  ['POSTED', 'CANCELLED'],
];

const SPECIFIC: Partial<Record<DocumentType, Array<[DocumentStatus, DocumentStatus]>>> = {
  SHIPMENT: [
    ['DRAFT', 'RESERVED'],
    ['RESERVED', 'POSTED'],
    ['RESERVED', 'DRAFT'],
  ],
  WRITE_OFF: [
    ['DRAFT', 'PENDING_APPROVAL'],
    ['PENDING_APPROVAL', 'POSTED'],
    ['PENDING_APPROVAL', 'DRAFT'],
  ],
  TRANSFER: [
    ['DRAFT', 'IN_TRANSIT'],
    ['IN_TRANSIT', 'POSTED'],
  ],
};

export function canTransition(type: DocumentType, from: DocumentStatus, to: DocumentStatus): boolean {
  const common = type === 'TRANSFER' ? COMMON.filter(([f]) => f !== 'DRAFT') : COMMON;
  return [...common, ...(SPECIFIC[type] ?? [])].some(([f, t]) => f === from && t === to);
}

const PREFIX: Record<DocumentType, string> = {
  RECEIPT: 'RCP',
  SHIPMENT: 'SHP',
  CELL_MOVE: 'MOV',
  TRANSFER: 'TRF',
  WRITE_OFF: 'WOF',
  ADJUSTMENT: 'ADJ',
  DISCREPANCY: 'DSC',
};

export const displayNumber = (type: DocumentType, year: number, number: number): string =>
  `${PREFIX[type]}-${year}-${String(number).padStart(6, '0')}`;
