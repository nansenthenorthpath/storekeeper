import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import type { Role } from '../access-scope';
import { ACCESS_SCOPE_RESOLVER, AccessScopeResolver } from '../contracts/access-scope-resolver';
import { IS_PUBLIC, ROLES } from '../decorators';
import { AppError, forbidden } from '../errors/app-error';

const unauthorized = () => new AppError(401, 'UNAUTHORIZED', 'Sign in to continue');

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    @Inject(ACCESS_SCOPE_RESOLVER) private readonly resolver: AccessScopeResolver,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const request = context.switchToHttp().getRequest<Request & { scope?: unknown }>();
    const [kind, token] = (request.headers.authorization ?? '').split(' ');
    if (kind !== 'Bearer' || !token) throw unauthorized();
    let userId: string;
    try {
      userId = (await this.jwt.verifyAsync<{ sub: string }>(token)).sub;
    } catch {
      throw unauthorized();
    }
    const scope = await this.resolver.resolve(userId);
    if (!scope) throw unauthorized();
    request.scope = scope;
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, targets);
    if (roles && !roles.includes(scope.role)) throw forbidden('FORBIDDEN_ROLE', 'Your role cannot do this');
    return true;
  }
}
