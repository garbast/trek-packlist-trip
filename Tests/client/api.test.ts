// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { call, clearReadCache, probeServer, sendEdit } from '../../src/client/api';
import { offline } from '../../src/client/offline';
import type { TripCtx } from '../../src/client/context';

const ctx: TripCtx = {
  tripId: 3, userId: 7, locale: 'en', lang: 'en', system: 'metric', currency: 'CHF', dir: 'ltr', compact: false,
};

function stub(invoke: (sub: string, opts: { method: string; body: unknown }) => Promise<unknown>) {
  (globalThis as { trek?: unknown }).trek = { invoke };
}

afterEach(() => {
  delete (globalThis as { trek?: unknown }).trek;
  clearReadCache();
  offline.reset();
});

const networkError = () => Promise.reject(Object.assign(new Error('Network Error'), { code: 'error' }));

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

  it('answers offline for a network failure and marks the queue offline', async () => {
    stub(networkError);
    await expect(call('setPacked', {}, ctx)).resolves.toEqual({ ok: false, error: 'offline' });
    expect(offline.state().connection).toBe('offline');
  });

  it('answers a cached read offline with the last success', async () => {
    const invoke = vi.fn().mockResolvedValueOnce({ ok: true, data: { members: [] } }).mockImplementation(networkError);
    stub(invoke);
    await call('overview', { tripId: 3 }, ctx);
    await expect(call('overview', { tripId: 3 }, ctx)).resolves.toEqual({ ok: true, data: { members: [] } });
    await expect(call('overview', { tripId: 4 }, ctx)).resolves.toEqual({ ok: false, error: 'offline' });
  });

  it('does not cache error envelopes or writes', async () => {
    const invoke = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: 'forbidden' })
      .mockResolvedValueOnce({ ok: true, data: { ok: true } })
      .mockImplementation(networkError);
    stub(invoke);
    await call('packView', { tripId: 3, memberId: 7 }, ctx);
    await call('setPacked', { tripId: 3 }, ctx);
    await expect(call('packView', { tripId: 3, memberId: 7 }, ctx)).resolves.toEqual({ ok: false, error: 'offline' });
    await expect(call('setPacked', { tripId: 3 }, ctx)).resolves.toEqual({ ok: false, error: 'offline' });
  });

  it('marks the queue online after a success while offline', async () => {
    stub(networkError);
    await call('overview', {}, ctx);
    stub(() => Promise.resolve({ ok: true, data: {} }));
    await call('overview', {}, ctx);
    expect(offline.state().connection).not.toBe('offline');
  });
});

describe('sendEdit', () => {
  const edit = { key: 'k', op: 'setPacked', input: { tripId: 3, itemId: 'a', packed: true }, label: 'Tent' };

  it('always sends a currency key, as the Gear Closet bridge requires it', async () => {
    const invoke = vi.fn().mockResolvedValue({ ok: true, data: { ok: true } });
    stub(invoke);
    await sendEdit(edit);
    expect(Object.keys(invoke.mock.calls[0]![1].body)).toEqual(['currency', 'input']);
    await call('overview', { tripId: 3 }, ctx);
    await sendEdit(edit);
    expect(invoke.mock.calls[2]![1].body).toEqual({ currency: 'CHF', input: edit.input });
  });

  it('reports ok, offline and rejected', async () => {
    stub(() => Promise.resolve({ ok: true, data: { ok: true } }));
    await expect(sendEdit(edit)).resolves.toBe('ok');
    stub(networkError);
    await expect(sendEdit(edit)).resolves.toBe('offline');
    stub(() => Promise.resolve({ ok: false, error: 'forbidden' }));
    await expect(sendEdit(edit)).resolves.toBe('rejected');
  });
});

describe('probeServer', () => {
  it('ignores the cache', async () => {
    const invoke = vi.fn().mockResolvedValueOnce({ ok: true, data: [] }).mockImplementation(networkError);
    stub(invoke);
    await call('assignableLists', {}, ctx);
    await expect(probeServer()).resolves.toBe(false);
    stub(() => Promise.resolve({ ok: true, data: [] }));
    await expect(probeServer()).resolves.toBe(true);
  });
});
