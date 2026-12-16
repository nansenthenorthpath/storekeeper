import { useQuery } from '@tanstack/react-query';
import { api, call, Schemas } from '../../shared/api-client/client';

export type Warehouse = Schemas['WarehouseView'];
export type Cell = Schemas['CellView'];
export type Product = Schemas['ProductView'];

export const catalogKeys = {
  warehouses: ['warehouses'] as const,
  cells: (warehouseId: string) => ['cells', warehouseId] as const,
  products: (q: string) => ['products', q] as const,
};

export function useWarehouses() {
  return useQuery({ queryKey: catalogKeys.warehouses, queryFn: () => call(api.GET('/api/warehouses')), staleTime: 60_000 });
}

export function useDestinationWarehouses() {
  return useQuery({ queryKey: [...catalogKeys.warehouses, 'destinations'], queryFn: () => call(api.GET('/api/warehouses/destinations')), staleTime: 60_000 });
}

export function useCells(warehouseId: string | undefined) {
  return useQuery({
    queryKey: catalogKeys.cells(warehouseId ?? ''),
    queryFn: () => call(api.GET('/api/warehouses/{id}/cells', { params: { path: { id: warehouseId! } } })),
    enabled: Boolean(warehouseId),
    staleTime: 60_000,
  });
}

export function useProducts(q: string, limit = 20) {
  return useQuery({
    queryKey: [...catalogKeys.products(q), limit],
    queryFn: () => call(api.GET('/api/products', { params: { query: { q: q || undefined, limit } } })),
    placeholderData: (previous) => previous,
  });
}

export function findByBarcode(code: string): Promise<Product> {
  return call(api.GET('/api/products/by-barcode/{code}', { params: { path: { code } } }));
}
