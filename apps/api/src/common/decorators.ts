import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { AccessScope, Role } from './access-scope';

export const IS_PUBLIC = 'isPublic';
export const ROLES = 'roles';

export const Public = () => SetMetadata(IS_PUBLIC, true);
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

export const Scope = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AccessScope => context.switchToHttp().getRequest().scope,
);
