import { DynamicModule, Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module';
import { Env } from '../config/env';
import { DatabaseModule } from '../infra/database/database.module';
import { DocumentsModule } from '../modules/documents';
import { ReportingModule } from '../modules/reporting';

@Module({})
export class WorkerModule {
  static register(env: Env): DynamicModule {
    return { module: WorkerModule, imports: [ConfigModule.register(env), DatabaseModule, DocumentsModule, ReportingModule] };
  }
}
