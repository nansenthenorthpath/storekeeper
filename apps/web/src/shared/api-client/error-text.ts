import { ApiError } from './client';

const TEXT: Record<string, string> = {
  INVALID_CREDENTIALS: 'Wrong email or password.',
  UNAUTHORIZED: 'Your session ended. Sign in again.',
  FORBIDDEN: 'You do not have permission.',
  FORBIDDEN_ROLE: 'This action is not available for your role.',
  FORBIDDEN_WAREHOUSE: 'You do not have access to this warehouse.',
  NOT_A_DEMO_ACCOUNT: 'This is not a demo account.',
  NOT_FOUND: 'Not found.',
  ALREADY_EXISTS: 'This record already exists.',
  STALE_VERSION: 'Another user changed this document. Reload the page.',
  NOT_A_DRAFT: 'This document is no longer a draft and cannot be changed.',
  NOT_AUTHOR: 'Only the author can delete a draft.',
  INVALID_TRANSITION: 'This action is not possible in the current document status.',
  EMPTY_DOCUMENT: 'Add at least one line.',
  VALIDATION_FAILED: 'Check the form fields.',
  CONSTRAINT_VIOLATION: 'Rejected: this would break a stock rule.',
  REFERENCE_VIOLATION: 'This record is used elsewhere.',
  REASON_REQUIRED: 'Enter the write-off reason.',
  APPROVAL_NOT_REQUIRED: 'This write-off is within the limit and can be posted right away.',
  INVALID_TIME_ZONE: 'Unknown time zone.',
  TOO_MANY_REQUESTS: 'Too many attempts. Wait a minute.',
  PAYLOAD_TOO_LARGE: 'The request is too large.',
  RESERVATION_EXPIRED: 'The reservation expired. Reload the page and reserve the stock again.',
  TARGET_WAREHOUSE_REQUIRED: 'Choose a destination warehouse.',
  SAME_WAREHOUSE: 'The destination must differ from the source warehouse.',
  LOTS_NOT_COUNTED: 'Enter the received quantity for every shipped lot. Reload the page.',
  INTERNAL: 'Internal server error. Try again.',
};

const lineWord = (n: number) => (n === 1 ? 'line' : 'lines');

export function errorText(error: unknown, failed = 'Document not posted'): string {
  if (error instanceof ApiError) {
    const lines = error.details?.lines?.length ?? 0;
    if (lines > 0) return `${failed}: errors in ${lines} ${lineWord(lines)}. Fix the marked lines.`;
    if (error.code === 'NETWORK') return 'No connection to the server.';
    if (TEXT[error.code]) return TEXT[error.code]!;
    if (error.status === 429) return 'Too many requests. Wait a minute and try again.';
    if (error.status >= 500) return 'The server is temporarily unavailable. Try again.';
    return error.message;
  }
  if (error instanceof TypeError || (error instanceof Error && error.message === 'Failed to fetch')) return 'No connection to the server.';
  return error instanceof Error ? error.message : String(error);
}
