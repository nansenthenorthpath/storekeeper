import { PAGE_SIZES, pageSizeFrom, rangeLabel } from './paging';

describe('rangeLabel', () => {
  it.each([
    [1, 20, 150, '1–20 of 150'],
    [8, 20, 150, '141–150 of 150'],
    [1, 50, 3, '1–3 of 3'],
    [1, 20, 0, '0 of 0'],
  ])('page %i of size %i with %i rows', (page, size, total, label) => {
    expect(rangeLabel(page, size, total)).toBe(label);
  });
});

describe('pageSizeFrom', () => {
  it.each([null, '', '7', 'abc', '5000'])('falls back to the smallest size for %s', (value) => {
    expect(pageSizeFrom(value)).toBe(PAGE_SIZES[0]);
  });

  it('accepts an offered size', () => {
    expect(pageSizeFrom('100')).toBe(100);
  });
});
