import { progressOf } from './progress';

const job = { status: 'PARSING', totalRows: 0, processedRows: 0, error: null } as const;

describe('progressOf', () => {
  it('waits in the queue before the worker picks the file up', () => {
    expect(progressOf({ ...job, status: 'UPLOADED' })).toEqual({ done: false, percent: null, label: 'Waiting to start' });
  });
  it('shows rows read out of the total', () => {
    expect(progressOf({ ...job, totalRows: 2000, processedRows: 500 })).toEqual({ done: false, percent: 25, label: 'Reading rows: 500 of 2,000' });
  });
  it('is finished when ready', () => {
    expect(progressOf({ ...job, status: 'READY', totalRows: 7, processedRows: 7 })).toEqual({ done: true, percent: 100, label: '7 rows read' });
  });
  it('shows the reason when the file could not be imported', () => {
    expect(progressOf({ ...job, status: 'FAILED', error: 'The file has more than 10,000 rows' })).toEqual({ done: true, percent: null, label: 'The file has more than 10,000 rows' });
  });
});
