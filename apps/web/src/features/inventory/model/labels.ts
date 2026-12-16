import type { Status } from '../../../shared/lib/status';

export const INVENTORY_STATUS: Record<'ACTIVE' | 'COMPLETED' | 'CANCELLED', Status> = {
  ACTIVE: { tone: 'warn', label: 'In progress' },
  COMPLETED: { tone: 'ok', label: 'Completed' },
  CANCELLED: { tone: 'neutral', label: 'Cancelled' },
};

export const CELL_STATUS: Record<'PENDING' | 'COUNTED' | 'EXCLUDED', Status> = {
  PENDING: { tone: 'neutral', label: 'Not counted' },
  COUNTED: { tone: 'ok', label: 'Counted' },
  EXCLUDED: { tone: 'neutral', label: 'Excluded' },
};
