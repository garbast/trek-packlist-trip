// @vitest-environment jsdom
import { useState } from 'preact/hooks';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeContext } from '../../src/client/context';
import { clearReadCache } from '../../src/client/api';
import { setLanguage } from '../../src/client/i18n';
import { offline } from '../../src/client/offline';
import { PackView, UNDO_MS } from '../../src/client/views/PackView';
import type { EntryView, PackViewResult } from '../../src/shared/types';

const ctx = normalizeContext({ tripId: '1', userId: '7', locale: 'en-US', formats: { currency: 'EUR' } } as never);

const entry = (over: Partial<EntryView> & { itemId: string; name: string }): EntryView => ({
  manufacturer: '',
  product: '',
  quantity: 1,
  wornQuantity: 0,
  weightCg: 10000,
  lineWeightCg: 10000,
  price: null,
  owner: null,
  itemEditable: true,
  archived: false,
  ...over,
});

const eur = (cents: number) => ({ cents, currency: 'EUR' });

function view(over: Partial<PackViewResult> = {}, packed: string[] = []): PackViewResult {
  return {
    memberId: 7,
    memberName: 'Ben',
    canTick: true,
    canChange: true,
    state: 'ok',
    packedItemIds: packed,
    list: {
      id: 'l1',
      name: 'Alps',
      description: '',
      ownerId: 5,
      ownerName: 'Anna',
      isOwner: false,
      canEdit: false,
      ownerClosetId: null,
      groups: [
        {
          name: 'Shelter',
          weightCg: 250000,
          price: { converted: eur(20000), perCurrency: [eur(20000)] },
          entries: [
            entry({
              itemId: 'a',
              name: 'Tent',
              manufacturer: 'MSR',
              product: 'Hubba',
              weightCg: 125000,
              lineWeightCg: 250000,
              quantity: 2,
              price: { original: { cents: 5000, currency: 'USD' }, converted: eur(10000) },
              owner: { userId: 5, name: 'Anna' },
            }),
          ],
        },
        {
          name: null,
          weightCg: 30000,
          price: { converted: null, perCurrency: [eur(1000), { cents: 2000, currency: 'USD' }] },
          entries: [
            entry({ itemId: 'b', name: 'Jacket', quantity: 3, wornQuantity: 1, lineWeightCg: 30000 }),
            entry({ itemId: 'c', name: 'Old Stove', archived: true }),
          ],
        },
      ],
      totals: {
        weightCg: 280000,
        wornCg: 10000,
        packCg: 270000,
        price: { converted: null, perCurrency: [eur(21000), { cents: 2000, currency: 'USD' }] },
      },
    },
    ...over,
  };
}

let invoke: ReturnType<typeof vi.fn>;
let server: PackViewResult;
let setPackedImpl: (input: { itemId: string; packed: boolean }) => Promise<unknown>;

beforeEach(() => {
  server = view({}, ['a']);
  setPackedImpl = async () => ({ ok: true, data: { ok: true } });
  invoke = vi.fn(async (path: string, init: { body: { input: { itemId: string; packed: boolean } } }) => {
    if (path === '/packView') return { ok: true, data: structuredClone(server) };
    if (path === '/setPacked') return setPackedImpl(init.body.input);
    return { ok: false, error: 'internal' };
  });
  (globalThis as { trek?: unknown }).trek = { invoke };
});

afterEach(async () => {
  cleanup();
  setLanguage('en');
  invoke.mockImplementation(async () => ({ ok: true, data: { ok: true } }));
  offline.reset();
  clearReadCache();
  delete (globalThis as { trek?: unknown }).trek;
});

const networkError = () => Promise.reject(Object.assign(new Error('Network Error'), { code: 'error' }));
const goOffline = () => {
  invoke.mockImplementation(networkError);
  offline.markOffline();
};

const renderView = (props: Partial<Parameters<typeof PackView>[0]> = {}) =>
  render(<PackView ctx={ctx} memberId={7} refreshToken={0} onChanged={() => {}} {...props} />);
