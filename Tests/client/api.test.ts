import { afterEach, describe, expect, it, vi } from 'vitest';
import { call } from '../../src/client/api';
import type { TripCtx } from '../../src/client/context';

const ctx: TripCtx = {
  tripId: 3, userId: 7, locale: 'en', lang: 'en', system: 'metric', currency: 'CHF', dir: 'ltr', compact: false,
};

function stub(invoke: (sub: string, opts: { method: string; body: unknown }) => Promise<unknown>) {
  (globalThis as { trek?: unknown }).trek = { invoke };
}

afterEach(() => {
  delete (globalThis as { trek?: unknown }).trek;
});

describe('call', () => {
  it('call posts currency and input', async () => {
    const invoke = vi.fn().mockResolvedValue({ ok: true, data: { a: 1 } });
    stub(invoke);
    await expect(call('overview', { tripId: 3 }, ctx)).resolves.toEqual({ ok: true, data: { a: 1 } });
    expect(invoke).toHaveBeenCalledWith('/overview', {
      method: 'POST',
      body: { currency: 'CHF', input: { tripId: 3 } },
    });
  });

  it('returns an error envelope as-is', async () => {
    stub(() => Promise.resolve({ ok: false, error: 'forbidden' }));
    await expect(call('packView', {}, ctx)).resolves.toEqual({ ok: false, error: 'forbidden' });
  });

  it('call turns a rejected invoke into internal', async () => {
    stub(() => Promise.reject(new Error('boom')));
    await expect(call('setPacked', {}, ctx)).resolves.toEqual({ ok: false, error: 'internal' });
  });

  it('turns a non-envelope value into internal', async () => {
    stub(() => Promise.resolve({ data: 1 }));
    await expect(call('overview', {}, ctx)).resolves.toEqual({ ok: false, error: 'internal' });
  });
});
