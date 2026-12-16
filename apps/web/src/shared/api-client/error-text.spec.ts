import { ApiError } from './client';
import { errorText } from './error-text';

describe('errorText', () => {
  it('summarises a posting failure by the number of failing lines', () => {
    const error = new ApiError(409, 'INSUFFICIENT_STOCK', '1 line(s) cannot be posted', { lines: [{ lineId: 'a', code: 'INSUFFICIENT_STOCK' }] } as never);
    expect(errorText(error)).toBe('Документ не проведено: помилки в 1 рядку. Виправте позначені рядки.');
  });

  it('uses the plural form for several lines', () => {
    const lines = [1, 2, 3].map((i) => ({ lineId: String(i), code: 'INSUFFICIENT_STOCK' }));
    expect(errorText(new ApiError(409, 'POSTING_FAILED', 'x', { lines } as never))).toBe('Документ не проведено: помилки в 3 рядках. Виправте позначені рядки.');
  });

  it('translates known codes', () => {
    expect(errorText(new ApiError(409, 'STALE_VERSION', 'Document was changed'))).toBe('Документ змінив інший користувач. Оновіть сторінку.');
    expect(errorText(new ApiError(401, 'INVALID_CREDENTIALS', 'Wrong email or password'))).toBe('Невірний email або пароль.');
  });

  it('falls back to the server message for unknown codes, and handles plain errors', () => {
    expect(errorText(new ApiError(500, 'WHATEVER', 'Boom'))).toBe('Boom');
    expect(errorText(new Error('Failed to fetch'))).toBe('Немає зʼєднання з сервером.');
  });
});
