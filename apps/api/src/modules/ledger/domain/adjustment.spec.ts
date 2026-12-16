import { Decimal } from 'decimal.js';
import { planAdjustment } from './adjustment';

const d = (v: string) => new Decimal(v);
const lot = (lotId: string, qty: string, cost: string, day: number, reserved = '0') => ({ lotId, qty: d(qty), reserved: d(reserved), unitCost: d(cost), createdAt: new Date(2026, 0, day) });
const show = (r: ReturnType<typeof planAdjustment>) => r.kind === 'ok' ? r.picks.map((p) => `${p.lotId} ${p.qty} @${p.unitCost}`) : r;

describe('planAdjustment', () => {
  it('takes a shortage from the oldest lots first, each at its own cost', () => {
    expect(show(planAdjustment(d('-7'), [lot('new', '10', '8', 2), lot('old', '5', '3', 1)]))).toEqual(['old -5 @3', 'new -2 @8']);
  });
  it('puts a surplus on the newest lot', () => {
    expect(show(planAdjustment(d('4'), [lot('new', '1', '8', 2), lot('old', '5', '3', 1)]))).toEqual(['new 4 @8']);
  });
  it('asks for a cost when there is no lot to put a surplus on', () => {
    expect(planAdjustment(d('4'), [])).toEqual({ kind: 'needs-cost' });
  });
  it('never takes reserved stock and reports what was available', () => {
    expect(planAdjustment(d('-7'), [lot('a', '10', '3', 1, '6')])).toEqual({ kind: 'short', available: '4' });
  });
  it('plans nothing for a zero difference', () => {
    expect(show(planAdjustment(d('0'), [lot('a', '10', '3', 1)]))).toEqual([]);
  });
  it('is exact for kilograms', () => {
    expect(show(planAdjustment(d('-0.3'), [lot('a', '0.1', '1', 1), lot('b', '0.2', '1', 2)]))).toEqual(['a -0.1 @1', 'b -0.2 @1']);
  });
});
