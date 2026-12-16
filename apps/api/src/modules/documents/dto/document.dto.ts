import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MONEY_PATTERN, QTY_PATTERN } from '../../../common/decimal';

export const CREATABLE_TYPES = ['RECEIPT', 'SHIPMENT', 'CELL_MOVE', 'TRANSFER', 'WRITE_OFF'] as const;
const TYPES = ['RECEIPT', 'SHIPMENT', 'CELL_MOVE', 'TRANSFER', 'WRITE_OFF', 'ADJUSTMENT', 'DISCREPANCY'] as const;
const STATUSES = ['DRAFT', 'RESERVED', 'PENDING_APPROVAL', 'IN_TRANSIT', 'POSTED', 'CANCELLED'] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class DocumentLineInput {
  @ApiProperty() @IsUUID() productId: string;
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUUID() cellId?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUUID() targetCellId?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUUID() lotId?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(64) lotNumber?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, example: '2027-03-01' }) @IsOptional() @Matches(DATE) expiresOn?: string | null;
  @ApiProperty({ example: '10', description: 'Decimal string, up to 3 fraction digits' }) @Matches(QTY_PATTERN) qty: string;
  @ApiProperty({ example: '12.50', description: 'Unit price in UAH' }) @Matches(MONEY_PATTERN) price: string;
}

export class CreateDocumentDto {
  @ApiProperty({ enum: CREATABLE_TYPES }) @IsIn(CREATABLE_TYPES) type: (typeof CREATABLE_TYPES)[number];
  @ApiProperty() @IsUUID() warehouseId: string;
  @ApiPropertyOptional({ description: 'Required for a transfer' }) @IsOptional() @IsUUID() targetWarehouseId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) comment?: string;
  @ApiPropertyOptional({ description: 'Required for a write-off' }) @IsOptional() @IsString() @MaxLength(1000) reason?: string;
  @ApiProperty({ type: [DocumentLineInput] })
  @IsArray()
  @ArrayMaxSize(10_000)
  @ValidateNested({ each: true })
  @Type(() => DocumentLineInput)
  lines: DocumentLineInput[];
}

export class UpdateDocumentDto {
  @ApiProperty() @IsInt() version: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) comment?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) reason?: string;
  @ApiPropertyOptional({ type: [DocumentLineInput] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10_000)
  @ValidateNested({ each: true })
  @Type(() => DocumentLineInput)
  lines?: DocumentLineInput[];
}

export class RejectDocumentDto {
  @ApiProperty() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @IsNotEmpty() @MaxLength(1000) note: string;
}

export class ReverseDocumentDto {
  @ApiProperty() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @IsNotEmpty() @MaxLength(1000) reason: string;
}

export class ReceivedLotInput {
  @ApiProperty() @IsUUID() lotId: string;
  @ApiPropertyOptional({ description: 'Required when qty is above zero' }) @IsOptional() @IsUUID() cellId?: string;
  @ApiProperty({ example: '8', description: 'Quantity that actually arrived' }) @Matches(QTY_PATTERN) qty: string;
}

export class ReceiveTransferDto {
  @ApiProperty({ type: [ReceivedLotInput] })
  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => ReceivedLotInput)
  lines: ReceivedLotInput[];
}

export class DocumentQuery {
  @ApiPropertyOptional() @IsOptional() @IsUUID() warehouseId?: string;
  @ApiPropertyOptional({ enum: TYPES }) @IsOptional() @IsIn(TYPES) type?: (typeof TYPES)[number];
  @ApiPropertyOptional({ enum: STATUSES }) @IsOptional() @IsIn(STATUSES) status?: (typeof STATUSES)[number];
  @ApiPropertyOptional({ example: '2026-01-01' }) @IsOptional() @Matches(DATE) from?: string;
  @ApiPropertyOptional({ example: '2026-12-31' }) @IsOptional() @Matches(DATE) to?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) cursor?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class AllocationView {
  @ApiProperty() cellId: string;
  @ApiProperty() cellCode: string;
  @ApiProperty() lotId: string;
  @ApiProperty() lotNumber: string;
  @ApiProperty({ type: String, nullable: true }) expiresOn: string | null;
  @ApiProperty() qty: string;
  @ApiProperty() auto: boolean;
}

