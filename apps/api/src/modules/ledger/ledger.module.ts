import { Module } from '@nestjs/common';
import { StockController } from './controllers/stock.controller';
import { CountingService } from './services/counting.service';
import { LedgerService } from './services/ledger.service';
import { StockService } from './services/stock.service';

@Module({
  controllers: [StockController],
  providers: [LedgerService, CountingService, StockService],
  exports: [LedgerService, CountingService],
})
export class LedgerModule {}
