import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '../../../common/access-scope';
import { Roles, Scope } from '../../../common/decorators';
import { CreateImportDraftDto, CreateRowProductDto, ImportDraftView, ImportListPage, ImportListQuery, ImportRowPage, ImportRowQuery, ImportView, MapRowDto, UploadImportDto } from '../dto/imports.dto';
import { ImportsService } from '../services/imports.service';

@ApiTags('imports')
@ApiBearerAuth()
@Roles('STOREKEEPER', 'MANAGER')
@Controller('imports')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Post()
  @ApiConsumes('multipart/form-data')
  @ApiCreatedResponse({ type: ImportView })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  upload(@Scope() scope: AccessScope, @Body() dto: UploadImportDto, @UploadedFile() file?: { originalname: string; buffer: Buffer }) {
    return this.imports.upload(scope, dto.warehouseId, file);
  }

  @Get()
  @ApiOkResponse({ type: ImportListPage })
  list(@Scope() scope: AccessScope, @Query() query: ImportListQuery) {
    return this.imports.list(scope, query);
  }

  @Get(':id')
  @ApiOkResponse({ type: ImportView })
  get(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string) {
    return this.imports.get(scope, id);
  }

  @Get(':id/rows')
  @ApiOkResponse({ type: ImportRowPage })
  rows(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string, @Query() query: ImportRowQuery) {
    return this.imports.rows(scope, id, query);
  }

  @Patch(':id/rows/:row')
  @ApiOkResponse({ type: ImportView })
  map(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string, @Param('row', ParseIntPipe) row: number, @Body() dto: MapRowDto) {
    return this.imports.map(scope, id, row, dto.productId);
  }

  @Post(':id/rows/:row/product')
  @ApiCreatedResponse({ type: ImportView })
  createProduct(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string, @Param('row', ParseIntPipe) row: number, @Body() dto: CreateRowProductDto) {
    return this.imports.createProduct(scope, id, row, dto);
  }

  @Post(':id/draft')
  @ApiCreatedResponse({ type: ImportDraftView })
  draft(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateImportDraftDto) {
    return this.imports.draft(scope, id, dto.cellId);
  }
}
