import { canTransition, displayNumber } from './state-machine';

describe('canTransition', () => {
  it.each([
    ['RECEIPT', 'DRAFT', 'POSTED', true],
    ['RECEIPT', 'DRAFT', 'RESERVED', false],
    ['SHIPMENT', 'DRAFT', 'RESERVED', true],
    ['SHIPMENT', 'RESERVED', 'DRAFT', true],
    ['WRITE_OFF', 'DRAFT', 'PENDING_APPROVAL', true],
    ['WRITE_OFF', 'PENDING_APPROVAL', 'POSTED', true],
    ['TRANSFER', 'DRAFT', 'POSTED', false],
    ['TRANSFER', 'DRAFT', 'IN_TRANSIT', true],
    ['TRANSFER', 'IN_TRANSIT', 'POSTED', true],
    ['RECEIPT', 'POSTED', 'CANCELLED', true],
    ['RECEIPT', 'POSTED', 'DRAFT', false],
    ['RECEIPT', 'CANCELLED', 'POSTED', false],
  ] as const)('%s %s -> %s is %s', (type, from, to, expected) => {
    expect(canTransition(type, from, to)).toBe(expected);
  });
});

describe('displayNumber', () => {
  it('pads the number', () => {
    expect(displayNumber('RECEIPT', 2026, 42)).toBe('RCP-2026-000042');
  });
});
