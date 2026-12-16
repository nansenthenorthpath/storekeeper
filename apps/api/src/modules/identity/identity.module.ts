import { Global, Module } from '@nestjs/common';
import { ACCESS_SCOPE_RESOLVER } from '../../common/contracts/access-scope-resolver';
import { AuthController } from './controllers/auth.controller';
import { UsersController } from './controllers/users.controller';
import { AuthService } from './services/auth.service';
import { PrismaAccessScopeResolver } from './services/prisma-access-scope.resolver';
import { UsersService } from './services/users.service';

@Global()
@Module({
  controllers: [AuthController, UsersController],
  providers: [AuthService, UsersService, { provide: ACCESS_SCOPE_RESOLVER, useClass: PrismaAccessScopeResolver }],
  exports: [ACCESS_SCOPE_RESOLVER],
})
export class IdentityModule {}
