import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../../common/decorators';
import { UserProfile } from '../dto/auth.dto';
import { CreateUserDto, UpdateUserDto } from '../dto/user.dto';
import { UsersService } from '../services/users.service';

@ApiTags('users')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @ApiOkResponse({ type: [UserProfile] })
  list(): Promise<UserProfile[]> {
    return this.users.list();
  }

  @Post()
  @ApiCreatedResponse({ type: UserProfile })
  create(@Body() dto: CreateUserDto): Promise<UserProfile> {
    return this.users.create(dto);
  }

  @Patch(':id')
  @ApiOkResponse({ type: UserProfile })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUserDto): Promise<UserProfile> {
    return this.users.update(id, dto);
  }
}
