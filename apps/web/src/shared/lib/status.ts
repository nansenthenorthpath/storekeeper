import { text } from '../i18n/text';

export type Tone = 'ok' | 'warn' | 'danger' | 'neutral';

export interface Status {
  tone: Tone;
  label: string;
  struck?: boolean;
}

type DocumentStatusValue = keyof typeof text.status.document;

const t = text.status;
const EXPIRY_WARNING_DAYS = 30;

export function stockStatus({ available, belowMin }: { available: string; belowMin: boolean }): Status {
  if (available.startsWith('-') || /^0(\.0*)?$/.test(available)) return { tone: 'danger', label: t.stock.none };
  if (belowMin) return { tone: 'warn', label: t.stock.low };
  return { tone: 'ok', label: t.stock.ok };
}

export const reservedStatus: Status = { tone: 'neutral', label: t.stock.reserved };
export const inTransitStatus: Status = { tone: 'neutral', label: t.stock.inTransit };

export function expiryStatus(lot: { expiresOn: string | null; expired: boolean }, timeZone: string, now = new Date()): Status | null {
  if (lot.expired) return { tone: 'danger', label: t.expiry.expired };
  if (!lot.expiresOn) return null;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const days = (Date.parse(lot.expiresOn) - Date.parse(today)) / 86_400_000;
  return days <= EXPIRY_WARNING_DAYS ? { tone: 'warn', label: t.expiry.soon } : null;
}

const DOCUMENT_TONES: Record<DocumentStatusValue, Tone> = {
  DRAFT: 'neutral',
  RESERVED: 'neutral',
  PENDING_APPROVAL: 'warn',
  IN_TRANSIT: 'neutral',
  POSTED: 'ok',
  CANCELLED: 'neutral',
};

export function documentStatus(status: DocumentStatusValue): Status {
  return { tone: DOCUMENT_TONES[status], label: t.document[status], struck: status === 'CANCELLED' };
}

export function cellStatus(cell: { isBlocked: boolean }): Status | null {
  return cell.isBlocked ? { tone: 'danger', label: t.cell.blocked } : null;
}
