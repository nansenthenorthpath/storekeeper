import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '../../../common/access-scope';
import { Roles, Scope } from '../../../common/decorators';
import { AcceptedView, ChooseAttemptDto, ClaimView, CompleteInventoryDto, DifferencesView, InventorySummary, InventoryView, StartInventoryDto, SubmitCountDto } from '../dto/inventory.dto';
import { InventoryService } from '../services/inventory.service';

const Id = () => Param('id', ParseUUIDPipe);
const CellId = () => Param('cellId', ParseUUIDPipe);

@ApiTags('inventory')
@ApiBearerAuth()
@Controller('inventories')
export class InventoryController {
  constructor(private readonly inventories: InventoryService) {}

  @Roles('STOREKEEPER', 'MANAGER')
  @Get()
  @ApiOkResponse({ type: [InventorySummary] })
  list(@Scope() scope: AccessScope) {
    return this.inventories.list(scope);
  }

  @Roles('STOREKEEPER', 'MANAGER')
  @Get(':id')
  @ApiOkResponse({ type: InventoryView })
  get(@Scope() scope: AccessScope, @Id() id: string) {
    return this.inventories.get(scope, id);
  }

  @Roles('MANAGER')
  @Post()
  @ApiCreatedResponse({ type: InventoryView })
  start(@Scope() scope: AccessScope, @Body() dto: StartInventoryDto) {
    return this.inventories.start(scope, dto);
  }

  @Roles('MANAGER')
  @Get(':id/differences')
  @ApiOkResponse({ type: DifferencesView })
  differences(@Scope() scope: AccessScope, @Id() id: string) {
    return this.inventories.differences(scope, id);
  }

  @Roles('MANAGER')
  @Post(':id/complete')
  @HttpCode(200)
  @ApiOkResponse({ type: InventoryView })
  complete(@Scope() scope: AccessScope, @Id() id: string, @Body() dto: CompleteInventoryDto) {
    return this.inventories.complete(scope, id, dto);
  }

  @Roles('MANAGER')
  @Post(':id/cancel')
  @HttpCode(200)
  @ApiOkResponse({ type: InventoryView })
  cancel(@Scope() scope: AccessScope, @Id() id: string) {
    return this.inventories.cancel(scope, id);
  }

  @Roles('STOREKEEPER')
  @Post(':id/cells/:cellId/claim')
  @HttpCode(200)
  @ApiOkResponse({ type: ClaimView })
  claim(@Scope() scope: AccessScope, @Id() id: string, @CellId() cellId: string) {
    return this.inventories.claim(scope, id, cellId);
  }

  @Roles('STOREKEEPER')
  @Post(':id/cells/:cellId/submit')
  @HttpCode(200)
  @ApiOkResponse({ type: AcceptedView })
  submit(@Scope() scope: AccessScope, @Id() id: string, @CellId() cellId: string, @Body() dto: SubmitCountDto) {
    return this.inventories.submit(scope, id, cellId, dto);
  }

  @Roles('STOREKEEPER', 'MANAGER')
  @Delete(':id/cells/:cellId/claim')
  @ApiOkResponse({ type: InventoryView })
  release(@Scope() scope: AccessScope, @Id() id: string, @CellId() cellId: string) {
    return this.inventories.release(scope, id, cellId);
  }

  @Roles('MANAGER')
  @Post(':id/cells/:cellId/recount')
  @HttpCode(200)
  @ApiOkResponse({ type: InventoryView })
  recount(@Scope() scope: AccessScope, @Id() id: string, @CellId() cellId: string) {
    return this.inventories.setStatus(scope, id, cellId, 'PENDING');
  }

  @Roles('MANAGER')
  @Post(':id/cells/:cellId/exclude')
  @HttpCode(200)
  @ApiOkResponse({ type: InventoryView })
  exclude(@Scope() scope: AccessScope, @Id() id: string, @CellId() cellId: string) {
    return this.inventories.setStatus(scope, id, cellId, 'EXCLUDED');
  }

  @Roles('MANAGER')
  @Post(':id/cells/:cellId/choose')
  @HttpCode(200)
  @ApiOkResponse({ type: InventoryView })
  choose(@Scope() scope: AccessScope, @Id() id: string, @CellId() cellId: string, @Body() dto: ChooseAttemptDto) {
    return this.inventories.choose(scope, id, cellId, dto.attemptId);
  }

  @Roles('MANAGER')
  @Post(':id/cells/:cellId/hold')
  @HttpCode(200)
  @ApiOkResponse({ type: InventoryView })
  hold(@Scope() scope: AccessScope, @Id() id: string, @CellId() cellId: string) {
    return this.inventories.hold(scope, id, cellId, true);
  }

  @Roles('MANAGER')
  @Delete(':id/cells/:cellId/hold')
  @ApiOkResponse({ type: InventoryView })
  unhold(@Scope() scope: AccessScope, @Id() id: string, @CellId() cellId: string) {
    return this.inventories.hold(scope, id, cellId, false);
  }
}
