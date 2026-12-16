import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthGuard } from '../common/guards/auth.guard';
import { ConfigModule } from '../config/config.module';
import { Env } from '../config/env';
import { DatabaseModule } from '../infra/database/database.module';
import { RealtimeModule } from '../infra/realtime/realtime.module';
import { CatalogModule } from '../modules/catalog';
import { DocumentsModule } from '../modules/documents';
import { IdentityModule } from '../modules/identity';
import { InventoryModule } from '../modules/inventory';
import { LedgerModule } from '../modules/ledger';
import { ReconciliationModule } from '../modules/reconciliation';
import { ReportingModule } from '../modules/reporting';
import { HealthController } from './health.controller';

@Module({})
export class AppModule {
  static register(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.register(env),
        DatabaseModule,
        RealtimeModule,
        JwtModule.register({ global: true, secret: env.JWT_SECRET, signOptions: { expiresIn: env.JWT_EXPIRES_IN as never } }),
        ThrottlerModule.forRoot([{ ttl: 60_000, limit: env.LOGIN_RATE_LIMIT }]),
        IdentityModule,
        CatalogModule,
        LedgerModule,
        DocumentsModule,
        InventoryModule,
        ReportingModule,
        ReconciliationModule,
      ],
      controllers: [HealthController],
      providers: [{ provide: APP_GUARD, useClass: AuthGuard }],
    };
  }
}
