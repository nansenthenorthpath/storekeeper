import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AccessScope, assertWarehouse, warehouseFilter } from '../../../common/access-scope';
import { badRequest, notFound } from '../../../common/errors/app-error';
import { isValidTimeZone } from '../../../common/time/local-date';
import { PrismaService } from '../../../infra/database/prisma.service';
import {
  CellView,
  CreateCellDto,
  CreateProductDto,
  CreateSupplierDto,
  CreateWarehouseDto,
  ProductView,
  SupplierView,
  UpdateCellDto,
  UpdateProductDto,
  UpdateWarehouseDto,
  WarehouseView,
} from '../dto/catalog.dto';

const productInclude = { barcodes: { select: { code: true }, orderBy: { code: 'asc' } } } as const;
type ProductRow = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

const toProduct = (p: ProductRow): ProductView => ({
  id: p.id,
  sku: p.sku,
  name: p.name,
  unit: p.unit,
  isBatch: p.isBatch,
  barcodes: p.barcodes.map((b) => b.code),
});

function checkZone(zone: string | undefined): void {
  if (zone !== undefined && !isValidTimeZone(zone)) throw badRequest('INVALID_TIME_ZONE', `Unknown time zone ${zone}`);
}

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  listWarehouses(scope: AccessScope): Promise<WarehouseView[]> {
    const ids = warehouseFilter(scope);
    return this.prisma.warehouse.findMany({
      where: ids ? { id: { in: ids } } : undefined,
      select: { id: true, name: true, address: true, timeZone: true },
      orderBy: { name: 'asc' },
    });
  }

  listDestinations(): Promise<Array<{ id: string; name: string }>> {
    return this.prisma.warehouse.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
  }

  async getWarehouse(id: string): Promise<WarehouseView> {
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { id },
      select: { id: true, name: true, address: true, timeZone: true },
    });
    if (!warehouse) throw notFound('Warehouse');
    return warehouse;
  }

  createWarehouse(dto: CreateWarehouseDto): Promise<WarehouseView> {
    checkZone(dto.timeZone);
    return this.prisma.warehouse.create({
      data: { ...dto, cells: { create: { code: 'TRANSIT', zone: 'TRANSIT', kind: 'TRANSIT' } } },
      select: { id: true, name: true, address: true, timeZone: true },
    });
  }

  updateWarehouse(id: string, dto: UpdateWarehouseDto): Promise<WarehouseView> {
    checkZone(dto.timeZone);
    return this.prisma.warehouse.update({ where: { id }, data: dto, select: { id: true, name: true, address: true, timeZone: true } });
  }

  async listCells(scope: AccessScope, warehouseId: string): Promise<CellView[]> {
    assertWarehouse(scope, warehouseId);
    return this.prisma.cell.findMany({ where: { warehouseId }, orderBy: [{ kind: 'asc' }, { code: 'asc' }] });
  }

  async createCell(warehouseId: string, dto: CreateCellDto): Promise<CellView> {
    await this.getWarehouse(warehouseId);
    if (dto.code === 'TRANSIT') throw badRequest('RESERVED_CODE', 'TRANSIT is reserved for the system cell');
    return this.prisma.cell.create({ data: { warehouseId, code: dto.code, zone: dto.zone } });
  }

  async updateCell(id: string, dto: UpdateCellDto): Promise<CellView> {
    const cell = await this.prisma.cell.findUnique({ where: { id } });
    if (!cell) throw notFound('Cell');
    if (cell.kind === 'TRANSIT') throw badRequest('SYSTEM_CELL', 'The transit cell cannot be changed');
    return this.prisma.cell.update({ where: { id }, data: dto });
  }

  async cellsByIds(ids: readonly string[]): Promise<CellView[]> {
    return ids.length ? this.prisma.cell.findMany({ where: { id: { in: [...ids] } } }) : [];
  }

  async searchProducts(q: string | undefined, limit = 20): Promise<ProductView[]> {
    const term = q?.trim();
    const where: Prisma.ProductWhereInput | undefined = term
      ? {
          OR: [
            { name: { contains: term, mode: 'insensitive' } },
            { sku: { startsWith: term, mode: 'insensitive' } },
            { barcodes: { some: { code: term } } },
          ],
        }
      : undefined;
    const rows = await this.prisma.product.findMany({ where, include: productInclude, orderBy: { name: 'asc' }, take: limit });
    return rows.map(toProduct);
  }

  async productByBarcode(code: string): Promise<ProductView> {
    const barcode = await this.prisma.barcode.findUnique({ where: { code }, include: { product: { include: productInclude } } });
    if (!barcode) throw notFound('Barcode');
    return toProduct(barcode.product);
  }

  async productsByIds(ids: readonly string[]): Promise<ProductView[]> {
    if (!ids.length) return [];
    const rows = await this.prisma.product.findMany({ where: { id: { in: [...ids] } }, include: productInclude });
    return rows.map(toProduct);
  }

  async createProduct(dto: CreateProductDto): Promise<ProductView> {
    const row = await this.prisma.product.create({
      data: { ...dto, barcodes: { create: dto.barcodes.map((code) => ({ code })) } },
      include: productInclude,
    });
    return toProduct(row);
  }

  async updateProduct(id: string, dto: UpdateProductDto): Promise<ProductView> {
    const row = await this.prisma.$transaction(async (tx) => {
      if (dto.barcodes) {
        await tx.barcode.deleteMany({ where: { productId: id } });
        await tx.barcode.createMany({ data: dto.barcodes.map((code) => ({ code, productId: id })) });
      }
      return tx.product.update({ where: { id }, data: { name: dto.name }, include: productInclude });
    });
    return toProduct(row);
  }

  listSuppliers(): Promise<SupplierView[]> {
    return this.prisma.supplier.findMany({ orderBy: { name: 'asc' } });
  }

  createSupplier(dto: CreateSupplierDto): Promise<SupplierView> {
    return this.prisma.supplier.create({ data: dto });
  }
}
