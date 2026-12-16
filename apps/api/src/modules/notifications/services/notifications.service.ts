import { Injectable, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AccessScope, warehouseFilter } from '../../../common/access-scope';
import { Realtime } from '../../../common/contracts/realtime';
import { notFound } from '../../../common/errors/app-error';
import { PrismaService } from '../../../infra/database/prisma.service';
import { OutboxEventRecord, OutboxRelay } from '../../../infra/outbox';
import { findManagers } from '../../identity';
import { findExpiringLots } from '../../ledger';
import type { NotificationPage, NotificationQuery } from '../dto/notifications.dto';

@Injectable()
export class NotificationsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly relay: OutboxRelay,
    private readonly realtime: Realtime,
  ) {}

  onModuleInit(): void {
    this.realtime.registerRoom('user', async (scope, id) => scope.userId === id);
    this.relay.register('stock.below_min', (tx, event) => this.lowStock(tx, event));
  }

  private async lowStock(tx: Prisma.TransactionClient, event: OutboxEventRecord): Promise<string[]> {
    const { warehouseId, productId } = event.payload as { warehouseId: string; productId: string };
    const managers = await findManagers(tx);
    await tx.notification.createMany({
      data: managers.map((m) => ({ userId: m.id, kind: 'LOW_STOCK', warehouseId, productId, outboxId: event.id })),
      skipDuplicates: true,
    });
    return managers.map((m) => `user:${m.id}`);
  }

  async list(scope: AccessScope, query: NotificationQuery): Promise<NotificationPage> {
    const where = { userId: scope.userId };
    const size = query.pageSize ?? 10;
    const [total, rows] = await Promise.all([
      this.prisma.notification.count({ where }),
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: ((query.page ?? 1) - 1) * size,
        take: size,
        include: { warehouse: { select: { name: true } }, product: { select: { sku: true, name: true } } },
      }),
    ]);
    return {
      total,
      items: rows.map((n) => ({
        id: n.id, kind: n.kind, warehouseId: n.warehouseId, warehouse: n.warehouse.name,
        productId: n.productId, sku: n.product.sku, productName: n.product.name,
        createdAt: n.createdAt.toISOString(), readAt: n.readAt?.toISOString() ?? null,
      })),
    };
  }

  async expiring(scope: AccessScope) {
    const ids = warehouseFilter(scope);
    const warehouses = await this.prisma.$queryRaw<Array<{ id: string; name: string; day: string }>>`
      SELECT id, name, to_char(now() AT TIME ZONE time_zone, 'YYYY-MM-DD') AS day FROM warehouses
      ${ids ? Prisma.sql`WHERE id = ANY(${ids}::uuid[])` : Prisma.empty}`;
    const perWarehouse = await Promise.all(
      warehouses.map(async (w) => (await findExpiringLots(this.prisma, w.id, w.day, 7)).map((lot) => ({ ...lot, warehouse: w.name }))),
    );
    return { items: perWarehouse.flat().sort((a, b) => a.expiresOn.localeCompare(b.expiresOn)).slice(0, 10) };
  }

  async unread(scope: AccessScope) {
    return { count: await this.prisma.notification.count({ where: { userId: scope.userId, readAt: null } }) };
  }

  async markRead(scope: AccessScope, id: string) {
    const { count } = await this.prisma.notification.updateMany({ where: { id, userId: scope.userId }, data: { readAt: new Date() } });
    if (!count) throw notFound('Notification');
    return this.unread(scope);
  }

  async markAllRead(scope: AccessScope) {
    await this.prisma.notification.updateMany({ where: { userId: scope.userId, readAt: null }, data: { readAt: new Date() } });
    return this.unread(scope);
  }
}
