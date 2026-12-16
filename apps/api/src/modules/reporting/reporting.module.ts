import { Module } from '@nestjs/common';
import { ReportsController } from './controllers/reports.controller';
import { CheckpointService } from './services/checkpoint.service';
import { ReportsService } from './services/reports.service';

@Module({
  controllers: [ReportsController],
  providers: [ReportsService, CheckpointService],
  exports: [CheckpointService],
})
export class ReportingModule {}
