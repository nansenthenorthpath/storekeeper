import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsISO8601, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class ReportQuery {
  @ApiPropertyOptional() @IsOptional() @IsUUID() warehouseId?: string;
  @ApiPropertyOptional({ description: 'SKU, name or barcode (stock-at only)' }) @IsOptional() @IsString() @MaxLength(200) q?: string;
  @ApiPropertyOptional({ description: 'ISO instant, defaults to now' }) @IsOptional() @IsISO8601() at?: string;
  @ApiPropertyOptional({ example: '2026-01-01' }) @IsOptional() @Matches(DATE) from?: string;
  @ApiPropertyOptional({ example: '2026-12-31', description: 'Inclusive' }) @IsOptional() @Matches(DATE) to?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(3650) days?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) pageSize?: number;
}

export class ValueTotals {
  @ApiProperty() value: string;
}

export class StockAtRow {
  @ApiProperty() warehouse: string;
  @ApiProperty() productId: string;
  @ApiProperty() sku: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ['PCS', 'KG'] }) unit: 'PCS' | 'KG';
  @ApiProperty({ type: String, nullable: true }) lotNumber: string | null;
  @ApiProperty() qty: string;
  @ApiProperty() value: string;
  @ApiProperty() inTransit: string;
}

export class StockAtReport {
  @ApiProperty() total: number;
  @ApiProperty({ type: ValueTotals }) totals: ValueTotals;
  @ApiProperty({ type: [StockAtRow] }) rows: StockAtRow[];
}

export class QtyAmount {
  @ApiProperty() qty: string;
  @ApiProperty() amount: string;
}

export class TurnoverRow {
  @ApiProperty() warehouse: string;
  @ApiProperty() sku: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ['PCS', 'KG'] }) unit: 'PCS' | 'KG';
  @ApiProperty({ type: QtyAmount }) opening: QtyAmount;
  @ApiProperty({ type: QtyAmount }) receipts: QtyAmount;
  @ApiProperty({ type: QtyAmount }) shipments: QtyAmount;
  @ApiProperty({ type: QtyAmount }) writeOffs: QtyAmount;
  @ApiProperty({ type: QtyAmount }) transfersIn: QtyAmount;
  @ApiProperty({ type: QtyAmount }) transfersOut: QtyAmount;
  @ApiProperty({ type: QtyAmount }) adjustments: QtyAmount;
  @ApiProperty({ type: QtyAmount }) closing: QtyAmount;
}

export class TurnoverTotals {
  @ApiProperty() opening: string;
  @ApiProperty() receipts: string;
  @ApiProperty() shipments: string;
  @ApiProperty() writeOffs: string;
  @ApiProperty() transfersIn: string;
  @ApiProperty() transfersOut: string;
  @ApiProperty() adjustments: string;
  @ApiProperty() closing: string;
}

export class TurnoverReport {
  @ApiProperty() total: number;
  @ApiProperty({ type: TurnoverTotals }) totals: TurnoverTotals;
  @ApiProperty({ type: [TurnoverRow] }) rows: TurnoverRow[];
}

export class ExpiringRow {
  @ApiProperty() warehouse: string;
  @ApiProperty() sku: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ['PCS', 'KG'] }) unit: 'PCS' | 'KG';
  @ApiProperty() lotNumber: string;
  @ApiProperty() expiresOn: string;
  @ApiProperty() qty: string;
  @ApiProperty() value: string;
}

export class ExpiringReport {
  @ApiProperty() total: number;
  @ApiProperty({ type: ValueTotals }) totals: ValueTotals;
  @ApiProperty({ type: [ExpiringRow] }) rows: ExpiringRow[];
}

export class BelowMinRow {
  @ApiProperty() warehouse: string;
  @ApiProperty() productId: string;
  @ApiProperty() sku: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ['PCS', 'KG'] }) unit: 'PCS' | 'KG';
  @ApiProperty() available: string;
  @ApiProperty() minQty: string;
  @ApiProperty() missing: string;
}

export class BelowMinReport {
  @ApiProperty() total: number;
  @ApiProperty({ type: [BelowMinRow] }) rows: BelowMinRow[];
}
