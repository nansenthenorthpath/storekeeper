import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AllExceptionsFilter } from '../common/errors/all-exceptions.filter';
import { createValidationPipe } from '../common/validation';
import { loadEnv } from '../config/env';
import { SocketRealtime } from '../infra/realtime/realtime.module';
import { AppModule } from './app.module';

export function buildOpenApi(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('STOREKEEPER API')
    .setDescription('Multi-warehouse stock accounting with inventory counting')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  return SwaggerModule.createDocument(app, config);
}

export async function createApp(): Promise<INestApplication> {
  const env = loadEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(env), { logger: ['error', 'warn', 'log'] });
  app.useBodyParser('json', { limit: '5mb' });
  app.use(helmet({ contentSecurityPolicy: false }));
  app.enableCors({ origin: env.CORS_ORIGINS.split(',').map((o) => o.trim()) });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();
  SwaggerModule.setup('api/docs', app, buildOpenApi(app));
  app.get(SocketRealtime).attach();
  return app;
}
