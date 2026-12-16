import { Global, Inject, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Redis } from 'ioredis';
import { Server } from 'socket.io';
import { ENV, Env } from '../../config/env';
import { ROOMS_CHANNEL } from './redis-realtime';
import { ACCESS_SCOPE_RESOLVER, AccessScopeResolver } from '../../common/contracts/access-scope-resolver';
import { Realtime, RoomAuthorizer } from '../../common/contracts/realtime';

@Injectable()
export class SocketRealtime extends Realtime implements OnModuleDestroy {
  private readonly authorizers = new Map<string, RoomAuthorizer>();
  private server: Server | null = null;
  private subscriber: Redis | null = null;

  constructor(
    private readonly host: HttpAdapterHost,
    private readonly jwt: JwtService,
    @Inject(ACCESS_SCOPE_RESOLVER) private readonly resolver: AccessScopeResolver,
    @Inject(ENV) private readonly env: Env,
  ) {
    super();
  }

  attach(): void {
    if (this.env.REDIS_URL) {
      this.subscriber = new Redis(this.env.REDIS_URL);
      this.subscriber.on('error', () => undefined);
      void this.subscriber.subscribe(ROOMS_CHANNEL);
      this.subscriber.on('message', (_channel, room) => this.changed(room));
    }
    this.server = new Server(this.host.httpAdapter.getHttpServer(), { serveClient: false });
    const userOf = async (token: unknown): Promise<string | null> => {
      try {
        return (await this.jwt.verifyAsync<{ sub: string }>(String(token))).sub;
      } catch {
        return null;
      }
    };
    this.server.use(async (socket, next) => {
      const userId = await userOf(socket.handshake.auth.token);
      if (!userId || !(await this.resolver.resolve(userId))) return next(new Error('UNAUTHORIZED'));
      socket.data.userId = userId;
      next();
    });
    this.server.on('connection', (socket) => {
      socket.on('join', async (room: unknown, reply: unknown) => {
        const [prefix, id] = String(room).split(':');
        const authorizer = this.authorizers.get(prefix ?? '');
        const scope = await this.resolver.resolve(socket.data.userId as string);
        const allowed = Boolean(authorizer && id && scope && (await authorizer(scope, id).catch(() => false)));
        if (allowed) await socket.join(String(room));
        if (typeof reply === 'function') (reply as (ok: boolean) => void)(allowed);
      });
      socket.on('leave', (room: unknown) => void socket.leave(String(room)));
    });
  }

  registerRoom(prefix: string, authorizer: RoomAuthorizer): void {
    this.authorizers.set(prefix, authorizer);
  }

  changed(room: string): void {
    this.server?.to(room).emit('changed', { room });
  }

  onModuleDestroy(): void {
    this.server?.disconnectSockets(true);
    this.subscriber?.disconnect();
  }
}

@Global()
@Module({
  providers: [SocketRealtime, { provide: Realtime, useExisting: SocketRealtime }],
  exports: [Realtime, SocketRealtime],
})
export class RealtimeModule {}
