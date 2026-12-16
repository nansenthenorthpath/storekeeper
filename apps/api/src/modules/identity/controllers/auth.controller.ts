import { Body, Controller, Get, HttpCode, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { AccessScope } from '../../../common/access-scope';
import { Public, Scope } from '../../../common/decorators';
import { DemoAccount, DemoLoginDto, LoginDto, LoginResponse, UserProfile, UserSettings } from '../dto/auth.dto';
import { AuthService } from '../services/auth.service';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('login')
  @HttpCode(200)
  @ApiOkResponse({ type: LoginResponse })
  login(@Body() dto: LoginDto): Promise<LoginResponse> {
    return this.auth.login(dto.email, dto.password);
  }

  @Public()
  @Get('demo-accounts')
  @ApiOkResponse({ type: [DemoAccount] })
  demoAccounts(): Promise<DemoAccount[]> {
    return this.auth.demoAccounts();
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('demo-login')
  @HttpCode(200)
  @ApiOkResponse({ type: LoginResponse })
  demoLogin(@Body() dto: DemoLoginDto): Promise<LoginResponse> {
    return this.auth.demoLogin(dto.email);
  }

  @ApiBearerAuth()
  @Get('me/settings')
  @ApiOkResponse({ type: UserSettings })
  settings(@Scope() scope: AccessScope): Promise<UserSettings> {
    return this.auth.settings(scope.userId);
  }

  @ApiBearerAuth()
  @Patch('me/settings')
  @ApiOkResponse({ type: UserSettings })
  updateSettings(@Scope() scope: AccessScope, @Body() dto: UserSettings): Promise<UserSettings> {
    return this.auth.updateSettings(scope.userId, dto);
  }

  @ApiBearerAuth()
  @Get('me')
  @ApiOkResponse({ type: UserProfile })
  me(@Scope() scope: AccessScope): Promise<UserProfile> {
    return this.auth.profile(scope.userId);
  }
}
