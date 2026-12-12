import { describe, expect, it, vi } from 'vitest';
import { createMockHost } from 'trek-plugin-sdk/testing';
import def from '../../src/server/index';

const user = { id: 7, username: 'u', isAdmin: false };

function setup(
  exportsMap: Record<string, (args: unknown) => unknown> | undefined,
  config: Record<string, string> = { bridgeSecret: 's3cret' },
) {
  const host = createMockHost({
    config,
    actingUserId: 7,
    ...(exportsMap ? { pluginExports: { 'trek-packlist': exportsMap } } : {}),
  });
  return { host, plugin: host.run(def) };
}


describe('bridge routes', () => {
  it('forwards secret and req.user.id, never an id from the body', async () => {
    const tripOverview = vi.fn(() => ({ members: [] }));
    const { plugin } = setup({ tripOverview });
    const res = await plugin.route(
      { method: 'POST', path: '/overview' },
      { body: { input: { tripId: 3, userId: 99, secret: 'evil', currency: 'XXX' } }, user },
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, data: { members: [] } });
    expect(tripOverview).toHaveBeenCalledWith({ secret: 's3cret', userId: 7, currency: undefined, tripId: 3 });
  });

  it('passes the currency through', async () => {
    const assignableLists = vi.fn(() => []);
    const { plugin } = setup({ assignableLists });
    await plugin.route({ method: 'POST', path: '/assignableLists' }, { body: { currency: 'USD', input: {} }, user });
    expect(assignableLists).toHaveBeenCalledWith(expect.objectContaining({ currency: 'USD', userId: 7 }));
  });

  it('returns not_configured without calling the core when the secret is unset', async () => {
    const tripOverview = vi.fn(() => ({ members: [] }));
    const { plugin } = setup({ tripOverview }, {});
    const res = await plugin.route({ method: 'POST', path: '/overview' }, { body: { input: { tripId: 1 } }, user });
    expect(res.body).toEqual({ ok: false, error: 'not_configured' });
    expect(tripOverview).not.toHaveBeenCalled();
  });

  it('returns forbidden when there is no authenticated user', async () => {
    const tripOverview = vi.fn(() => ({ members: [] }));
    const { plugin } = setup({ tripOverview });
    const res = await plugin.route({ method: 'POST', path: '/overview' }, { body: { input: { tripId: 1 } }, user: null });
    expect(res.body).toEqual({ ok: false, error: 'forbidden' });
    expect(tripOverview).not.toHaveBeenCalled();
  });

  it('maps bridge_secret_mismatch to secret_mismatch', async () => {
    const { plugin } = setup({ packView: () => ({ error: 'bridge_secret_mismatch', message: 'x' }) });
    const res = await plugin.route({ method: 'POST', path: '/packView' }, { body: { input: { tripId: 1, memberId: 2 } }, user });
    expect(res.body).toEqual({ ok: false, error: 'secret_mismatch' });
  });

  it('maps bridge_not_configured to not_configured', async () => {
    const { plugin } = setup({ packView: () => ({ error: 'bridge_not_configured', message: 'x' }) });
    const res = await plugin.route({ method: 'POST', path: '/packView' }, { body: { input: { tripId: 1, memberId: 2 } }, user });
    expect(res.body).toEqual({ ok: false, error: 'not_configured' });
  });

  it.each(['forbidden', 'not_found', 'bad_request'])('maps %s through', async (error) => {
    const { plugin } = setup({ assignList: () => ({ error, message: 'x' }) });
    const res = await plugin.route({ method: 'POST', path: '/assignList' }, { body: { input: { tripId: 1, listId: 'l' } }, user });
    expect(res.body).toEqual({ ok: false, error });
  });

  it.each([
    'plugin trek-packlist is not active',
    'plugin trek-packlist-trip does not declare trek-packlist as a satisfied dependency',
    'plugin trek-packlist does not export "packView"',
  ])('maps the host refusal "%s" to core_unavailable', async (message) => {
    const { plugin } = setup({ packView: () => { throw new Error(message); } });
    const res = await plugin.route({ method: 'POST', path: '/packView' }, { body: { input: { tripId: 1, memberId: 2 } }, user });
    expect(res.body).toEqual({ ok: false, error: 'core_unavailable' });
  });

  it('maps a missing export entry to core_unavailable', async () => {
    const { plugin } = setup(undefined);
    const res = await plugin.route({ method: 'POST', path: '/overview' }, { body: { input: { tripId: 1 } }, user });
    expect(res.body).toEqual({ ok: false, error: 'core_unavailable' });
  });

  it('maps a timeout to internal', async () => {
    const { host, plugin } = setup({ packView: () => { throw new Error('plugin export packView timed out after 5000ms'); } });
    const res = await plugin.route({ method: 'POST', path: '/packView' }, { body: { input: { tripId: 1, memberId: 2 } }, user });
    expect(res.body).toEqual({ ok: false, error: 'internal' });
    expect(host.logs.some((l) => l.level === 'error')).toBe(true);
  });

  it('answers HTTP 200 with the envelope in every case', async () => {
    const cases: Array<[string, Record<string, (a: unknown) => unknown> | undefined, Record<string, string>, unknown, boolean]> = [
      ['ok', { tripOverview: () => ({ members: [] }) }, { bridgeSecret: 's' }, { tripId: 1 }, true],
      ['not_configured', { tripOverview: () => ({ members: [] }) }, {}, { tripId: 1 }, false],
      ['secret_mismatch', { tripOverview: () => ({ error: 'bridge_secret_mismatch', message: '' }) }, { bridgeSecret: 's' }, { tripId: 1 }, false],
      ['forbidden', { tripOverview: () => ({ error: 'forbidden', message: '' }) }, { bridgeSecret: 's' }, { tripId: 1 }, false],
      ['core_unavailable', undefined, { bridgeSecret: 's' }, { tripId: 1 }, false],
      ['internal', { tripOverview: () => { throw new Error('boom'); } }, { bridgeSecret: 's' }, { tripId: 1 }, false],
      ['bad_request', { tripOverview: () => ({ members: [] }) }, { bridgeSecret: 's' }, { tripId: 'x' }, false],
    ];
    for (const [error, exportsMap, config, input, ok] of cases) {
      const { plugin } = setup(exportsMap, config);
      const res = await plugin.route({ method: 'POST', path: '/overview' }, { body: { input }, user });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject(ok ? { ok: true } : { ok: false, error });
    }
  });

  it('logs and returns internal on an unexpected throw without leaking the secret', async () => {
    const { host, plugin } = setup({ setPacked: () => { throw new Error('boom s3cret'); } });
    const res = await plugin.route(
      { method: 'POST', path: '/setPacked' },
      { body: { input: { tripId: 1, itemId: 'i', packed: true } }, user },
    );
    expect(res.body).toEqual({ ok: false, error: 'internal' });
    const errors = host.logs.filter((l) => l.level === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0]!.msg).toContain('setPacked');
    expect(errors[0]!.msg).not.toContain('s3cret');
  });

  it('returns internal for a malformed core result', async () => {
    for (const bad of ['str', null, { error: 'weird', message: 'x' }]) {
      const { plugin } = setup({ tripOverview: () => bad });
      const res = await plugin.route({ method: 'POST', path: '/overview' }, { body: { input: { tripId: 1 } }, user });
      expect(res.body).toEqual({ ok: false, error: 'internal' });
    }
  });

  it('rejects a non-numeric tripId with bad_request', async () => {
    const tripOverview = vi.fn(() => ({ members: [] }));
    const { plugin } = setup({ tripOverview });
    for (const tripId of ['abc', -1, 0, 1.5, null, '', '0x10', '1e3', ' 12 ', '12.5', '-3']) {
      const res = await plugin.route({ method: 'POST', path: '/overview' }, { body: { input: { tripId } }, user });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: false, error: 'bad_request' });
    }
    const res = await plugin.route({ method: 'POST', path: '/overview' }, { body: null, user });
    expect(res.body).toEqual({ ok: false, error: 'bad_request' });
    expect(tripOverview).not.toHaveBeenCalled();
  });

  it('accepts tripId "12" as 12', async () => {
    const tripOverview = vi.fn(() => ({ members: [] }));
    const { plugin } = setup({ tripOverview });
    await plugin.route({ method: 'POST', path: '/overview' }, { body: { input: { tripId: '12' } }, user });
    expect(tripOverview).toHaveBeenCalledWith(expect.objectContaining({ tripId: 12 }));
  });

  it('routes all five paths to their exports and validates input', async () => {
    const fns = {
      tripOverview: vi.fn(() => ({ members: [] })),
      packView: vi.fn(() => ({ error: 'not_found', message: '' })),
      assignableLists: vi.fn(() => []),
      assignList: vi.fn(() => ({ ok: true })),
      setPacked: vi.fn(() => ({ ok: true })),
    };
    const { plugin } = setup(fns);
    const bodies: Record<string, unknown> = {
      '/overview': { tripId: 1 },
      '/packView': { tripId: 1, memberId: 2 },
      '/assignableLists': {},
      '/assignList': { tripId: 1, listId: 'l' },
      '/setPacked': { tripId: 1, itemId: 'i', packed: false },
    };
    for (const [path, input] of Object.entries(bodies)) {
      const res = await plugin.route({ method: 'POST', path }, { body: { input }, user });
      expect(res.status).toBe(200);
    }
    for (const fn of Object.values(fns)) expect(fn).toHaveBeenCalledTimes(1);
    expect(fns.setPacked).toHaveBeenCalledWith(expect.objectContaining({ packed: false, itemId: 'i' }));
    const bad = await plugin.route({ method: 'POST', path: '/setPacked' }, { body: { input: { tripId: 1, itemId: 'i', packed: 'yes' } }, user });
    expect(bad.body).toEqual({ ok: false, error: 'bad_request' });
  });
});
