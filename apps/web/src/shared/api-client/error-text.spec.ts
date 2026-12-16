import { ApiError } from './client';
import { errorText } from './error-text';

describe('errorText', () => {
  it('summarises a posting failure by the number of failing lines', () => {
    const error = new ApiError(409, 'INSUFFICIENT_STOCK', '1 line(s) cannot be posted', { lines: [{ lineId: 'a', code: 'INSUFFICIENT_STOCK' }] } as never);
    expect(errorText(error)).toBe('Document not posted: errors in 1 line. Fix the marked lines.');
  });

  it('uses the plural form for several lines', () => {
    const lines = [1, 2, 3].map((i) => ({ lineId: String(i), code: 'INSUFFICIENT_STOCK' }));
    expect(errorText(new ApiError(409, 'POSTING_FAILED', 'x', { lines } as never))).toBe('Document not posted: errors in 3 lines. Fix the marked lines.');
  });

  it('translates known codes', () => {
    expect(errorText(new ApiError(409, 'STALE_VERSION', 'Document was changed'))).toBe('Another user changed this document. Reload the page.');
    expect(errorText(new ApiError(401, 'INVALID_CREDENTIALS', 'Wrong email or password'))).toBe('Wrong email or password.');
  });

  it.each([
    ['RESERVATION_EXPIRED', 'The reservation expired. Reload the page and reserve the stock again.'],
    ['TARGET_WAREHOUSE_REQUIRED', 'Choose a destination warehouse.'],
    ['SAME_WAREHOUSE', 'The destination must differ from the source warehouse.'],
    ['LOTS_NOT_COUNTED', 'Enter the received quantity for every shipped lot. Reload the page.'],
  ])('translates %s', (code, text) => {
    expect(errorText(new ApiError(409, code, 'x'))).toBe(text);
  });

  it('names the action that failed when lines are in the way', () => {
    const error = new ApiError(409, 'INSUFFICIENT_STOCK', 'x', { lines: [{ code: 'INSUFFICIENT_STOCK', message: '' }] });
    expect(errorText(error, 'Stock not reserved')).toBe('Stock not reserved: errors in 1 line. Fix the marked lines.');
  });

  it('explains rate limiting and a server that is down, whatever the body says', () => {
    expect(errorText(new ApiError(429, 'HTTP_ERROR', 'Too Many Requests'))).toBe('Too many requests. Wait a minute and try again.');
    expect(errorText(new ApiError(502, 'HTTP_ERROR', 'Bad Gateway'))).toBe('The server is temporarily unavailable. Try again.');
    expect(errorText(new ApiError(0, 'NETWORK', 'x'))).toBe('No connection to the server.');
  });

  it('falls back to the server message for unknown codes, and handles plain errors', () => {
    expect(errorText(new ApiError(418, 'WHATEVER', 'Boom'))).toBe('Boom');
    expect(errorText(new Error('Failed to fetch'))).toBe('No connection to the server.');
  });
});
