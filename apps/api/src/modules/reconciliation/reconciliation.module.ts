import { Controller, Get, Module } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/decorators';
import { PrismaService } from '../../infra/database/prisma.service';

class BalanceDifference {
  @ApiProperty() cellId: string;
  @ApiProperty() productId: string;
  @ApiProperty() lotId: string;
  @ApiProperty() balance: string;
  @ApiProperty() movements: string;
}

class ReconciliationView {
  @ApiProperty({ type: [BalanceDifference] }) differences: BalanceDifference[];
}

@ApiTags('reconciliation')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('reconciliation')
export class ReconciliationController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOkResponse({ type: ReconciliationView })
  async run(): Promise<ReconciliationView> {
    const differences = await this.prisma.$queryRaw<BalanceDifference[]>`
      SELECT cell_id AS "cellId", product_id AS "productId", lot_id AS "lotId",
        trim_scale(coalesce(b.qty, 0))::text AS balance, trim_scale(coalesce(m.qty, 0))::text AS movements
      FROM (SELECT cell_id, product_id, lot_id, sum(qty) AS qty FROM stock_movements GROUP BY 1, 2, 3) m
      FULL JOIN stock_balances b USING (cell_id, product_id, lot_id)
      WHERE coalesce(m.qty, 0) <> coalesce(b.qty, 0)
      LIMIT 1000`;
    return { differences };
  }
}

@Module({ controllers: [ReconciliationController] })
export class ReconciliationModule {}
