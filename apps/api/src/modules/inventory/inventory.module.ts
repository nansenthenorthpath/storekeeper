import { Global, Module } from '@nestjs/common';
import { CountingCells } from '../../common/contracts/counting-cells';
import { CatalogModule } from '../catalog';
import { DocumentsModule } from '../documents';
import { LedgerModule } from '../ledger';
import { InventoryController } from './controllers/inventory.controller';
import { ActiveCountingCells } from './services/counting-cells';
import { InventoryService } from './services/inventory.service';

@Global()
@Module({
  imports: [CatalogModule, DocumentsModule, LedgerModule],
  controllers: [InventoryController],
  providers: [InventoryService, { provide: CountingCells, useClass: ActiveCountingCells }],
  exports: [CountingCells],
})
export class InventoryModule {}
