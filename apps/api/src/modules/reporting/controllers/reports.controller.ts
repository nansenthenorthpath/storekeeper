import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../../common/decorators';
import { BelowMinReport, ExpiringReport, ReportQuery, StockAtReport, TurnoverReport } from '../dto/reports.dto';
import { toCsv } from '../services/csv';
import { ReportsService } from '../services/reports.service';

@ApiTags('reports')
@ApiBearerAuth()
@Roles('MANAGER')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('stock-at')
  @ApiOkResponse({ type: StockAtReport })
  stockAt(@Query() query: ReportQuery) {
    return this.reports.stockAt(query);
  }

  @Get('turnover')
  @ApiOkResponse({ type: TurnoverReport })
  turnover(@Query() query: ReportQuery) {
    return this.reports.turnover(query);
  }

  @Get('expiring')
  @ApiOkResponse({ type: ExpiringReport })
  expiring(@Query() query: ReportQuery) {
    return this.reports.expiring(query);
  }

  @Get('below-min')
  @ApiOkResponse({ type: BelowMinReport })
  belowMin(@Query() query: ReportQuery) {
    return this.reports.belowMin(query);
  }

  @Get('stock-at/csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @ApiProduces('text/csv')
  async stockAtCsv(@Query() query: ReportQuery): Promise<string> {
    return toCsv((await this.reports.stockAt(query, true)).rows);
  }

  @Get('turnover/csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @ApiProduces('text/csv')
  async turnoverCsv(@Query() query: ReportQuery): Promise<string> {
    return toCsv((await this.reports.turnover(query, true)).rows);
  }

  @Get('expiring/csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @ApiProduces('text/csv')
  async expiringCsv(@Query() query: ReportQuery): Promise<string> {
    return toCsv((await this.reports.expiring(query, true)).rows);
  }

  @Get('below-min/csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @ApiProduces('text/csv')
  async belowMinCsv(@Query() query: ReportQuery): Promise<string> {
    return toCsv((await this.reports.belowMin(query, true)).rows);
  }
}
