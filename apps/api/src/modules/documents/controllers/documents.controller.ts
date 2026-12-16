import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '../../../common/access-scope';
import { Roles, Scope } from '../../../common/decorators';
import { CreateDocumentDto, DocumentPage, DocumentQuery, DocumentView, ReceiveTransferDto, RejectDocumentDto, ReverseDocumentDto, UpdateDocumentDto } from '../dto/document.dto';
import { DocumentsService } from '../services/documents.service';
import { PostingService } from '../services/posting.service';
import { TransfersService } from '../services/transfers.service';

@ApiTags('documents')
@ApiBearerAuth()
@Controller('documents')
export class DocumentsController {
  constructor(
    private readonly documents: DocumentsService,
    private readonly posting: PostingService,
    private readonly transfers: TransfersService,
  ) {}

  @Get()
  @ApiOkResponse({ type: DocumentPage })
  list(@Scope() scope: AccessScope, @Query() query: DocumentQuery): Promise<DocumentPage> {
    return this.documents.list(scope, query);
  }

  @Get(':id')
  @ApiOkResponse({ type: DocumentView })
  get(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string): Promise<DocumentView> {
    return this.documents.get(scope, id);
  }

  @Roles('STOREKEEPER')
  @Post()
  @ApiCreatedResponse({ type: DocumentView })
  create(@Scope() scope: AccessScope, @Body() dto: CreateDocumentDto): Promise<DocumentView> {
    return this.documents.create(scope, dto);
  }

  @Roles('STOREKEEPER')
  @Patch(':id')
  @ApiOkResponse({ type: DocumentView })
  update(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDocumentDto): Promise<DocumentView> {
    return this.documents.update(scope, id, dto);
  }

  @Roles('STOREKEEPER')
  @Delete(':id')
  @HttpCode(204)
  @ApiNoContentResponse()
  remove(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.documents.remove(scope, id);
  }

  @Roles('STOREKEEPER')
  @Post(':id/post')
  @HttpCode(200)
  @ApiOkResponse({ type: DocumentView })
  post(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string): Promise<DocumentView> {
    return this.posting.post(scope, id);
  }

  @Roles('STOREKEEPER')
  @Post(':id/reserve')
  @HttpCode(200)
  @ApiOkResponse({ type: DocumentView })
  reserve(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string): Promise<DocumentView> {
    return this.posting.reserve(scope, id);
  }

  @Roles('STOREKEEPER')
  @Post(':id/release')
  @HttpCode(200)
  @ApiOkResponse({ type: DocumentView })
  release(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string): Promise<DocumentView> {
    return this.posting.release(scope, id);
  }

  @Roles('STOREKEEPER')
  @Post(':id/ship')
  @HttpCode(200)
  @ApiOkResponse({ type: DocumentView })
  ship(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string): Promise<DocumentView> {
    return this.transfers.ship(scope, id);
  }

  @Roles('STOREKEEPER')
  @Post(':id/receive')
  @HttpCode(200)
  @ApiOkResponse({ type: DocumentView })
  receive(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReceiveTransferDto): Promise<DocumentView> {
    return this.transfers.receive(scope, id, dto);
  }

  @Roles('STOREKEEPER')
  @Post(':id/submit')
  @HttpCode(200)
  @ApiOkResponse({ type: DocumentView })
  submit(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string): Promise<DocumentView> {
    return this.posting.submit(scope, id);
  }

  @Roles('MANAGER')
  @Post(':id/approve')
  @HttpCode(200)
  @ApiOkResponse({ type: DocumentView })
  approve(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string): Promise<DocumentView> {
    return this.posting.approve(scope, id);
  }

  @Roles('MANAGER')
  @Post(':id/reject')
  @HttpCode(200)
  @ApiOkResponse({ type: DocumentView })
  reject(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectDocumentDto): Promise<DocumentView> {
    return this.posting.reject(scope, id, dto.note);
  }

  @Roles('MANAGER')
  @Post(':id/reverse')
  @HttpCode(200)
  @ApiOkResponse({ type: DocumentView })
  reverse(@Scope() scope: AccessScope, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReverseDocumentDto): Promise<DocumentView> {
    return this.posting.reverse(scope, id, dto.reason);
  }
}
