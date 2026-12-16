import type { Status } from '../lib/status';
import { BlockedIcon, WarningIcon } from './icons';

export function Pill({ status }: { status: Status }) {
  return (
    <span className={`pill pill-${status.tone}${status.struck ? ' pill-struck' : ''}`}>
      {status.tone === 'danger' && <BlockedIcon />}
      {status.tone === 'warn' && <WarningIcon size={12} />}
      {status.label}
    </span>
  );
}
