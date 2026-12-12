import { formatMoney } from '../shared/money';
import { formatWeight } from '../shared/units';
import type { TripCtx } from './context';

export const weight = (cg: number, ctx: TripCtx): string => formatWeight(cg, ctx.system, ctx.locale);

export const money = (cents: number, currency: string, ctx: TripCtx): string =>
  formatMoney(cents, currency, ctx.locale);
