import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../../common/decorators';
import {
  CreateProductDto,
  CreateSupplierDto,
  ProductQuery,
  ProductView,
  SupplierView,
  UpdateProductDto,
} from '../dto/catalog.dto';
import { CatalogService } from '../services/catalog.service';

@ApiTags('products')
@ApiBearerAuth()
@Controller()
export class ProductsController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('products')
  @ApiOkResponse({ type: [ProductView] })
  search(@Query() query: ProductQuery): Promise<ProductView[]> {
    return this.catalog.searchProducts(query.q, query.limit);
  }

  @Get('products/by-barcode/:code')
  @ApiOkResponse({ type: ProductView })
  byBarcode(@Param('code') code: string): Promise<ProductView> {
    return this.catalog.productByBarcode(code);
  }

  @Roles('ADMIN')
  @Post('products')
  @ApiCreatedResponse({ type: ProductView })
  create(@Body() dto: CreateProductDto): Promise<ProductView> {
    return this.catalog.createProduct(dto);
  }

  @Roles('ADMIN')
  @Patch('products/:id')
  @ApiOkResponse({ type: ProductView })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateProductDto): Promise<ProductView> {
    return this.catalog.updateProduct(id, dto);
  }

  @Get('suppliers')
  @ApiOkResponse({ type: [SupplierView] })
  suppliers(): Promise<SupplierView[]> {
    return this.catalog.listSuppliers();
  }

  @Roles('ADMIN')
  @Post('suppliers')
  @ApiCreatedResponse({ type: SupplierView })
  createSupplier(@Body() dto: CreateSupplierDto): Promise<SupplierView> {
    return this.catalog.createSupplier(dto);
  }
}
