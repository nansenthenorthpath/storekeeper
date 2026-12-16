import { ApiError } from './client';

const TEXT: Record<string, string> = {
  INVALID_CREDENTIALS: 'Невірний email або пароль.',
  UNAUTHORIZED: 'Сесія завершилась. Увійдіть знову.',
  FORBIDDEN: 'Недостатньо прав.',
  FORBIDDEN_ROLE: 'Ця дія недоступна для вашої ролі.',
  FORBIDDEN_WAREHOUSE: 'У вас немає доступу до цього складу.',
  NOT_A_DEMO_ACCOUNT: 'Це не демо-акаунт.',
  NOT_FOUND: 'Не знайдено.',
  ALREADY_EXISTS: 'Такий запис уже існує.',
  STALE_VERSION: 'Документ змінив інший користувач. Оновіть сторінку.',
  NOT_A_DRAFT: 'Документ уже не чернетка, його не можна змінити.',
  NOT_AUTHOR: 'Видалити чернетку може лише її автор.',
  INVALID_TRANSITION: 'Цю дію не можна виконати в поточному статусі документа.',
  EMPTY_DOCUMENT: 'Додайте хоча б один рядок.',
  VALIDATION_FAILED: 'Перевірте заповнення полів.',
  CONSTRAINT_VIOLATION: 'Операцію відхилено: порушено правило обліку.',
  REFERENCE_VIOLATION: 'Запис використовується в інших даних.',
  REASON_REQUIRED: 'Вкажіть причину списання.',
  APPROVAL_NOT_REQUIRED: 'Це списання в межах ліміту, його можна провести одразу.',
  INVALID_TIME_ZONE: 'Невідомий часовий пояс.',
  TOO_MANY_REQUESTS: 'Забагато спроб. Зачекайте хвилину.',
  PAYLOAD_TOO_LARGE: 'Завеликий запит.',
  RESERVATION_EXPIRED: 'Строк резерву минув. Оновіть сторінку і зарезервуйте товар знову.',
  TARGET_WAREHOUSE_REQUIRED: 'Оберіть склад призначення.',
  SAME_WAREHOUSE: 'Склад призначення має відрізнятися від складу відправлення.',
  LOTS_NOT_COUNTED: 'Вкажіть фактичну кількість для кожної відправленої партії. Оновіть сторінку.',
  INTERNAL: 'Внутрішня помилка сервера. Спробуйте ще раз.',
};

const lineWord = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? 'рядку' : 'рядках');

export function errorText(error: unknown, failed = 'Документ не проведено'): string {
  if (error instanceof ApiError) {
    const lines = error.details?.lines?.length ?? 0;
    if (lines > 0) return `${failed}: помилки в ${lines} ${lineWord(lines)}. Виправте позначені рядки.`;
    if (error.code === 'NETWORK') return 'Немає зʼєднання з сервером.';
    if (TEXT[error.code]) return TEXT[error.code]!;
    if (error.status === 429) return 'Забагато запитів. Зачекайте хвилину і спробуйте ще.';
    if (error.status >= 500) return 'Сервер тимчасово недоступний. Спробуйте ще раз.';
    return error.message;
  }
  if (error instanceof TypeError || (error instanceof Error && error.message === 'Failed to fetch')) return 'Немає зʼєднання з сервером.';
  return error instanceof Error ? error.message : String(error);
}
