import { lineProblemText } from './line-problem';

describe('lineProblemText', () => {
  it('says how much is needed and available', () => {
    expect(lineProblemText({ code: 'INSUFFICIENT_STOCK', message: '', requested: '6', available: '2', blocked: '0', expired: '0' })).toBe('Not enough: need 6, available 2');
  });

  it('adds why the rest cannot be used', () => {
    expect(lineProblemText({ code: 'INSUFFICIENT_STOCK', message: '', requested: '6', available: '2', blocked: '5', expired: '1,5' as string })).toBe(
      'Not enough: need 6, available 2 (in blocked cells: 5; expired: 1,5)',
    );
  });

  it('explains a blocked cell and an expired lot', () => {
    expect(lineProblemText({ code: 'CELL_BLOCKED', message: '' })).toBe('The cell is blocked');
    expect(lineProblemText({ code: 'LOT_EXPIRED', message: '' })).toBe('The lot has expired and can only be written off');
    expect(lineProblemText({ code: 'LOT_REQUIRED', message: '' })).toBe('Enter the lot number and expiry date');
  });

  it.each([
    ['OVER_RECEIVED', 'Received more than was shipped'],
    ['LOT_NOT_IN_TRANSFER', 'This lot is not part of the transfer'],
    ['CELL_REQUIRED', 'Choose a cell'],
    ['CELL_NOT_IN_WAREHOUSE', 'The cell belongs to another warehouse'],
    ['FRACTIONAL_PIECES', 'Pieces must be whole numbers'],
  ])('explains %s', (code, text) => {
    expect(lineProblemText({ code, message: '' })).toBe(text);
  });

  it('falls back to the server message for an unknown code', () => {
    expect(lineProblemText({ code: 'NEW_RULE', message: 'Something new' })).toBe('Something new');
  });
});
