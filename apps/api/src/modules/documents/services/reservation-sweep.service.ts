import { Inject, Injectable, Logger } from '@nestjs/common';
import { CLOCK, Clock } from '../../../infra/clock/clock';
import { PrismaService } from '../../../infra/database/prisma.service';
import { LedgerService } from '../../ledger';
import { lockReservedDocument } from '../repositories/documents.repo';
import { PostingService } from './posting.service';

@Injectable()
export class ReservationSweepService {
  private readonly logger = new Logger(ReservationSweepService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly posting: PostingService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async releaseExpired(): Promise<number> {
    const now = this.clock.now();
    const due = await this.ledger.findReleasableReservations(this.prisma, now);
    let released = 0;
    for (const { documentId, warehouseId } of due) {
      try {
        released += await this.prisma.transaction(async (tx) => {
          if (!(await lockReservedDocument(tx, documentId))) return 0;
          const still = await this.ledger.findReleasableReservations(tx, now, documentId);
          if (!still.length) return 0;
          await this.posting.releaseLocked(tx, documentId, warehouseId);
          return 1;
        });
      } catch (error) {
        this.logger.error(`Could not release reservations of ${documentId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (released) this.logger.log(`Released ${released} reservation(s)`);
    return released;
  }
}
