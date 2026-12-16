import { DateTime, IANAZone } from 'luxon';

export const isValidTimeZone = (zone: string): boolean => IANAZone.isValidZone(zone);

export function localDate(instant: Date, zone: string): string {
  return DateTime.fromJSDate(instant, { zone }).toISODate() as string;
}

export function localYear(instant: Date, zone: string): number {
  return DateTime.fromJSDate(instant, { zone }).year;
}
