import { Injectable } from '@nestjs/common';
import { hash } from 'argon2';
import { badRequest, notFound } from '../../../common/errors/app-error';
import { PrismaService } from '../../../infra/database/prisma.service';
import { UserProfile } from '../dto/auth.dto';
import { CreateUserDto, UpdateUserDto } from '../dto/user.dto';

type UserRow = { id: string; email: string; name: string; role: UserProfile['role']; assignments: { warehouseId: string }[] };

export const toProfile = (user: UserRow): UserProfile => ({
  id: user.id,
  email: user.email,
  name: user.name,
  role: user.role,
  warehouseIds: user.assignments.map((a) => a.warehouseId),
});

const include = { assignments: { select: { warehouseId: true } } } as const;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<UserProfile[]> {
    const users = await this.prisma.user.findMany({ include, orderBy: { email: 'asc' } });
    return users.map(toProfile);
  }

  async create(dto: CreateUserDto): Promise<UserProfile> {
    this.checkAssignments(dto.role, dto.warehouseIds);
    const user = await this.prisma.user.create({
      data: {
        email: dto.email.toLowerCase(),
        name: dto.name,
        role: dto.role,
        passwordHash: await hash(dto.password),
        assignments: { create: dto.warehouseIds.map((warehouseId) => ({ warehouseId })) },
      },
      include,
    });
    return toProfile(user);
  }

  async update(id: string, dto: UpdateUserDto): Promise<UserProfile> {
    const current = await this.prisma.user.findUnique({ where: { id }, include });
    if (!current) throw notFound('User');
    const role = dto.role ?? current.role;
    const warehouseIds = dto.warehouseIds ?? current.assignments.map((a) => a.warehouseId);
    this.checkAssignments(role, warehouseIds);
    const user = await this.prisma.$transaction(async (tx) => {
      if (dto.warehouseIds) {
        await tx.warehouseAssignment.deleteMany({ where: { userId: id } });
        await tx.warehouseAssignment.createMany({ data: dto.warehouseIds.map((warehouseId) => ({ userId: id, warehouseId })) });
      }
      return tx.user.update({
        where: { id },
        data: { name: dto.name, role: dto.role, passwordHash: dto.password ? await hash(dto.password) : undefined },
        include,
      });
    });
    return toProfile(user);
  }

  private checkAssignments(role: string, warehouseIds: string[]): void {
    if (role === 'STOREKEEPER' && warehouseIds.length === 0) {
      throw badRequest('ASSIGNMENT_REQUIRED', 'A storekeeper must be assigned to at least one warehouse');
    }
  }
}
