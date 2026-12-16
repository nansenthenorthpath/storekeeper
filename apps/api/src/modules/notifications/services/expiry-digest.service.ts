import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infra/database/prisma.service';
import { MAILER, Mailer } from '../../../infra/mail';
import { findManagers } from '../../identity';
import { findExpiringLots } from '../../ledger';

const KIND = 'lots.expiring';

@Injectable()
export class ExpiryDigestService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(MAILER) private readonly mailer: Mailer,
  ) {}

  async run(now: Date): Promise<void> {
    const due = await this.prisma.$queryRaw<Array<{ id: string; name: string; day: string }>>`
      SELECT id, name, to_char(${now}::timestamptz AT TIME ZONE time_zone, 'YYYY-MM-DD') AS day
      FROM warehouses WHERE extract(hour FROM ${now}::timestamptz AT TIME ZONE time_zone) >= 8`;
    const failures: unknown[] = [];
    for (const warehouse of due) {
      await this.sendFor(warehouse).catch((error: unknown) => failures.push(error));
    }
    if (failures.length) throw new AggregateError(failures, `Expiry digest failed for ${failures.length} warehouse(s)`);
  }

  private async sendFor(warehouse: { id: string; name: string; day: string }): Promise<void> {
    await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${KIND}:${warehouse.id}`}))`;
        const localDate = new Date(`${warehouse.day}T00:00:00Z`);
        if (await tx.emailLog.count({ where: { kind: KIND, warehouseId: warehouse.id, localDate } })) return;
        const lots = await findExpiringLots(tx, warehouse.id, warehouse.day, 7);
        if (!lots.length) return;
        const known = await tx.lotExpiryAnnouncement.findMany({ where: { warehouseId: warehouse.id, lotId: { in: lots.map((l) => l.lotId) } } });
        const fresh = lots.filter((l) => !known.some((k) => k.lotId === l.lotId));
        if (!fresh.length) return;
        const managers = await findManagers(tx, { expiryEmails: true });
        if (!managers.length) return;
        await tx.emailLog.create({ data: { kind: KIND, warehouseId: warehouse.id, localDate } });
        await tx.lotExpiryAnnouncement.createMany({ data: fresh.map((l) => ({ warehouseId: warehouse.id, lotId: l.lotId })) });
        await this.mailer.send({
          to: managers.map((m) => m.email),
          subject: `${warehouse.name}: ${fresh.length} ${fresh.length === 1 ? 'lot expires' : 'lots expire'} within 7 days`,
          text: fresh.map((l) => `${l.expiresOn}  ${l.sku}  ${l.name}  lot ${l.lotNumber}  ${l.qty} ${l.unit.toLowerCase()}`).join('\n'),
        });
      },
      { timeout: 30_000 },
    );
  }
}
