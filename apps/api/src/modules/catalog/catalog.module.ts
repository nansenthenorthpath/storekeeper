import { Module } from '@nestjs/common';
import { ProductsController } from './controllers/products.controller';
import { WarehousesController } from './controllers/warehouses.controller';
import { CatalogService } from './services/catalog.service';

@Module({
  controllers: [WarehousesController, ProductsController],
  providers: [CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
