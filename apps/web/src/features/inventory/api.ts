import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, call, Schemas } from '../../shared/api-client/client';

export type InventoryView = Schemas['InventoryView'];
export type InventoryCellView = Schemas['InventoryCellView'];
export type DifferencesView = Schemas['DifferencesView'];

export const inventoryKeys = {
  all: ['inventories'] as const,
  one: (id: string) => ['inventories', id] as const,
  differences: (id: string) => ['inventories', id, 'differences'] as const,
};

export const useInventories = () => useQuery({ queryKey: inventoryKeys.all, queryFn: () => call(api.GET('/api/inventories')) });
export const useInventory = (id: string) =>
  useQuery({ queryKey: inventoryKeys.one(id), queryFn: () => call(api.GET('/api/inventories/{id}', { params: { path: { id } } })) });
export const useDifferences = (id: string, enabled: boolean) =>
  useQuery({ queryKey: inventoryKeys.differences(id), enabled, queryFn: () => call(api.GET('/api/inventories/{id}/differences', { params: { path: { id } } })) });

const cell = (id: string, cellId: string) => ({ params: { path: { id, cellId } } });

export const startInventory = (body: Schemas['StartInventoryDto']) => call(api.POST('/api/inventories', { body }));
export const claimCell = (id: string, cellId: string) => call(api.POST('/api/inventories/{id}/cells/{cellId}/claim', cell(id, cellId)));
export const submitCount = (id: string, cellId: string, body: Schemas['SubmitCountDto']) => call(api.POST('/api/inventories/{id}/cells/{cellId}/submit', { ...cell(id, cellId), body }));

export type CellAction = 'recount' | 'exclude' | 'hold' | 'unhold' | 'release';
const actions: Record<CellAction, (id: string, cellId: string) => Promise<unknown>> = {
  recount: (id, c) => call(api.POST('/api/inventories/{id}/cells/{cellId}/recount', cell(id, c))),
  exclude: (id, c) => call(api.POST('/api/inventories/{id}/cells/{cellId}/exclude', cell(id, c))),
  hold: (id, c) => call(api.POST('/api/inventories/{id}/cells/{cellId}/hold', cell(id, c))),
  unhold: (id, c) => call(api.DELETE('/api/inventories/{id}/cells/{cellId}/hold', cell(id, c))),
  release: (id, c) => call(api.DELETE('/api/inventories/{id}/cells/{cellId}/claim', cell(id, c))),
};

export function useManagerActions(id: string) {
  const client = useQueryClient();
  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: inventoryKeys.all }), client.invalidateQueries({ queryKey: ['stock'] }), client.invalidateQueries({ queryKey: ['documents'] })]);
  return useMutation({
    mutationFn: (input: { kind: CellAction; cellId: string } | { kind: 'choose'; cellId: string; attemptId: string } | { kind: 'cancel' } | { kind: 'complete'; body: Schemas['CompleteInventoryDto'] }) => {
      if (input.kind === 'cancel') return call(api.POST('/api/inventories/{id}/cancel', { params: { path: { id } } }));
      if (input.kind === 'complete') return call(api.POST('/api/inventories/{id}/complete', { params: { path: { id } }, body: input.body }));
      if (input.kind === 'choose') return call(api.POST('/api/inventories/{id}/cells/{cellId}/choose', { ...cell(id, input.cellId), body: { attemptId: input.attemptId } }));
      return actions[input.kind](id, input.cellId);
    },
    onSettled: refresh,
  });
}
