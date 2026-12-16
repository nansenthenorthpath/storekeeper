import { localDate } from '../../../common/time/local-date';
import { isExpiredOn } from './fefo';

export function isExpired(expiresOn: string | null, instant: Date, timeZone: string): boolean {
  return isExpiredOn(expiresOn, localDate(instant, timeZone));
}
