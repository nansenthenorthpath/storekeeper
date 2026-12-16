import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, call, Schemas } from '../../shared/api-client/client';
import { text } from '../../shared/i18n/text';

export type DocumentView = Schemas['DocumentView'];
export type DocumentSummary = Schemas['DocumentSummary'];
export type DocumentType = DocumentSummary['type'];
export type DocumentStatus = DocumentSummary['status'];
export type LineInput = Schemas['DocumentLineInput'];

export interface DocumentFilters {
  warehouseId?: string;
  type?: DocumentType;
  status?: DocumentStatus;
  from?: string;
  to?: string;
}

export const documentKeys = {
  all: ['documents'] as const,
  list: (filters: DocumentFilters & { limit?: number }) => ['documents', 'list', filters] as const,
  one: (id: string) => ['documents', 'one', id] as const,
};

export const TYPE_LABEL: Record<DocumentType, string> = {
  RECEIPT: 'Receipt',
  SHIPMENT: 'Shipment',
  CELL_MOVE: 'Cell move',
  TRANSFER: 'Transfer',
  WRITE_OFF: 'Write-off',
  ADJUSTMENT: 'Adjustment',
  DISCREPANCY: 'Discrepancy report',
};

export const STATUS_LABEL: Record<DocumentStatus, string> = text.status.document;

export function useDocuments(filters: DocumentFilters, limit: number) {
  return useInfiniteQuery({
    queryKey: documentKeys.list({ ...filters, limit }),
    queryFn: ({ pageParam }) =>
      call(api.GET('/api/documents', { params: { query: { ...filters, cursor: pageParam ?? undefined, limit } } })),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useDocument(id: string | undefined) {
  return useQuery({
    queryKey: documentKeys.one(id ?? ''),
    queryFn: () => call(api.GET('/api/documents/{id}', { params: { path: { id: id! } } })),
    enabled: Boolean(id),
  });
}

export const createDocument = (body: Schemas['CreateDocumentDto']) => call(api.POST('/api/documents', { body }));
export const updateDocument = (id: string, body: Schemas['UpdateDocumentDto']) =>
  call(api.PATCH('/api/documents/{id}', { params: { path: { id } }, body }));
export const postDocument = (id: string) => call(api.POST('/api/documents/{id}/post', { params: { path: { id } } }));
export const submitDocument = (id: string) => call(api.POST('/api/documents/{id}/submit', { params: { path: { id } } }));
export const approveDocument = (id: string) => call(api.POST('/api/documents/{id}/approve', { params: { path: { id } } }));
export const rejectDocument = (id: string, note: string) => call(api.POST('/api/documents/{id}/reject', { params: { path: { id } }, body: { note } }));
export const reverseDocument = (id: string, reason: string) => call(api.POST('/api/documents/{id}/reverse', { params: { path: { id } }, body: { reason } }));
export const reserveDocument = (id: string) => call(api.POST('/api/documents/{id}/reserve', { params: { path: { id } } }));
export const releaseDocument = (id: string) => call(api.POST('/api/documents/{id}/release', { params: { path: { id } } }));
export const shipDocument = (id: string) => call(api.POST('/api/documents/{id}/ship', { params: { path: { id } } }));
export const receiveDocument = (id: string, body: Schemas['ReceiveTransferDto']) =>
  call(api.POST('/api/documents/{id}/receive', { params: { path: { id } }, body }));
export const deleteDocument = (id: string) => call(api.DELETE('/api/documents/{id}', { params: { path: { id } } }));
