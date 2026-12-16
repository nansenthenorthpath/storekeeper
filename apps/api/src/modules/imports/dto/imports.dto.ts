import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

const ROW_STATUSES = ['MATCHED', 'UNMATCHED', 'INVALID'] as const;

export class UploadImportDto {
  @ApiProperty() @IsUUID() warehouseId: string;
  @ApiProperty({ type: 'string', format: 'binary' }) @IsOptional() file?: unknown;
}

export class ImportRowQuery {
  @ApiPropertyOptional({ enum: ROW_STATUSES }) @IsOptional() @IsIn(ROW_STATUSES) status?: (typeof ROW_STATUSES)[number];
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) pageSize?: number;
}

export class ImportListQuery {
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) pageSize?: number;
}

export class ImportSummary {
  @ApiProperty() id: string;
  @ApiProperty() warehouseId: string;
  @ApiProperty() warehouse: string;
  @ApiProperty() filename: string;
  @ApiProperty({ enum: ['UPLOADED', 'PARSING', 'READY', 'FAILED'] }) status: 'UPLOADED' | 'PARSING' | 'READY' | 'FAILED';
  @ApiProperty() createdAt: string;
  @ApiProperty({ type: String, nullable: true }) documentId: string | null;
}

export class ImportListPage {
  @ApiProperty() total: number;
  @ApiProperty({ type: [ImportSummary] }) items: ImportSummary[];
}

export class MapRowDto {
  @ApiProperty() @IsUUID() productId: string;
}

export class CreateRowProductDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(255) name: string;
  @ApiProperty({ enum: ['PCS', 'KG'] }) @IsIn(['PCS', 'KG']) unit: 'PCS' | 'KG';
  @ApiProperty() @IsBoolean() isBatch: boolean;
}

export class ImportView {
  @ApiProperty() id: string;
  @ApiProperty() warehouseId: string;
  @ApiProperty() filename: string;
  @ApiProperty({ enum: ['UPLOADED', 'PARSING', 'READY', 'FAILED'] }) status: 'UPLOADED' | 'PARSING' | 'READY' | 'FAILED';
  @ApiProperty() totalRows: number;
  @ApiProperty() processedRows: number;
  @ApiProperty() matched: number;
  @ApiProperty() unmatched: number;
  @ApiProperty() invalid: number;
  @ApiProperty({ type: String, nullable: true }) error: string | null;
  @ApiProperty({ type: String, nullable: true }) documentId: string | null;
}

export class ImportRowView {
  @ApiProperty() rowNumber: number;
  @ApiProperty() sku: string;
  @ApiProperty() barcode: string;
  @ApiProperty() name: string;
  @ApiProperty() qty: string;
  @ApiProperty() price: string;
  @ApiProperty() lotNumber: string;
  @ApiProperty() expiresOn: string;
  @ApiProperty({ enum: ROW_STATUSES }) status: (typeof ROW_STATUSES)[number];
  @ApiProperty({ type: String, nullable: true }) reason: string | null;
}

export class ImportRowPage {
  @ApiProperty() total: number;
  @ApiProperty({ type: [ImportRowView] }) items: ImportRowView[];
}

export class CreateImportDraftDto {
  @ApiProperty({ description: 'Cell the goods are received into; editable per line in the draft' }) @IsUUID() cellId: string;
}

export class ImportDraftView {
  @ApiProperty() documentId: string;
}