/** Plays the shell: a saved tick bumps refreshToken, which re-fetches the view. */
function Parent({ onChanged, onProgress }: { onChanged(): void; onProgress?: Parameters<typeof PackView>[0]['onProgress'] }) {
  const [token, setToken] = useState(0);
  return (
    <PackView
      ctx={ctx}
      memberId={7}
      refreshToken={token}
      onChanged={() => {
        onChanged();
        setToken((n) => n + 1);
      }}
      onProgress={onProgress}
    />
  );
}
const renderParent = (onChanged: () => void = () => {}, onProgress?: Parameters<typeof Parent>[0]['onProgress']) =>
  render(<Parent onChanged={onChanged} onProgress={onProgress} />);
const setPackedCalls = () => invoke.mock.calls.filter(([p]) => p === '/setPacked');

describe('PackView', () => {
  it('renders groups, totals, badges and the progress', async () => {
    renderView();
    await screen.findByText('Alps');
    expect(screen.getByRole('region', { name: 'Shelter' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Uncategorized' })).toBeTruthy();
    expect(screen.getByText('archived')).toBeTruthy();
    expect(screen.getByText('Anna')).toBeTruthy();
    expect(screen.getByText('Edit this list on the Gear Closet page')).toBeTruthy();
    // line price = converted 100.00 x 2, unit price (and original) in the tooltip
    const line = screen.getByText('€200.00', { selector: 'span[title]' });
    expect(line.getAttribute('title')).toContain('€100.00');
    expect(line.getAttribute('title')).toContain('$50.00');
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('1');
    expect(screen.getByRole('progressbar').getAttribute('aria-valuemax')).toBe('3');
    expect(screen.getAllByRole('checkbox')).toHaveLength(3);
  });

  it('leaves the original price out of the tooltip when it is in the same currency', async () => {
    const base = view();
    const entries = base.list!.groups[1]!.entries;
    entries[0] = { ...entries[0]!, price: { original: eur(1500), converted: eur(1500) } };
    server = base;
    renderView();
    await screen.findByText('Alps');
    expect(screen.getByText('€45.00', { selector: 'span[title]' }).getAttribute('title')).toBe('Unit price: €15.00');
  });

  // Same table as the Gear Closet list: name, manufacturer / product, qty, worn, weight,
  // price, and the tick in the actions column; group sums and totals share the columns.
  it('lays the groups out like the Gear Closet list, tick in the actions column', async () => {
    const { container } = renderView();
    await screen.findByText('Alps');
    const shelter = screen.getByRole('region', { name: 'Shelter' });
    expect(within(shelter).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Item', 'Manufacturer / product', 'Qty', 'Worn', 'Weight', 'Price', 'Actions',
    ]);
    const texts = (row: HTMLTableRowElement) => [...row.cells].map((c) => c.textContent);
    const tent = screen.getByText('Tent').closest('tr')!;
    expect(texts(tent).slice(1, 6)).toEqual(['MSR / Hubba', '2', '0', '2.50 kg', '€200.00']);
    expect(within(tent.cells[6]!).getByRole('checkbox', { name: 'Tent' })).toBeTruthy();
    expect(tent.cells[6]!.classList.contains('center')).toBe(true);
    expect(within(shelter).getByRole('columnheader', { name: 'Actions' }).classList.contains('center')).toBe(true);
    const jacket = screen.getByText('Jacket').closest('tr')!;
    expect(texts(jacket).slice(2, 4)).toEqual(['3', '1']);

    const sums = (region: HTMLElement) => texts(region.querySelector('tfoot tr')!);
    expect(sums(shelter).slice(1, 3)).toEqual(['2.50 kg', '€200.00']);
    expect(sums(screen.getByRole('region', { name: 'Uncategorized' })).slice(1, 3)).toEqual(['300 g', '€10.00$20.00']);

    const layout = (table: Element | null) => [...(table?.querySelectorAll('colgroup > col') ?? [])].map((c) => c.className);
    const tables = [...container.querySelectorAll('table')];
    expect(tables).toHaveLength(3);
    for (const table of tables) expect(layout(table)).toEqual(layout(tables[0]!));

    const footer = screen.getByRole('contentinfo');
    const total = (label: string) => {
      const tr = [...footer.querySelectorAll('tr')].find((r) => r.cells[0]?.textContent === label)!;
      expect(tr.cells[0]!.colSpan).toBe(4);
      return texts(tr).slice(1, 3);
    };
    expect(total('Total')).toEqual(['2.80 kg', '']);
    expect(total('Worn')).toEqual(['100 g', '']);
    expect(total('Pack weight')).toEqual(['2.70 kg', '']);
    expect(total('Price')).toEqual(['', '€210.00$20.00']);
  });

  // On a phone seven columns do not fit: each entry becomes a two-line row with the tick first.
  describe('in the compact layout', () => {
    const compact = { ...ctx, compact: true };

    it('renders rows instead of tables, tick first', async () => {
      const { container } = renderView({ ctx: compact });
      await screen.findByText('Alps');
      expect(container.querySelector('table')).toBeNull();

      const shelter = screen.getByRole('region', { name: 'Shelter' });
      const tent = within(shelter).getAllByRole('listitem')[0]!;
      expect(tent.firstElementChild!.querySelector('input[type="checkbox"]')).toBeTruthy();
      expect(within(tent).getByRole('checkbox', { name: 'Tent' })).toBeTruthy();
      expect(within(tent).getByText('Anna')).toBeTruthy();
      // No hover on a phone: the unit price (and the original before conversion) is spelled out.
      expect(within(tent).getByText('MSR / Hubba · 2 × €100.00 ($50.00)')).toBeTruthy();
      expect(within(tent).getByText('2.50 kg')).toBeTruthy();
      expect(within(tent).getByText('€200.00', { selector: 'span[title]' })).toBeTruthy();

      const jacket = screen.getByText('Jacket').closest('li')!;
      expect(within(jacket).getByText('3× · 1 worn')).toBeTruthy();
      expect(within(screen.getByText('Old Stove').closest('li')!).getByText('1×')).toBeTruthy();
    });

    it('spells out the unit price only for a foreign currency or more than one piece', async () => {
      const base = view();
      const entries = base.list!.groups[1]!.entries;
      entries[0] = { ...entries[0]!, price: { original: eur(1500), converted: eur(1500) } };
      entries[1] = { ...entries[1]!, quantity: 1, price: { original: eur(800), converted: eur(800) } };
      server = base;
      renderView({ ctx: compact });
      await screen.findByText('Alps');
      expect(within(screen.getByText('Jacket').closest('li')!).getByText('3 × €15.00 · 1 worn')).toBeTruthy();
      expect(within(screen.getByText('Old Stove').closest('li')!).getByText('1×')).toBeTruthy();
      expect(screen.getAllByRole('checkbox')).toHaveLength(3);
    });

    it('ticks an entry from anywhere on its row', async () => {
      renderView({ ctx: compact });
      await screen.findByText('Alps');
      fireEvent.click(screen.getByText('Jacket'));
      await waitFor(() => expect(setPackedCalls()).toHaveLength(1));
      expect(setPackedCalls()[0]![1].body.input).toEqual({ tripId: 1, itemId: 'b', packed: true });
    });

    it('counts packed entries per category and dims them', async () => {
      renderView({ ctx: compact });
      await screen.findByText('Alps');
      const pill = (name: string) => screen.getByRole('region', { name }).querySelector('.trek-countpill')!.textContent;
      expect(pill('Shelter')).toBe('1/1');
      expect(pill('Uncategorized')).toBe('0/2');
      expect(screen.getByText('Tent').closest('.gc-row')!.classList.contains('gc-row--packed')).toBe(true);
      expect(screen.getByText('Jacket').closest('.gc-row')!.classList.contains('gc-row--packed')).toBe(false);
    });

    it('hides packed entries and fully packed categories on demand', async () => {
      renderView({ ctx: compact });
      await screen.findByText('Alps');
      const button = screen.getByRole('button', { name: 'Hide packed' });
      expect(button.closest('.gc-progress')).toBeTruthy();
      fireEvent.click(button);
      expect(screen.getByRole('button', { name: 'Show packed' }).getAttribute('aria-pressed')).toBe('true');
      expect(screen.queryByText('Tent')).toBeNull();
      expect(screen.queryByRole('region', { name: 'Shelter' })).toBeNull();
      expect(screen.getByText('Jacket')).toBeTruthy();
      expect(screen.queryByText('Everything is packed.')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Show packed' }));
      expect(screen.getByText('Tent')).toBeTruthy();
    });

    it('offers to undo a tick that hide packed took away', async () => {
      renderView({ ctx: compact });
      await screen.findByText('Alps');
      fireEvent.click(screen.getByRole('button', { name: 'Hide packed' }));
      fireEvent.click(screen.getByRole('checkbox', { name: 'Jacket' }));
      expect(screen.queryByText('Jacket')).toBeNull();
      const hint = screen.getByRole('status');
      expect(hint.textContent).toContain('Jacket packed');

      fireEvent.click(within(hint).getByRole('button', { name: 'Undo' }));
      expect(screen.queryByRole('status')).toBeNull();
      expect(screen.getByText('Jacket')).toBeTruthy();
      await waitFor(() =>
        expect(setPackedCalls().at(-1)![1].body.input).toEqual({ tripId: 1, itemId: 'b', packed: false }),
      );
    });

    it('lets the undo hint go after a while and never shows it while packed entries stay visible', async () => {
      renderView({ ctx: compact });
      await screen.findByText('Alps');
      fireEvent.click(screen.getByRole('checkbox', { name: 'Old Stove' }));
      expect(screen.queryByRole('status')).toBeNull();

      vi.useFakeTimers();
      try {
        fireEvent.click(screen.getByRole('button', { name: 'Hide packed' }));
        fireEvent.click(screen.getByRole('checkbox', { name: 'Jacket' }));
        expect(screen.getByRole('status')).toBeTruthy();
        act(() => {
          vi.advanceTimersByTime(UNDO_MS);
        });
        expect(screen.queryByRole('status')).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('remembers hide packed per trip in the session', async () => {
      const stored = new Map<string, unknown>([['hidePacked:1', true]]);
      const session = {
        get: vi.fn(async (key: string) => stored.get(key)),
        set: vi.fn(async (key: string, value: unknown) => void stored.set(key, value)),
      };
      (globalThis as { trek?: { session?: unknown } }).trek!.session = session;
      renderView({ ctx: compact });
      await screen.findByText('Alps');
      await screen.findByRole('button', { name: 'Show packed' });
      expect(screen.queryByText('Tent')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Show packed' }));
      expect(session.set).toHaveBeenCalledWith('hidePacked:1', false);
      expect(screen.getByText('Tent')).toBeTruthy();
    });

    it('says so when everything is packed and hidden', async () => {
      server = view({}, ['a', 'b', 'c']);
      renderView({ ctx: compact });
      await screen.findByText('Alps');
      fireEvent.click(screen.getByRole('button', { name: 'Hide packed' }));
      expect(screen.getByText('Everything is packed.')).toBeTruthy();
      expect(screen.queryAllByRole('region')).toHaveLength(0);
    });

    it('puts the hint and the change button on one line', async () => {
      renderView({ ctx: compact });
      await screen.findByText('Alps');
      const line = screen.getByText('Edit this list on the Gear Closet page').parentElement!;
      expect(line.classList.contains('gc-hint-line')).toBe(true);
      expect(within(line).getByRole('button', { name: 'Change list' })).toBeTruthy();
    });

    it('sums each group by weight only and lists the totals', async () => {
      renderView({ ctx: compact });
      await screen.findByText('Alps');
      const sum = (name: string) => screen.getByRole('region', { name }).querySelector('.gc-row-sum')!.textContent;
      expect(sum('Shelter')).toBe('Total2.50 kg');
      expect(sum('Uncategorized')).toBe('Total300 g');

      const footer = screen.getByRole('contentinfo');
      const value = (label: string) => within(footer).getByText(label).nextElementSibling!.textContent;
      expect(value('Total')).toBe('2.80 kg');
      expect(value('Worn')).toBe('100 g');
      expect(value('Pack weight')).toBe('2.70 kg');
      expect(value('Price')).toBe('€210.00$20.00');
    });

    it('keeps the list name and progress in a bar of its own, in both layouts', async () => {
      const bar = () => screen.getByRole('progressbar').closest('.gc-progress')!;
      for (const layout of [compact, ctx]) {
        renderView({ ctx: layout });
        await screen.findByText('Alps');
        // Sticky only holds within its parent, so the bar sits right in the pack view, not in the header.
        expect(bar().parentElement!.tagName).toBe('SECTION');
        expect(within(bar() as HTMLElement).getByText('Alps')).toBeTruthy();
        cleanup();
      }
    });

    it('shows read-only marks in the tick slot', async () => {
      server = view({ canTick: false, memberId: 5 }, ['a']);
      renderView({ ctx: compact, memberId: 5 });
      await screen.findByText('Alps');
      expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
      const tent = screen.getByText('Tent').closest('li')!;
      expect(within(tent).getByRole('img', { name: 'packed' })).toBeTruthy();
      // Nothing to tick, so the row is no label and a tap does nothing.
      expect(tent.querySelector('label')).toBeNull();
    });

    it('ticks like the table does', async () => {
      renderView({ ctx: compact });
      await screen.findByText('Alps');
      fireEvent.click(screen.getByRole('checkbox', { name: 'Jacket' }));
      await waitFor(() => expect(setPackedCalls()).toHaveLength(1));
      expect(setPackedCalls()[0]![1].body.input).toEqual({ tripId: 1, itemId: 'b', packed: true });
    });
  });

  it('counts packed entries per category on the desktop too', async () => {
    renderView();
    await screen.findByText('Alps');
    const pill = (name: string) => screen.getByRole('region', { name }).querySelector('.trek-countpill')!.textContent;
    expect(pill('Shelter')).toBe('1/1');
    expect(pill('Uncategorized')).toBe('0/2');
  });

  it('collapses a category in both layouts and remembers it per trip', async () => {
    const stored = new Map<string, unknown>();
    const session = {
      get: vi.fn(async (key: string) => stored.get(key)),
      set: vi.fn(async (key: string, value: unknown) => void stored.set(key, value)),
    };
    (globalThis as { trek?: { session?: unknown } }).trek!.session = session;
    for (const layout of [ctx, { ...ctx, compact: true }]) {
      stored.clear();
      renderView({ ctx: layout });
      await screen.findByText('Alps');
      const toggle = screen.getByRole('button', { name: 'Shelter' });
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      fireEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(screen.queryByRole('checkbox', { name: 'Tent' })).toBeNull();
      // The header with its count stays, the other categories stay open.
      expect(screen.getByRole('region', { name: 'Shelter' }).querySelector('.trek-countpill')!.textContent).toBe('1/1');
      expect(screen.getByRole('checkbox', { name: 'Jacket' })).toBeTruthy();
      expect(session.set).toHaveBeenLastCalledWith('collapsed:1', ['Shelter']);
      cleanup();

      // A fresh view of the trip starts with the category still collapsed.
      renderView({ ctx: layout });
      await screen.findByText('Alps');
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Shelter' }).getAttribute('aria-expanded')).toBe('false'),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Shelter' }));
      expect(screen.getByRole('checkbox', { name: 'Tent' })).toBeTruthy();
      expect(session.set).toHaveBeenLastCalledWith('collapsed:1', []);
      cleanup();
    }
  });

  it('shows per-currency totals when converted is null', async () => {
    renderView();
    await screen.findByText('Alps');
    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getByText('€210.00')).toBeTruthy();
    expect(within(footer).getByText('$20.00')).toBeTruthy();
    expect(within(footer).getByText('Pack weight')).toBeTruthy();
  });

  it('ticks and lets the parent re-fetch', async () => {
    const onChanged = vi.fn();
    renderParent(onChanged);
    await screen.findByText('Alps');
    server = view({}, ['a', 'b']);
    fireEvent.click(screen.getByLabelText('Jacket'));
    expect((screen.getByLabelText('Jacket') as HTMLInputElement).checked).toBe(true);
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(setPackedCalls()).toHaveLength(1);
    expect(setPackedCalls()[0]![1].body.input).toEqual({ tripId: 1, itemId: 'b', packed: true });
    await waitFor(() => expect(invoke.mock.calls.filter(([p]) => p === '/packView')).toHaveLength(2));
    expect((screen.getByLabelText('Jacket') as HTMLInputElement).checked).toBe(true);
  });

  it('serializes ticks', async () => {
    const resolvers: Array<() => void> = [];
    let inFlight = 0;
    let maxInFlight = 0;
    setPackedImpl = (input) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      return new Promise((resolve) => {
        resolvers.push(() => {
          inFlight--;
          server = view({}, input.packed ? ['a', 'b'] : ['a']);
          resolve({ ok: true, data: { ok: true } });
        });
      });
    };
    renderParent();
    await screen.findByText('Alps');
    const box = () => screen.getByLabelText('Jacket') as HTMLInputElement;
    fireEvent.click(box());
    fireEvent.click(box());
    fireEvent.click(box());
    await waitFor(() => expect(resolvers).toHaveLength(1));
    expect(setPackedCalls()).toHaveLength(1);
    resolvers[0]!();
    // true was already sent; the latest desired value (true) equals it, so nothing more is sent
    await waitFor(() => expect(invoke.mock.calls.filter(([p]) => p === '/packView')).toHaveLength(2));
    expect(maxInFlight).toBe(1);
    await waitFor(() => expect(box().checked).toBe(true));
    expect(setPackedCalls().map(([, init]) => init.body.input.packed)).toEqual([true]);
  });

  it("other member's view is read-only", async () => {
    server = view({ canTick: false, memberId: 5 }, ['a']);
    renderView({ memberId: 5 });
    await screen.findByText('Alps');
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.getAllByText('✓')).toHaveLength(1);
    expect(screen.getAllByRole('img', { name: 'packed' })).toHaveLength(1);
    expect(screen.getAllByRole('img', { name: 'not packed' })).toHaveLength(2);
  });

  it('guest shows no list yet without picker', async () => {
    server = view({ state: 'none', list: null, canTick: false, canChange: false, packedItemIds: [] });
    renderView();
    await screen.findByText('no list yet');
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('shows the unavailable notice', async () => {
    server = view({ state: 'unavailable', list: null, packedItemIds: [] });
    renderView();
    await screen.findByText('list no longer available');
  });

  it('reverts a refused tick and names it for the rejection dialog', async () => {
    setPackedImpl = async () => ({ ok: false, error: 'forbidden' });
    const onChanged = vi.fn();
    renderView({ onChanged });
    await screen.findByText('Alps');
    fireEvent.click(screen.getByLabelText('Jacket'));
    await waitFor(() => expect(offline.state().rejected).toEqual(['Jacket – Alps: packed']));
    await waitFor(() => expect((screen.getByLabelText('Jacket') as HTMLInputElement).checked).toBe(false));
    expect(screen.getByText('Alps')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    // The refusal may mean the list changed: the parent re-fetches.
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('keeps the successful tick and reverts the failed one', async () => {
    setPackedImpl = async (input) => {
      if (input.itemId === 'b') return { ok: false, error: 'internal' };
      server = view({}, ['a', 'c']);
      return { ok: true, data: { ok: true } };
    };
    const onChanged = vi.fn();
    renderParent(onChanged);
    await screen.findByText('Alps');
    fireEvent.click(screen.getByLabelText('Old Stove'));
    fireEvent.click(screen.getByLabelText('Jacket'));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(setPackedCalls().map(([, init]) => init.body.input.itemId)).toEqual(['c', 'b']);
    expect((screen.getByLabelText('Old Stove') as HTMLInputElement).checked).toBe(true);
    await waitFor(() => expect((screen.getByLabelText('Jacket') as HTMLInputElement).checked).toBe(false));
  });

  it('keeps an in-flight tick through a refreshToken load', async () => {
    let release: () => void = () => {};
    setPackedImpl = () =>
      new Promise((resolve) => (release = () => {
        server = view({}, ['a', 'b']);
        resolve({ ok: true, data: { ok: true } });
      }));
    const { rerender } = renderView();
    await screen.findByText('Alps');
    fireEvent.click(screen.getByLabelText('Jacket'));
    await waitFor(() => expect(setPackedCalls()).toHaveLength(1));
    rerender(<PackView ctx={ctx} memberId={7} refreshToken={1} onChanged={() => {}} />);
    await waitFor(() => expect(invoke.mock.calls.filter(([p]) => p === '/packView')).toHaveLength(2));
    expect((screen.getByLabelText('Jacket') as HTMLInputElement).checked).toBe(true);
    release();
  });

  it('reports the progress including ticks still on their way', async () => {
    setPackedImpl = () => new Promise(() => {});
    const onProgress = vi.fn();
    renderParent(() => {}, onProgress);
    await screen.findByText('Alps');
    await waitFor(() => expect(onProgress).toHaveBeenLastCalledWith({ packed: 1, total: 3 }));
    fireEvent.click(screen.getByLabelText('Jacket'));
    await waitFor(() => expect(onProgress).toHaveBeenLastCalledWith({ packed: 2, total: 3 }));
  });

  it('reports no progress without a list', async () => {
    server = view({ state: 'none', list: null, packedItemIds: [] });
    const onProgress = vi.fn();
    renderParent(() => {}, onProgress);
    await screen.findByText('no list yet');
    expect(onProgress).toHaveBeenCalled();
    expect(onProgress.mock.calls.every(([progress]) => progress === null)).toBe(true);
  });

  it('reloads on refreshToken without clearing the view', async () => {
    const { rerender } = renderView();
    await screen.findByText('Alps');
    let release: () => void = () => {};
    invoke.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve({ ok: true, data: view({}, ['a', 'b']) }))),
    );
    rerender(<PackView ctx={ctx} memberId={7} refreshToken={1} onChanged={() => {}} />);
    expect(screen.getByText('Alps')).toBeTruthy();
    release();
    await waitFor(() => expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('2'));
  });

  it('labels read-only marks in German', async () => {
    setLanguage('de');
    server = view({ canTick: false, memberId: 5 }, ['a']);
    renderView({ memberId: 5 });
    await screen.findByText('Alps');
    expect(screen.getAllByRole('img', { name: 'gepackt' })).toHaveLength(1);
    expect(screen.getAllByRole('img', { name: 'nicht gepackt' })).toHaveLength(2);
  });

  it('renders Change list in the header before the first group', async () => {
    renderView();
    await screen.findByText('Alps');
    const button = screen.getByRole('button', { name: 'Change list' });
    const firstGroup = screen.getByText('Shelter');
    expect(button.compareDocumentPosition(firstGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(button.closest('header')).toBeTruthy();
  });

  describe('offline', () => {
    it('ticks offline at once and says it waits', async () => {
      const { container } = renderView();
      await screen.findByText('Alps');
      goOffline();
      fireEvent.click(screen.getByLabelText('Jacket'));
      expect((screen.getByLabelText('Jacket') as HTMLInputElement).checked).toBe(true);
      expect(screen.getByRole('progressbar', { name: '2 of 3 packed' })).toBeTruthy();
      const bar = container.querySelector('.gc-progress') as HTMLElement;
      await waitFor(() => expect(within(bar).getByRole('status').textContent).toBe('Offline – 1 changes waiting'));
      expect(screen.queryByRole('alert')).toBeNull();
      expect(offline.pending('setPacked')[0]!.label).toBe('Jacket – Alps: packed');
    });

    it('reload keeps queued tick', async () => {
      const { rerender } = renderView();
      await screen.findByText('Alps');
      goOffline();
      fireEvent.click(screen.getByLabelText('Jacket'));
      rerender(<PackView ctx={ctx} memberId={7} refreshToken={1} onChanged={() => {}} />);
      await new Promise((r) => setTimeout(r, 0));
      expect((screen.getByLabelText('Jacket') as HTMLInputElement).checked).toBe(true);
    });

    it('sends the tick once back online and lets the parent re-fetch', async () => {
      const onChanged = vi.fn();
      renderParent(onChanged);
      await screen.findByText('Alps');
      goOffline();
      fireEvent.click(screen.getByLabelText('Jacket'));
      invoke.mockImplementation(async (path: string, init: { body: { input: { itemId: string; packed: boolean } } }) => {
        if (path === '/packView') return { ok: true, data: structuredClone(server) };
        if (path === '/setPacked') return setPackedImpl(init.body.input);
        return { ok: false, error: 'internal' };
      });
      server = view({}, ['a', 'b']);
      offline.markOnline();
      await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
      expect(setPackedCalls().map(([, init]) => init.body.input)).toEqual([{ tripId: 1, itemId: 'b', packed: true }]);
    });

    it('keeps the undo hint working offline', async () => {
      renderView({ ctx: { ...ctx, compact: true } });
      await screen.findByText('Alps');
      fireEvent.click(screen.getByRole('button', { name: 'Hide packed' }));
      goOffline();
      fireEvent.click(screen.getByLabelText('Jacket'));
      fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
      expect((screen.getByLabelText('Jacket') as HTMLInputElement).checked).toBe(false);
      expect(offline.pending('setPacked')[0]!.input).toEqual({ tripId: 1, itemId: 'b', packed: false });
    });

    it('blocks Change list offline', async () => {
      renderView();
      await screen.findByText('Alps');
      goOffline();
      const change = screen.getByRole('button', { name: 'Change list' });
      await waitFor(() => expect(change.getAttribute('aria-disabled')).toBe('true'));
      fireEvent.click(change);
      expect(screen.queryByRole('combobox')).toBeNull();
      expect(offline.state().hint).toBe('Needs a connection');
    });

    it("keeps queued own ticks off another member's view of the same list", async () => {
      renderView();
      await screen.findByText('Alps');
      goOffline();
      fireEvent.click(screen.getByLabelText('Jacket'));
      cleanup();
      clearReadCache();
      // Member 5's view answers; the queued tick still cannot be sent.
      invoke.mockImplementation(async (path: string) => {
        if (path === '/packView') return { ok: true, data: view({ canTick: false, memberId: 5 }, ['a']) };
        return networkError();
      });
      const onProgress = vi.fn();
      renderView({ memberId: 5, onProgress });
      await screen.findByText('Alps');
      expect(screen.getAllByRole('img', { name: 'packed' })).toHaveLength(1);
      await waitFor(() => expect(onProgress).toHaveBeenLastCalledWith({ packed: 1, total: 3 }));
      expect(offline.pending('setPacked')).toHaveLength(1);
    });

    it('says a view never loaded is not available offline', async () => {
      goOffline();
      renderView({ memberId: 9 });
      expect((await screen.findByRole('alert')).textContent).toContain('Not available offline');
    });
  });
});
