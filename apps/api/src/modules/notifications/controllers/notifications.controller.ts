import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '../../../common/access-scope';
import { Scope } from '../../../common/decorators';
import { ExpiringLotsView, NotificationPage, NotificationQuery, UnreadView } from '../dto/notifications.dto';
import { NotificationsService } from '../services/notifications.service';

@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOkResponse({ type: NotificationPage })
  list(@Scope() scope: AccessScope, @Query() query: NotificationQuery) {
    return this.notifications.list(scope, query);
  }

  @Get('unread')
  @ApiOkResponse({ type: UnreadView })
  unread(@Scope() scope: AccessScope) {
    return this.notifications.unread(scope);
  }

  @Get('expiring')
  @ApiOkResponse({ type: ExpiringLotsView })
  expiring(@Scope() scope: AccessScope) {
    return this.notifications.expiring(scope);
  }

  @Post('read-all')
  @HttpCode(200)
  @ApiOkResponse({ type: UnreadView })
  readAll(@Scope() scope: AccessScope) {
    return this.notifications.markAllRead(scope);
  }

  @Post(':id/read')
  @HttpCode(200)
  @ApiOkResponse({ type: UnreadView })
  read(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.markRead(scope, id);
  }
}