export class DocumentLineView {
  @ApiProperty() id: string;
  @ApiProperty() position: number;
  @ApiProperty() productId: string;
  @ApiProperty() sku: string;
  @ApiProperty() productName: string;
  @ApiProperty({ enum: ['PCS', 'KG'] }) unit: 'PCS' | 'KG';
  @ApiProperty() isBatch: boolean;
  @ApiProperty({ type: String, nullable: true }) cellId: string | null;
  @ApiProperty({ type: String, nullable: true }) cellCode: string | null;
  @ApiProperty({ type: String, nullable: true }) targetCellId: string | null;
  @ApiProperty({ type: String, nullable: true }) targetCellCode: string | null;
  @ApiProperty({ type: String, nullable: true }) lotId: string | null;
  @ApiProperty({ type: String, nullable: true }) lotNumber: string | null;
  @ApiProperty({ type: String, nullable: true }) expiresOn: string | null;
  @ApiProperty() qty: string;
  @ApiProperty() price: string;
  @ApiProperty({ type: [AllocationView] }) allocations: AllocationView[];
}

export class DocumentSummary {
  @ApiProperty() id: string;
  @ApiProperty({ enum: TYPES }) type: (typeof TYPES)[number];
  @ApiProperty({ enum: STATUSES }) status: (typeof STATUSES)[number];
  @ApiProperty() warehouseId: string;
  @ApiProperty({ type: String, nullable: true }) targetWarehouseId: string | null;
  @ApiProperty() warehouseName: string;
  @ApiProperty({ type: String, nullable: true }) targetWarehouseName: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'The transfer a discrepancy act belongs to' }) parentId: string | null;
  @ApiProperty({ type: String, nullable: true }) shippedAt: string | null;
  @ApiProperty({ type: String, nullable: true }) shippedByName: string | null;
  @ApiProperty({ type: String, nullable: true }) receivedByName: string | null;
  @ApiProperty() number: number;
  @ApiProperty() displayNumber: string;
  @ApiProperty() date: string;
  @ApiProperty() authorId: string;
  @ApiProperty() authorName: string;
  @ApiProperty({ type: String, nullable: true }) comment: string | null;
  @ApiProperty({ type: String, nullable: true }) reason: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Why a manager sent the document back to draft' }) reviewNote: string | null;
  @ApiProperty({ type: String, nullable: true }) approvedByName: string | null;
  @ApiProperty({ type: String, nullable: true }) approvedAt: string | null;
  @ApiProperty({ type: String, nullable: true }) cancelReason: string | null;
  @ApiProperty({ type: String, nullable: true }) cancelledByName: string | null;
  @ApiProperty({ type: String, nullable: true }) cancelledAt: string | null;
  @ApiProperty() version: number;
  @ApiProperty() createdAt: string;
  @ApiProperty({ type: String, nullable: true }) postedAt: string | null;
  @ApiProperty() lineCount: number;
}

export class DiscrepancyLineView {
  @ApiProperty() productId: string;
  @ApiProperty() sku: string;
  @ApiProperty() productName: string;
  @ApiProperty({ enum: ['PCS', 'KG'] }) unit: 'PCS' | 'KG';
  @ApiProperty() lotId: string;
  @ApiProperty() lotNumber: string;
  @ApiProperty() qty: string;
}

export class DiscrepancyView {
  @ApiProperty() id: string;
  @ApiProperty() displayNumber: string;
  @ApiProperty({ type: [DiscrepancyLineView] }) lines: DiscrepancyLineView[];
}

export class DocumentView extends DocumentSummary {
  @ApiProperty({ type: DiscrepancyView, nullable: true }) discrepancy: DiscrepancyView | null;
  @ApiProperty({ type: String, nullable: true, description: 'When the reservation ends by itself' }) reservedUntil: string | null;
  @ApiProperty({ type: [DocumentLineView] }) lines: DocumentLineView[];
}

export class DocumentPage {
  @ApiProperty({ type: [DocumentSummary] }) items: DocumentSummary[];
  @ApiProperty({ type: String, nullable: true }) nextCursor: string | null;
}
