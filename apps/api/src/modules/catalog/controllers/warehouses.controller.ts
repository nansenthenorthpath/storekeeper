import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '../../../common/access-scope';
import { Roles, Scope } from '../../../common/decorators';
import {
  CellView,
  CreateCellDto,
  CreateWarehouseDto,
  UpdateCellDto,
  UpdateWarehouseDto,
  WarehouseOption,
  WarehouseView,
} from '../dto/catalog.dto';
import { CatalogService } from '../services/catalog.service';

@ApiTags('warehouses')
@ApiBearerAuth()
@Controller()
export class WarehousesController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('warehouses')
  @ApiOkResponse({ type: [WarehouseView] })
  list(@Scope() scope: AccessScope): Promise<WarehouseView[]> {
    return this.catalog.listWarehouses(scope);
  }

  @Get('warehouses/destinations')
  @ApiOkResponse({ type: [WarehouseOption] })
  destinations(): Promise<WarehouseOption[]> {
    return this.catalog.listDestinations();
  }

  @Roles('ADMIN')
  @Post('warehouses')
  @ApiCreatedResponse({ type: WarehouseView })
  create(@Body() dto: CreateWarehouseDto): Promise<WarehouseView> {
    return this.catalog.createWarehouse(dto);
  }

  @Roles('ADMIN')
  @Patch('warehouses/:id')
  @ApiOkResponse({ type: WarehouseView })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateWarehouseDto): Promise<WarehouseView> {
    return this.catalog.updateWarehouse(id, dto);
  }

  @Get('warehouses/:id/cells')
  @ApiOkResponse({ type: [CellView] })
  cells(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string): Promise<CellView[]> {
    return this.catalog.listCells(scope, id);
  }

  @Roles('ADMIN')
  @Post('warehouses/:id/cells')
  @ApiCreatedResponse({ type: CellView })
  createCell(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateCellDto): Promise<CellView> {
    return this.catalog.createCell(id, dto);
  }

  @Roles('ADMIN')
  @Patch('cells/:id')
  @ApiOkResponse({ type: CellView })
  updateCell(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCellDto): Promise<CellView> {
    return this.catalog.updateCell(id, dto);
  }
}
