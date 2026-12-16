import { Injectable } from '@nestjs/common';
import { CountingCells } from '../../../common/contracts/counting-cells';
import { PrismaService } from '../../../infra/database/prisma.service';

@Injectable()
export class ActiveCountingCells extends CountingCells {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async maskedCellIds(): Promise<ReadonlySet<string>> {
    const rows = await this.prisma.inventoryCell.findMany({ where: { active: true }, select: { cellId: true } });
    return new Set(rows.map((r) => r.cellId));
  }
}
