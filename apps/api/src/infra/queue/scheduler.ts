import { Logger } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';

export interface SchedulerOptions {
  redisUrl: string;
  queue: string;
  job: string;
  everyMs: number;
}

export interface Scheduler {
  queue: Queue;
  close(): Promise<void>;
}

export async function startScheduler(options: SchedulerOptions, handler: () => Promise<unknown>): Promise<Scheduler> {
  const url = new URL(options.redisUrl);
  const connection = {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password || undefined,
    maxRetriesPerRequest: null,
  };
  const logger = new Logger(`scheduler:${options.job}`);
  const queue = new Queue(options.queue, { connection });
  await queue.upsertJobScheduler(options.job, { every: options.everyMs }, { name: options.job, opts: { removeOnComplete: 50, removeOnFail: 200 } });
  const worker = new Worker(
    options.queue,
    async () => {
      await handler();
    },
    { connection },
  );
  worker.on('error', (error) => logger.error(error.message));
  worker.on('failed', (_job, error) => logger.error(error.message));
  await worker.waitUntilReady();
  return {
    queue,
    close: async () => {
      await worker.close();
      await queue.close();
    },
  };
}
