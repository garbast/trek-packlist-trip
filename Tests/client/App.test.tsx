// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/client/app';
import { setLanguage } from '../../src/client/i18n';

let invoke: ReturnType<typeof vi.fn>;

const members = [{ userId: 7, name: 'Ben', assignment: null, progress: null }];
const packView = {
  memberId: 7, memberName: 'Ben', canTick: true, canChange: false, state: 'none', packedItemIds: [], list: null,
};

beforeEach(() => {
  invoke = vi.fn(async (path: string) => {
    if (path === '/overview') return { ok: true, data: { members } };
    if (path === '/packView') return { ok: true, data: packView };
    return { ok: false, error: 'internal' };
  });
  (globalThis as { trek?: unknown }).trek = {
    invoke,
    session: { get: async () => undefined, set: async () => undefined },
    onContext: (cb: (ctx: unknown) => void) => {
      cb({ tripId: '1', userId: '7', locale: 'en-US' });
      return () => {};
    },
  };
});

afterEach(() => {
  cleanup();
  setLanguage('en');
  delete (globalThis as { trek?: unknown }).trek;
});

const count = (path: string) => invoke.mock.calls.filter(([p]) => p === path).length;

describe('App refresh', () => {
  it('reloads the sidebar and the pack view via the Refresh button', async () => {
    render(<App />);
    await waitFor(() => expect(count('/packView')).toBe(1));
    expect(count('/overview')).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(count('/overview')).toBe(2));
    await waitFor(() => expect(count('/packView')).toBe(2));
  });

  it('reloads both on visibilitychange', async () => {
    render(<App />);
    await waitFor(() => expect(count('/packView')).toBe(1));
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(count('/overview')).toBe(2));
    await waitFor(() => expect(count('/packView')).toBe(2));
  });
});
