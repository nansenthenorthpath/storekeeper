import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export class StockQuery {
  @ApiPropertyOptional() @IsOptional() @IsUUID() warehouseId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() productId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional({ enum: ['low', 'out'] }) @IsOptional() @IsIn(['low', 'out']) status?: 'low' | 'out';
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(1) @Max(200) pageSize?: number;
}

export class StockLotView {
  @ApiProperty() cellId: string;
  @ApiProperty() cellCode: string;
  @ApiProperty() lotId: string;
  @ApiProperty() number: string;
  @ApiProperty({ type: String, nullable: true }) expiresOn: string | null;
  @ApiProperty() unitCost: string;
  @ApiProperty() implicit: boolean;
  @ApiProperty() qty: string;
  @ApiProperty() reserved: string;
  @ApiProperty() available: string;
  @ApiProperty() cellBlocked: boolean;
  @ApiProperty() expired: boolean;
}

export class StockItemView {
  @ApiProperty() warehouseId: string;
  @ApiProperty() warehouseName: string;
  @ApiProperty() productId: string;
  @ApiProperty() sku: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ['PCS', 'KG'] }) unit: 'PCS' | 'KG';
  @ApiProperty() isBatch: boolean;
  @ApiProperty() onHand: string;
  @ApiProperty() reserved: string;
  @ApiProperty() available: string;
  @ApiProperty({ description: 'Available now: not reserved, not expired, not in a blocked cell' }) usable: string;
  @ApiProperty() blocked: string;
  @ApiProperty() expired: string;
  @ApiProperty() inTransit: string;
  @ApiProperty() minQty: string;
  @ApiProperty({ description: 'Kept by the ledger trigger; clients never recompute it' }) belowMin: boolean;
  @ApiProperty({ description: 'Time zone of the warehouse, for expiry display' }) timeZone: string;
  @ApiProperty({ type: [StockLotView] }) lots: StockLotView[];
}

export class StockPage {
  @ApiProperty({ type: [StockItemView] }) items: StockItemView[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() pageSize: number;
}
