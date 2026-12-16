import { Injectable } from '@nestjs/common';
import type { AccessScope } from '../../../common/access-scope';
import type { AccessScopeResolver } from '../../../common/contracts/access-scope-resolver';
import { PrismaService } from '../../../infra/database/prisma.service';

@Injectable()
export class PrismaAccessScopeResolver implements AccessScopeResolver {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(userId: string): Promise<AccessScope | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, assignments: { select: { warehouseId: true } } },
    });
    if (!user) return null;
    return {
      userId: user.id,
      role: user.role,
      warehouseIds: user.role === 'STOREKEEPER' ? user.assignments.map((a) => a.warehouseId) : 'ALL',
    };
  }
}
