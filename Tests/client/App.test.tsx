// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/client/app';
import { clearReadCache } from '../../src/client/api';
import { setLanguage } from '../../src/client/i18n';
import { offline } from '../../src/client/offline';

let invoke: ReturnType<typeof vi.fn>;
let visibilityHandlers: Array<(visible: boolean) => void>;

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
  visibilityHandlers = [];
  (globalThis as { trek?: unknown }).trek = {
    invoke,
    onVisibility: (cb: (visible: boolean) => void) => {
      visibilityHandlers.push(cb);
      return () => visibilityHandlers.splice(visibilityHandlers.indexOf(cb), 1);
    },
    session: { get: async () => undefined, set: async () => undefined },
    onContext: (cb: (ctx: unknown) => void) => {
      cb({ tripId: '1', userId: '7', locale: 'en-US' });
      return () => {};
    },
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  offline.reset();
  clearReadCache();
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

describe('App ticks', () => {
  const entry = (itemId: string, name: string) => ({
    itemId, name, manufacturer: '', product: '', quantity: 1, wornQuantity: 0, weightCg: 100, lineWeightCg: 100,
    price: null, owner: null, itemEditable: true, archived: false,
  });
  const noPrice = { converted: null, perCurrency: [] };
  const okView = (packed: string[]) => ({
    memberId: 7, memberName: 'Ben', canTick: true, canChange: false, state: 'ok', packedItemIds: packed,
    list: {
      id: 'l1', name: 'Alps', description: '', ownerId: 7, ownerName: 'Ben', isOwner: true, canEdit: true,
      ownerClosetId: null,
      groups: [{ name: null, weightCg: 200, price: noPrice, entries: [entry('a', 'Tent'), entry('b', 'Stove')] }],
      totals: { weightCg: 200, wornCg: 0, packCg: 200, price: noPrice },
    },
  });
  let packed: string[];
  let release: () => void;

  beforeEach(() => {
    packed = [];
    release = () => {};
    invoke.mockImplementation(async (path: string, init: { body: { input: { itemId: string } } }) => {
      if (path === '/overview') {
        return {
          ok: true,
          data: {
            members: [
              { userId: 7, name: 'Ben', assignment: { listId: 'l1', listName: 'Alps', available: true },
                progress: { packed: packed.length, total: 2 } },
            ],
          },
        };
      }
      if (path === '/packView') return { ok: true, data: okView([...packed]) };
      if (path === '/setPacked') {
        return new Promise((resolve) => {
          release = () => {
            packed.push(init.body.input.itemId);
            resolve({ ok: true, data: { ok: true } });
          };
        });
      }
      return { ok: false, error: 'internal' };
    });
  });

  const bars = (name: string) => screen.queryAllByRole('progressbar', { name });

  it('moves the sidebar progress with a tick before the server answers', async () => {
    render(<App />);
    await screen.findByText('Alps');
    await waitFor(() => expect(bars('0 of 2 packed')).toHaveLength(2));
    fireEvent.click(screen.getByLabelText('Tent'));
    await waitFor(() => expect(count('/setPacked')).toBe(1));
    expect(bars('1 of 2 packed')).toHaveLength(2);
    release();
  });

  it('own chip counts queued ticks offline', async () => {
    render(<App />);
    await screen.findByText('Alps');
    await waitFor(() => expect(bars('0 of 2 packed')).toHaveLength(2));
    invoke.mockImplementation(() => Promise.reject(Object.assign(new Error('Network Error'), { code: 'error' })));
    offline.markOffline();
    fireEvent.click(screen.getByLabelText('Tent'));
    await waitFor(() => expect(bars('1 of 2 packed')).toHaveLength(2));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await new Promise((r) => setTimeout(r, 0));
    expect(bars('1 of 2 packed')).toHaveLength(2);
  });

  it('names refused ticks in one dialog', async () => {
    invoke.mockImplementation(async (path: string) => {
      if (path === '/overview') return { ok: true, data: { members } };
      if (path === '/packView') return { ok: true, data: okView([]) };
      return { ok: false, error: 'forbidden' };
    });
    render(<App />);
    await screen.findByText('Alps');
    fireEvent.click(screen.getByLabelText('Tent'));
    const dialog = await screen.findByRole('dialog', { name: 'Some changes could not be saved' });
    expect(dialog.textContent).toContain('Tent');
  });

  it('reloads the pack view and the sidebar once each after a tick', async () => {
    render(<App />);
    await screen.findByText('Alps');
    fireEvent.click(screen.getByLabelText('Tent'));
    await waitFor(() => expect(count('/setPacked')).toBe(1));
    release();
    await waitFor(() => expect(count('/overview')).toBe(2));
    await waitFor(() => expect(count('/packView')).toBe(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(count('/packView')).toBe(2);
    expect(bars('1 of 2 packed')).toHaveLength(2);
  });
});

describe('App polling', () => {
  const setDocumentHidden = (hidden: boolean) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  });

  afterEach(() => {
    delete (document as { visibilityState?: unknown }).visibilityState;
  });

  const tick = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  it('reloads the sidebar and the pack view every 30 seconds', async () => {
    render(<App />);
    await waitFor(() => expect(count('/packView')).toBe(1));
    tick(29_999);
    expect(count('/overview')).toBe(1);
    tick(1);
    await waitFor(() => expect(count('/overview')).toBe(2));
    await waitFor(() => expect(count('/packView')).toBe(2));
    tick(30_000);
    await waitFor(() => expect(count('/overview')).toBe(3));
  });

  it('does not poll while the document is hidden', async () => {
    render(<App />);
    await waitFor(() => expect(count('/packView')).toBe(1));
    setDocumentHidden(true);
    tick(90_000);
    await new Promise((r) => setTimeout(r, 10));
    expect(count('/overview')).toBe(1);
  });

  it('pauses while the frame is off screen and reloads once it is back', async () => {
    render(<App />);
    await waitFor(() => expect(count('/packView')).toBe(1));
    act(() => visibilityHandlers.forEach((cb) => cb(false)));
    tick(90_000);
    await new Promise((r) => setTimeout(r, 10));
    expect(count('/overview')).toBe(1);
    act(() => visibilityHandlers.forEach((cb) => cb(true)));
    await waitFor(() => expect(count('/overview')).toBe(2));
    tick(30_000);
    await waitFor(() => expect(count('/overview')).toBe(3));
  });

  it('stops polling after unmount', async () => {
    const { unmount } = render(<App />);
    await waitFor(() => expect(count('/packView')).toBe(1));
    unmount();
    tick(60_000);
    await new Promise((r) => setTimeout(r, 10));
    expect(count('/overview')).toBe(1);
    expect(visibilityHandlers).toHaveLength(0);
  });
});

describe('App layout', () => {
  /** Plays a frame of the given width: getBoundingClientRect plus a ResizeObserver that can be fired. */
  function frameOf(width: number) {
    let frameWidth = width;
    const observers: Array<() => void> = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly cb: () => void) {
          observers.push(() => this.cb());
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({ width: frameWidth }) as DOMRect,
    );
    return {
      resize(next: number) {
        frameWidth = next;
        act(() => observers.forEach((fire) => fire()));
      },
    };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('goes compact in a frame too narrow for the table, though the host reports a desktop', async () => {
    const frame = frameOf(800);
    const { container } = render(<App />);
    await waitFor(() => expect(count('/packView')).toBe(1));
    expect(container.querySelector('.gc-shell--compact')).toBeTruthy();
    expect(container.querySelector('.gc-chips')).toBeTruthy();

    frame.resize(1200);
    expect(container.querySelector('.gc-shell--compact')).toBeNull();
    expect(container.querySelector('.gc-chips')).toBeNull();
  });

  it('keeps the wide layout in a wide frame', async () => {
    frameOf(1200);
    const { container } = render(<App />);
    await waitFor(() => expect(count('/packView')).toBe(1));
    expect(container.querySelector('.gc-shell--compact')).toBeNull();
    expect(screen.getByText('In this trip')).toBeTruthy();
  });
});

describe('App offline queue', () => {
  it('restores the queued ticks from the session on mount', async () => {
    const get = vi.fn(async () => undefined);
    (globalThis as { trek: { session: { get: unknown } } }).trek.session.get = get;
    render(<App />);
    await waitFor(() => expect(get).toHaveBeenCalledWith('pending'));
  });
});
