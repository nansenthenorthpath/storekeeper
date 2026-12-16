export interface ImportState {
  status: 'UPLOADED' | 'PARSING' | 'READY' | 'FAILED';
  totalRows: number;
  processedRows: number;
  error: string | null;
}

export function progressOf(job: ImportState): { done: boolean; percent: number | null; label: string } {
  const n = (value: number) => value.toLocaleString('en-US');
  if (job.status === 'FAILED') return { done: true, percent: null, label: job.error ?? 'The file could not be imported' };
  if (job.status === 'READY') return { done: true, percent: 100, label: `${n(job.totalRows)} ${job.totalRows === 1 ? 'row' : 'rows'} read` };
  if (!job.totalRows) return { done: false, percent: null, label: 'Waiting to start' };
  return { done: false, percent: Math.floor((job.processedRows / job.totalRows) * 100), label: `Reading rows: ${n(job.processedRows)} of ${n(job.totalRows)}` };
}
