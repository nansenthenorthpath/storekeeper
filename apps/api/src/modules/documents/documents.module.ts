import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog';
import { LedgerModule } from '../ledger';
import { DocumentsController } from './controllers/documents.controller';
import { DocumentsService } from './services/documents.service';
import { PostingService } from './services/posting.service';

@Module({
  imports: [CatalogModule, LedgerModule],
  controllers: [DocumentsController],
  providers: [DocumentsService, PostingService],
})
export class DocumentsModule {}
