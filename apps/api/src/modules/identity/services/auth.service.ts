import type { UserSettings } from '../dto/auth.dto';
import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { verify } from 'argon2';
import { AppError, forbidden, notFound } from '../../../common/errors/app-error';
import { ENV, Env } from '../../../config/env';
import { PrismaService } from '../../../infra/database/prisma.service';
import { DemoAccount, LoginResponse, UserProfile } from '../dto/auth.dto';
import { toProfile } from './users.service';

const DUMMY_HASH = '$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHRzb21lc2FsdA$Lr3mDJGHKoURJ4GdCFHTzM5Qq4z6pU8fJ3r3m0fYk3g';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async demoAccounts(): Promise<DemoAccount[]> {
    this.assertDemo();
    const users = await this.prisma.user.findMany({
      where: { email: { endsWith: `@${this.env.DEMO_EMAIL_DOMAIN}` } },
      include: { assignments: { include: { warehouse: { select: { name: true } } } } },
      orderBy: [{ role: 'desc' }, { email: 'asc' }],
    });
    return users.map((u) => ({
      email: u.email,
      name: u.name,
      role: u.role,
      warehouses: u.assignments.map((a) => a.warehouse.name).sort(),
    }));
  }

  async demoLogin(email: string): Promise<LoginResponse> {
    this.assertDemo();
    const address = email.toLowerCase();
    if (!address.endsWith(`@${this.env.DEMO_EMAIL_DOMAIN}`)) throw forbidden('NOT_A_DEMO_ACCOUNT', 'This account is not a demo account');
    const user = await this.prisma.user.findUnique({
      where: { email: address },
      include: { assignments: { select: { warehouseId: true } } },
    });
    if (!user) throw notFound('Demo account');
    return { accessToken: await this.jwt.signAsync({ sub: user.id }), user: toProfile(user) };
  }

  private assertDemo(): void {
    if (!this.env.DEMO_MODE) throw notFound('Demo mode');
  }

  async login(email: string, password: string): Promise<LoginResponse> {
    const user = await this.prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      include: { assignments: { select: { warehouseId: true } } },
    });
    const valid = await verify(user?.passwordHash ?? DUMMY_HASH, password).catch(() => false);
    if (!user || !valid) throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is wrong');
    return { accessToken: await this.jwt.signAsync({ sub: user.id }), user: toProfile(user) };
  }

  async settings(userId: string): Promise<UserSettings> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { expiryEmails: true } });
    if (!user) throw notFound('User');
    return user;
  }

  async updateSettings(userId: string, dto: UserSettings): Promise<UserSettings> {
    return this.prisma.user.update({ where: { id: userId }, data: { expiryEmails: dto.expiryEmails }, select: { expiryEmails: true } });
  }

  async profile(userId: string): Promise<UserProfile> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { assignments: { select: { warehouseId: true } } },
    });
    if (!user) throw notFound('User');
    return toProfile(user);
  }
}
