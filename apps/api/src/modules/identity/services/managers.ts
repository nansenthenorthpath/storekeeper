import { Prisma } from '@prisma/client';

export function findManagers(db: Prisma.TransactionClient): Promise<Array<{ id: string; email: string }>> {
  return db.user.findMany({ where: { role: 'MANAGER' }, select: { id: true, email: true } });
}
