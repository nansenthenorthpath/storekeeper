import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class WarehouseView {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty() address: string;
  @ApiProperty() timeZone: string;
}

export class WarehouseOption {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
}

export class CreateWarehouseDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(120) name: string;
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(300) address: string;
  @ApiProperty({ example: 'Europe/Kyiv' }) @IsString() timeZone: string;
}

export class UpdateWarehouseDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(120) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(300) address?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() timeZone?: string;
}

export class CellView {
  @ApiProperty() id: string;
  @ApiProperty() warehouseId: string;
  @ApiProperty() code: string;
  @ApiProperty() zone: string;
  @ApiProperty({ enum: ['STORAGE', 'TRANSIT'] }) kind: 'STORAGE' | 'TRANSIT';
  @ApiProperty() isBlocked: boolean;
}

const CELL_CODE = /^[A-Z0-9][A-Z0-9-]{0,31}$/;

export class CreateCellDto {
  @ApiProperty({ example: 'A-01-03' }) @Transform(({ value }) => String(value).trim().toUpperCase()) @Matches(CELL_CODE) code: string;
  @ApiProperty({ example: 'A' }) @IsString() @MinLength(1) @MaxLength(40) zone: string;
}

export class UpdateCellDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(40) zone?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isBlocked?: boolean;
}

export class ProductView {
  @ApiProperty() id: string;
  @ApiProperty() sku: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ['PCS', 'KG'] }) unit: 'PCS' | 'KG';
  @ApiProperty() isBatch: boolean;
  @ApiProperty({ type: [String] }) barcodes: string[];
}

const BARCODE = /^[0-9A-Za-z-]{4,64}$/;

export class CreateProductDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(64) sku: string;
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(200) name: string;
  @ApiProperty({ enum: ['PCS', 'KG'] }) @IsIn(['PCS', 'KG']) unit: 'PCS' | 'KG';
  @ApiProperty() @IsBoolean() isBatch: boolean;
  @ApiProperty({ type: [String] }) @IsArray() @ArrayUnique() @Matches(BARCODE, { each: true }) barcodes: string[];
}

export class UpdateProductDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(200) name?: string;
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @Matches(BARCODE, { each: true })
  barcodes?: string[];
}

export class ProductQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class SupplierView {
  @ApiProperty() id: string;
  @ApiProperty() code: string;
  @ApiProperty() name: string;
}

export class CreateSupplierDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(40) code: string;
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(200) name: string;
}
