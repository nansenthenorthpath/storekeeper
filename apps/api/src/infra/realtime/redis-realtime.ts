import { Global, Inject, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { Realtime } from '../../common/contracts/realtime';
import { ENV, Env } from '../../config/env';

export const ROOMS_CHANNEL = 'storekeeper:rooms';

@Injectable()
export class RedisRealtime extends Realtime implements OnModuleDestroy {
  private readonly client: Redis;

  constructor(@Inject(ENV) env: Env) {
    super();
    this.client = new Redis(env.REDIS_URL!);
    this.client.on('error', () => undefined);
  }

  registerRoom(): void {}

  changed(room: string): void {
    void this.client.publish(ROOMS_CHANNEL, room).catch(() => undefined);
  }

  onModuleDestroy(): void {
    this.client.disconnect();
  }
}

@Global()
@Module({
  providers: [{ provide: Realtime, useClass: RedisRealtime }],
  exports: [Realtime],
})
export class RedisRealtimeModule {}
