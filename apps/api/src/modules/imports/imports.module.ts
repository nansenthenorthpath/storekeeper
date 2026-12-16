import { Module, OnModuleInit } from '@nestjs/common';
import { canAccessWarehouse } from '../../common/access-scope';
import { Realtime } from '../../common/contracts/realtime';
import { PrismaService } from '../../infra/database/prisma.service';
import { CatalogModule } from '../catalog';
import { DocumentsModule } from '../documents';
import { ImportsController } from './controllers/imports.controller';
import { ImportProcessor } from './services/import-processor';
import { ImportQueue } from './services/import-queue';
import { ImportsService } from './services/imports.service';

@Module({
  imports: [CatalogModule, DocumentsModule],
  controllers: [ImportsController],
  providers: [ImportsService, ImportProcessor, ImportQueue],
  exports: [ImportProcessor],
})
export class ImportsModule implements OnModuleInit {
  constructor(
    private readonly realtime: Realtime,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    this.realtime.registerRoom('import', async (scope, id) => {
      const job = await this.prisma.importJob.findUnique({ where: { id }, select: { warehouseId: true } });
      return Boolean(job && canAccessWarehouse(scope, job.warehouseId));
    });
  }
}
