import { lineProblemText } from './line-problem';

describe('lineProblemText', () => {
  it('says how much is needed and available', () => {
    expect(lineProblemText({ code: 'INSUFFICIENT_STOCK', message: '', requested: '6', available: '2', blocked: '0', expired: '0' })).toBe('Не вистачає: потрібно 6, доступно 2');
  });

  it('adds why the rest cannot be used', () => {
    expect(lineProblemText({ code: 'INSUFFICIENT_STOCK', message: '', requested: '6', available: '2', blocked: '5', expired: '1,5' as string })).toBe(
      'Не вистачає: потрібно 6, доступно 2 (у заблокованих комірках: 5; прострочено: 1,5)',
    );
  });

  it('explains a blocked cell and an expired lot', () => {
    expect(lineProblemText({ code: 'CELL_BLOCKED', message: '' })).toBe('Комірка заблокована');
    expect(lineProblemText({ code: 'LOT_EXPIRED', message: '' })).toBe('Партія прострочена, її можна лише списати');
    expect(lineProblemText({ code: 'LOT_REQUIRED', message: '' })).toBe('Вкажіть номер партії та термін придатності');
  });

  it.each([
    ['OVER_RECEIVED', 'Отримано більше, ніж відправлено'],
    ['LOT_NOT_IN_TRANSFER', 'Цієї партії немає в переміщенні'],
    ['CELL_REQUIRED', 'Оберіть комірку'],
    ['CELL_NOT_IN_WAREHOUSE', 'Комірка належить іншому складу'],
    ['FRACTIONAL_PIECES', 'Для штук — лише цілі числа'],
  ])('explains %s', (code, text) => {
    expect(lineProblemText({ code, message: '' })).toBe(text);
  });

  it('falls back to the server message for an unknown code', () => {
    expect(lineProblemText({ code: 'NEW_RULE', message: 'Something new' })).toBe('Something new');
  });
});
