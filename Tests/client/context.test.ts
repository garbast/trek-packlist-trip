import { describe, expect, it } from 'vitest';
import { normalizeContext } from '../../src/client/context';

describe('normalizeContext', () => {
  it('normalizeContext parses string ids and maps imperial', () => {
    expect(
      normalizeContext({
        tripId: '12', userId: '7', locale: 'de-AT', dir: 'rtl',
        formats: { distanceUnit: 'imperial', locale: 'en-US', currency: 'USD' },
      }),
    ).toEqual({
      tripId: 12, userId: 7, locale: 'en-US', lang: 'de', system: 'imperial', currency: 'USD', dir: 'rtl', compact: false,
    });
  });

  it('drops an invalid currency', () => {
    expect(normalizeContext({ tripId: '1', userId: '1', formats: { currency: 'euro' } }).currency).toBeNull();
  });

  it('defaults for missing values', () => {
    expect(normalizeContext({ tripId: null, userId: null })).toEqual({
      tripId: null, userId: null, locale: 'en', lang: 'en', system: 'metric', currency: null, dir: 'ltr', compact: false,
    });
  });

  it('turns the phone form factor into the compact layout', () => {
    expect(normalizeContext({ tripId: '1', userId: '1', viewport: { formFactor: 'phone' } }).compact).toBe(true);
    expect(normalizeContext({ tripId: '1', userId: '1', viewport: { formFactor: 'desktop' } }).compact).toBe(false);
  });

  it('rejects non-numeric ids', () => {
    expect(normalizeContext({ tripId: 'abc', userId: '0x1' }).tripId).toBeNull();
    expect(normalizeContext({ tripId: 'abc', userId: '0x1' }).userId).toBeNull();
  });
});
