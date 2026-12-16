import { DynamicModule, Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module';
import { Env } from '../config/env';
import { DatabaseModule } from '../infra/database/database.module';
import { DocumentsModule } from '../modules/documents';
import { ReportingModule } from '../modules/reporting';
import { OutboxModule } from '../infra/outbox';
import { RedisRealtimeModule } from '../infra/realtime/redis-realtime';
import { NotificationsModule } from '../modules/notifications';
import { ImportsModule } from '../modules/imports';

@Module({})
export class WorkerModule {
  static register(env: Env): DynamicModule {
    return { module: WorkerModule, imports: [ConfigModule.register(env), DatabaseModule, DocumentsModule, ReportingModule, RedisRealtimeModule, OutboxModule, NotificationsModule, ImportsModule] };
  }
}
