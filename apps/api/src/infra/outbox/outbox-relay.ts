import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Realtime } from '../../common/contracts/realtime';
import { PrismaService } from '../database/prisma.service';

export interface OutboxEventRecord {
  id: bigint;
  type: string;
  payload: unknown;
}

export type EventHandler = (tx: Prisma.TransactionClient, event: OutboxEventRecord) => Promise<string[]>;

@Injectable()
export class OutboxRelay {
  private readonly handlers = new Map<string, EventHandler>();
  private readonly logger = new Logger(OutboxRelay.name);
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: Realtime,
  ) {}

  register(type: string, handler: EventHandler): void {
    this.handlers.set(type, handler);
  }

  async drain(): Promise<void> {
    for (;;) {
      const { count, rooms } = await this.prisma.$transaction(async (tx) => {
        const events = await tx.$queryRaw<OutboxEventRecord[]>`
          SELECT id, type, payload FROM outbox WHERE published_at IS NULL ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED`;
        const touched = new Set<string>();
        for (const event of events) {
          for (const room of (await this.handlers.get(event.type)?.(tx, event)) ?? []) touched.add(room);
        }
        if (events.length) {
          await tx.outboxEvent.updateMany({ where: { id: { in: events.map((e) => e.id) } }, data: { publishedAt: new Date() } });
        }
        return { count: events.length, rooms: touched };
      });
      rooms.forEach((room) => this.realtime.changed(room));
      if (count < 100) return;
    }
  }

  start(everyMs: number): void {
    const tick = () => {
      this.running = this.drain()
        .catch((error: unknown) => this.logger.error(error instanceof Error ? error.message : String(error)))
        .finally(() => {
          if (this.timer) this.timer = setTimeout(tick, everyMs);
        });
    };
    this.timer = setTimeout(tick, everyMs);
  }

  async stop(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.running;
  }
}
