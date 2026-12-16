import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { ENV, Env } from '../../../config/env';
import type { ImportProcessor } from './import-processor';

const QUEUE = 'storekeeper-imports';

function connection(redisUrl: string) {
  const url = new URL(redisUrl);
  return { host: url.hostname, port: Number(url.port || 6379), username: url.username || undefined, password: url.password || undefined, maxRetriesPerRequest: null };
}

@Injectable()
export class ImportQueue implements OnModuleDestroy {
  private queue: Queue | null = null;

  constructor(@Inject(ENV) private readonly env: Env) {}

  async add(id: string): Promise<void> {
    if (!this.env.REDIS_URL) return;
    this.queue ??= new Queue(QUEUE, { connection: connection(this.env.REDIS_URL) });
    await this.queue.add('parse', { id }, { jobId: id, attempts: 3, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: 100, removeOnFail: 500 });
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue?.close();
  }
}

export function startImportWorker(redisUrl: string, processor: ImportProcessor): { close(): Promise<void> } {
  const worker = new Worker<{ id: string }>(QUEUE, (job) => processor.process(job.data.id), { connection: connection(redisUrl) });
  worker.on('error', () => undefined);
  return { close: () => worker.close() };
}
