import type { TrekHostContext } from './trek';
import { pickLanguage, type Language } from './i18n';

export interface TripCtx {
  tripId: number | null;
  userId: number | null;
  locale: string;
  lang: Language;
  system: 'metric' | 'imperial';
  currency: string | null;
  dir: 'ltr' | 'rtl';
  /**
   * Rows instead of tables and member chips instead of the sidebar: the host's phone layout,
   * or (set by the shell) a frame too narrow for the table, such as a tablet in portrait.
   */
  compact: boolean;
}

function parseId(value: unknown): number | null {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !/^\d+$/.test(text)) return null;
  const id = Number(text);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function normalizeContext(raw: TrekHostContext): TripCtx {
  const currency = raw.formats?.currency;
  return {
    tripId: parseId(raw.tripId),
    userId: parseId(raw.userId),
    locale: raw.formats?.locale ?? raw.locale ?? 'en',
    lang: pickLanguage(raw.locale ?? raw.formats?.locale),
    system: raw.formats?.distanceUnit === 'imperial' ? 'imperial' : 'metric',
    currency: typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) ? currency : null,
    dir: raw.dir === 'rtl' ? 'rtl' : 'ltr',
    compact: raw.viewport?.formFactor === 'phone',
  };
}
