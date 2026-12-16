import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog';
import { LedgerModule } from '../ledger';
import { DocumentsController } from './controllers/documents.controller';
import { AdjustmentsService } from './services/adjustments.service';
import { DocumentsService } from './services/documents.service';
import { PostingService } from './services/posting.service';
import { ReservationSweepService } from './services/reservation-sweep.service';
import { TransfersService } from './services/transfers.service';

@Module({
  imports: [CatalogModule, LedgerModule],
  controllers: [DocumentsController],
  providers: [DocumentsService, PostingService, TransfersService, ReservationSweepService, AdjustmentsService],
  exports: [DocumentsService, ReservationSweepService, AdjustmentsService],
})
export class DocumentsModule {}
