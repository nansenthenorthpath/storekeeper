import { Decimal } from 'decimal.js';

export type DecimalLike = { toString(): string } | string | number;

export const dec = (value: DecimalLike): Decimal => new Decimal(value.toString());
export const fmt = (value: DecimalLike): string => dec(value).toFixed();

export const QTY_PATTERN = /^\d{1,11}(\.\d{1,3})?$/;
export const MONEY_PATTERN = /^\d{1,12}(\.\d{1,2})?$/;
