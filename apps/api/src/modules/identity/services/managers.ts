import { Prisma } from '@prisma/client';

export function findManagers(db: Prisma.TransactionClient, only: { expiryEmails?: true } = {}): Promise<Array<{ id: string; email: string }>> {
  return db.user.findMany({ where: { role: 'MANAGER', ...only }, select: { id: true, email: true } });
}
