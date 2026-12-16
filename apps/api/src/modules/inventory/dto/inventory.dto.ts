import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsOptional, IsString, IsUUID, Matches, MaxLength, ValidateNested } from 'class-validator';

export class StartInventoryDto {
  @ApiProperty() @IsUUID() warehouseId: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsString({ each: true }) zones?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsUUID('all', { each: true }) cellIds?: string[];
}

export class CountLineInput {
  @ApiProperty() @IsUUID() productId: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) lotNumber?: string;
  @ApiProperty({ example: '7' }) @Matches(/^\d{1,11}(\.\d{1,3})?$/) counted: string;
}

export class SubmitCountDto {
  @ApiProperty({ type: [CountLineInput] }) @IsArray() @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => CountLineInput)
  lines: CountLineInput[];
}

export class ChooseAttemptDto {
  @ApiProperty() @IsUUID() attemptId: string;
}

export class CostResolutionInput {
  @ApiProperty() @IsUUID() lineId: string;
  @ApiProperty({ example: '2.50' }) @Matches(/^\d{1,12}(\.\d{1,2})?$/) unitCost: string;
  @ApiPropertyOptional({ example: '2027-03-01' }) @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) expiresOn?: string;
}

export class CompleteInventoryDto {
  @ApiProperty({ type: [CostResolutionInput] }) @IsArray() @ValidateNested({ each: true }) @Type(() => CostResolutionInput)
  resolutions: CostResolutionInput[];
}

export class InventoryCellView {
  @ApiProperty() cellId: string;
  @ApiProperty() code: string;
  @ApiProperty() zone: string;
  @ApiProperty({ enum: ['PENDING', 'COUNTED', 'EXCLUDED'] }) status: 'PENDING' | 'COUNTED' | 'EXCLUDED';
  @ApiProperty({ type: String, nullable: true }) counterName: string | null;
  @ApiProperty() mine: boolean;
  @ApiProperty() countedByMe: boolean;
  @ApiProperty() held: boolean;
}

export class InventorySummary {
  @ApiProperty() id: string;
  @ApiProperty() warehouseId: string;
  @ApiProperty() warehouseName: string;
  @ApiProperty({ enum: ['ACTIVE', 'COMPLETED', 'CANCELLED'] }) status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  @ApiProperty() createdAt: string;
  @ApiProperty() createdByName: string;
  @ApiProperty() totalCells: number;
  @ApiProperty() countedCells: number;
  @ApiProperty({ type: String, nullable: true }) adjustmentDocumentId: string | null;
}

export class InventoryView extends InventorySummary {
  @ApiProperty({ type: [InventoryCellView] }) cells: InventoryCellView[];
}

export class ClaimView {
  @ApiProperty() cellId: string;
  @ApiProperty() code: string;
}

export class AcceptedView {
  @ApiProperty() accepted: boolean;
}

export class AttemptView {
  @ApiProperty() id: string;
  @ApiProperty() counterName: string;
  @ApiProperty() submittedAt: string;
  @ApiProperty() chosen: boolean;
}

export class ReviewCellView {
  @ApiProperty() cellId: string;
  @ApiProperty() code: string;
  @ApiProperty({ type: [AttemptView] }) attempts: AttemptView[];
}

export class DifferenceRow {
  @ApiProperty() lineId: string;
  @ApiProperty() cellId: string;
  @ApiProperty() cellCode: string;
  @ApiProperty() productId: string;
  @ApiProperty() sku: string;
  @ApiProperty() productName: string;
  @ApiProperty({ enum: ['PCS', 'KG'] }) unit: 'PCS' | 'KG';
  @ApiProperty() isBatch: boolean;
  @ApiProperty({ type: String, nullable: true }) lotNumber: string | null;
  @ApiProperty() book: string;
  @ApiProperty() counted: string;
  @ApiProperty() diff: string;
  @ApiProperty({ type: String, nullable: true }) amount: string | null;
  @ApiProperty() needsCost: boolean;
  @ApiProperty() short: boolean;
}

export class DifferencesView {
  @ApiProperty({ type: [DifferenceRow] }) rows: DifferenceRow[];
  @ApiProperty({ type: [ReviewCellView] }) cells: ReviewCellView[];
  @ApiProperty() shortage: string;
  @ApiProperty() surplus: string;
}
