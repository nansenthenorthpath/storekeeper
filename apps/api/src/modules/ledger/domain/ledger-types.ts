import type { Decimal } from 'decimal.js';

export type Unit = 'PCS' | 'KG';
export type MovementKind =
  | 'RECEIPT'
  | 'SHIPMENT'
  | 'CELL_MOVE'
  | 'TRANSFER_SHIP'
  | 'TRANSFER_RECEIVE'
  | 'WRITE_OFF'
  | 'ADJUSTMENT'
  | 'DISCREPANCY'
  | 'REVERSAL';
export type MovementCategory = 'RECEIPT' | 'SHIPMENT' | 'WRITE_OFF' | 'TRANSFER_IN' | 'TRANSFER_OUT' | 'ADJUSTMENT' | 'INTERNAL';

export type NewLot = { number: string; expiresOn: string | null; unitCost: Decimal; implicit: boolean };

export interface InboundLine {
  ref: string;
  cellId: string;
  productId: string;
  unit: Unit;
  qty: Decimal;
  lot: { lotId: string } | NewLot;
}

export interface OutboundLine {
  ref: string;
  productId: string;
  unit: Unit;
  qty: Decimal;
  cellId?: string | null;
  lotId?: string | null;
}

export interface MoveLine {
  ref: string;
  productId: string;
  unit: Unit;
  qty: Decimal;
  fromCellId: string;
  toCellId: string;
  lotId?: string | null;
}

export interface ApplyRequest {
  documentId: string;
  warehouseId: string;
  kind: MovementKind;
  category: MovementCategory;
  inbound: InboundLine[];
  outbound: OutboundLine[];
  moves?: MoveLine[];
}

export interface ReserveRequest {
  documentId: string;
  warehouseId: string;
  expiresAt: Date;
  lines: OutboundLine[];
}

export interface ConsumeRequest {
  documentId: string;
  warehouseId: string;
  kind: MovementKind;
  category: MovementCategory;
  now: Date;
  lines: Array<{ ref: string; allocations: Array<{ cellId: string; lotId: string }> }>;
}

export interface ShipRequest {
  documentId: string;
  sourceWarehouseId: string;
  targetWarehouseId: string;
  lines: OutboundLine[];
}

export interface ReceivedLot {
  index: number;
  productId: string;
  unit: Unit;
  lotId: string;
  cellId: string;
  qty: Decimal;
}

export interface ReceiveRequest {
  documentId: string;
  warehouseId: string;
  productIds: string[];
  entries: ReceivedLot[];
}

export interface TransitLoss {
  documentId: string;
  warehouseId: string;
  items: Array<{ productId: string; unit: Unit; lotId: string; qty: Decimal }>;
}

export interface ReversalBlocker {
  cellId: string;
  lotId: string;
  code: 'INSUFFICIENT_STOCK' | 'CELL_BLOCKED';
  requested?: string;
  available?: string;
}

export interface LinePick {
  cellId: string;
  lotId: string;
  qty: Decimal;
  auto: boolean;
}
