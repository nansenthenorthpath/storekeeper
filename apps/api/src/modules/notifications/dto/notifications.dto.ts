import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class NotificationQuery {
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) pageSize?: number;
}

export class NotificationView {
  @ApiProperty() id: string;
  @ApiProperty() kind: string;
  @ApiProperty() warehouseId: string;
  @ApiProperty() warehouse: string;
  @ApiProperty() productId: string;
  @ApiProperty() sku: string;
  @ApiProperty() productName: string;
  @ApiProperty() createdAt: string;
  @ApiProperty({ type: String, nullable: true }) readAt: string | null;
}

export class NotificationPage {
  @ApiProperty() total: number;
  @ApiProperty({ type: [NotificationView] }) items: NotificationView[];
}

export class ExpiringLotView {
  @ApiProperty() warehouse: string;
  @ApiProperty() lotId: string;
  @ApiProperty() sku: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ['PCS', 'KG'] }) unit: 'PCS' | 'KG';
  @ApiProperty() lotNumber: string;
  @ApiProperty() expiresOn: string;
  @ApiProperty() qty: string;
}

export class ExpiringLotsView {
  @ApiProperty({ type: [ExpiringLotView] }) items: ExpiringLotView[];
}

export class UnreadView {
  @ApiProperty() count: number;
}
