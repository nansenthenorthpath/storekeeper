import { cellStatus, documentStatus, expiryStatus, stockStatus } from './status';

describe('stockStatus', () => {
  it.each([
    ['0', false, 'danger', 'Out of stock'],
    ['-1', false, 'danger', 'Out of stock'],
    ['0', true, 'danger', 'Out of stock'],
    ['7', true, 'warn', 'Low'],
    ['0.001', false, 'ok', 'In stock'],
    ['12', false, 'ok', 'In stock'],
  ])('available %s, belowMin %s', (available, belowMin, tone, label) => {
    expect(stockStatus({ available, belowMin })).toEqual({ tone, label });
  });
});

describe('expiryStatus', () => {
  const now = new Date('2026-12-16T03:30:00Z');
  const at = (expiresOn: string | null, expired = false) => expiryStatus({ expiresOn, expired }, 'America/New_York', now);

  it('trusts the server on whether a lot is expired', () => {
    expect(at('2099-01-01', true)).toEqual({ tone: 'danger', label: 'Expired' });
  });

  it('warns up to and including 30 days ahead, counted from the warehouse local date', () => {
    expect(at('2027-01-14')).toEqual({ tone: 'warn', label: 'Expiring' });
    expect(at('2027-01-15')).toBeNull();
  });

  it('says nothing for a lot without an expiry date', () => {
    expect(at(null)).toBeNull();
  });
});

describe('documentStatus', () => {
  it.each([
    ['DRAFT', 'neutral', 'Draft'],
    ['RESERVED', 'neutral', 'Reserved'],
    ['PENDING_APPROVAL', 'warn', 'Awaiting approval'],
    ['IN_TRANSIT', 'neutral', 'In transit'],
    ['POSTED', 'ok', 'Posted'],
    ['CANCELLED', 'neutral', 'Reversed'],
  ] as const)('%s', (status, tone, label) => {
    expect(documentStatus(status)).toMatchObject({ tone, label });
  });

  it('strikes through a reversed document', () => {
    expect(documentStatus('CANCELLED').struck).toBe(true);
  });
});

describe('cellStatus', () => {
  it('marks only blocked cells', () => {
    expect(cellStatus({ isBlocked: true })).toEqual({ tone: 'danger', label: 'Blocked' });
    expect(cellStatus({ isBlocked: false })).toBeNull();
  });
});
