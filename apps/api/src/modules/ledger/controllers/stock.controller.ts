import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '../../../common/access-scope';
import { Scope } from '../../../common/decorators';
import { StockPage, StockQuery } from '../dto/stock.dto';
import { StockService } from '../services/stock.service';

@ApiTags('stock')
@ApiBearerAuth()
@Controller('stock')
export class StockController {
  constructor(private readonly stock: StockService) {}

  @Get()
  @ApiOkResponse({ type: StockPage })
  list(@Scope() scope: AccessScope, @Query() query: StockQuery): Promise<StockPage> {
    return this.stock.list(scope, query);
  }
}
