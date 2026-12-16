import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './app/worker.module';
import { loadEnv } from './config/env';
import { startScheduler } from './infra/queue/scheduler';
import { ReservationSweepService } from './modules/documents';
import { CheckpointService } from './modules/reporting';
import { OutboxRelay } from './infra/outbox';
import { ExpiryDigestService } from './modules/notifications';
import { ImportProcessor, startImportWorker } from './modules/imports';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  if (!env.REDIS_URL) throw new Error('Invalid configuration: REDIS_URL is required by the worker');
  const app = await NestFactory.createApplicationContext(WorkerModule.register(env));
  const sweep = app.get(ReservationSweepService);
  const scheduler = await startScheduler(
    { redisUrl: env.REDIS_URL, queue: 'storekeeper', job: 'release-reservations', everyMs: 60_000 },
    () => sweep.releaseExpired(),
  );
  const checkpoints = app.get(CheckpointService);
  const reports = await startScheduler(
    { redisUrl: env.REDIS_URL, queue: 'storekeeper-reports', job: 'build-checkpoints', everyMs: 3_600_000 },
    () => checkpoints.buildClosed(),
  );
  const digest = app.get(ExpiryDigestService);
  const emails = await startScheduler(
    { redisUrl: env.REDIS_URL, queue: 'storekeeper-emails', job: 'expiry-digest', everyMs: env.DIGEST_EVERY_MS },
    () => digest.run(new Date()),
  );
  const imports = startImportWorker(env.REDIS_URL, app.get(ImportProcessor));
  const relay = app.get(OutboxRelay);
  relay.start(500);
  new Logger('worker').log('Worker started: releasing expired reservations every minute');
  const stop = async () => {
    await scheduler.close();
    await reports.close();
    await emails.close();
    await relay.stop();
    await imports.close();
    await app.close();
    process.exit(0);
  };
  process.once('SIGTERM', () => void stop());
  process.once('SIGINT', () => void stop());
}

bootstrap().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
