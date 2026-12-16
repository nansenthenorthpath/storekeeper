import { Module } from '@nestjs/common';
import { StockController } from './controllers/stock.controller';
import { LedgerService } from './services/ledger.service';
import { StockService } from './services/stock.service';

@Module({
  controllers: [StockController],
  providers: [LedgerService, StockService],
  exports: [LedgerService],
})
export class LedgerModule {}
