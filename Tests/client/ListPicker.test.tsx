// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeContext } from '../../src/client/context';
import { clearReadCache } from '../../src/client/api';
import { setLanguage } from '../../src/client/i18n';
import { offline } from '../../src/client/offline';
import { ListPicker } from '../../src/client/views/ListPicker';
import { PackView } from '../../src/client/views/PackView';
import type { PackViewResult } from '../../src/shared/types';

const ctx = normalizeContext({ tripId: '1', userId: '7', locale: 'en-US' } as never);

const lists = [
  { id: 'l1', name: 'Alps', ownerName: 'Anna' },
  { id: 'l2', name: 'Coast', ownerName: 'Ben' },
];

const baseView = (over: Partial<PackViewResult> = {}): PackViewResult => ({
  memberId: 7,
  memberName: 'Ben',
  canTick: true,
  canChange: true,
  state: 'none',
  packedItemIds: [],
  list: null,
  ...over,
});

let invoke: ReturnType<typeof vi.fn>;
let server: PackViewResult;
let assignable: unknown;
let assignImpl: (input: { tripId: number; listId: string }) => Promise<unknown>;

beforeEach(() => {
  server = baseView();
  assignable = { ok: true, data: lists };
  assignImpl = async () => ({ ok: true, data: { ok: true } });
  invoke = vi.fn(async (path: string, init: { body: { input: { tripId: number; listId: string } } }) => {
    if (path === '/packView') return { ok: true, data: structuredClone(server) };
    if (path === '/assignableLists') return assignable;
    if (path === '/assignList') return assignImpl(init.body.input);
    return { ok: false, error: 'internal' };
  });
  (globalThis as { trek?: unknown }).trek = { invoke };
});

afterEach(() => {
  cleanup();
  setLanguage('en');
  delete (globalThis as { trek?: unknown }).trek;
});

const assignCalls = () => invoke.mock.calls.filter(([p]) => p === '/assignList');

describe('ListPicker', () => {
  it('assigns a list and reloads', async () => {
    const onChanged = vi.fn();
    server = baseView();
    render(<PackView ctx={ctx} memberId={7} refreshToken={0} onChanged={onChanged} />);
    const select = (await screen.findByRole('combobox')) as HTMLSelectElement;
    await screen.findByRole('option', { name: 'Coast · Ben' });
    fireEvent.change(select, { target: { value: 'l2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(assignCalls()).toHaveLength(1);
    expect(assignCalls()[0]![1].body.input).toEqual({ tripId: 1, listId: 'l2' });
    await waitFor(() => expect(screen.queryByRole('combobox')).toBeNull());
  });

  it('offers a change button when a list is assigned', async () => {
    server = baseView({
      state: 'ok',
      list: {
        id: 'l1',
        name: 'Alps',
        description: '',
        ownerId: 5,
        ownerName: 'Anna',
        isOwner: false,
        canEdit: false,
        ownerClosetId: null,
        groups: [],
        totals: { weightCg: 0, wornCg: 0, packCg: 0, price: { converted: null, perCurrency: [] } },
      },
    });
    render(<PackView ctx={ctx} memberId={7} refreshToken={0} onChanged={() => {}} />);
    await screen.findByText('Alps');
    expect(screen.queryByRole('combobox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Change list' }));
    const select = (await screen.findByRole('combobox')) as HTMLSelectElement;
    await screen.findByRole('option', { name: 'Coast · Ben' });
    expect(select.value).toBe('l1');
    expect((screen.getByRole('button', { name: 'Assign' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('unavailable state offers the picker to the member only', async () => {
    server = baseView({ state: 'unavailable' });
    const { unmount } = render(<PackView ctx={ctx} memberId={7} refreshToken={0} onChanged={() => {}} />);
    await screen.findByText('list no longer available');
    expect(await screen.findByRole('combobox')).toBeTruthy();
    unmount();
    server = baseView({ state: 'unavailable', memberId: 5, canChange: false, canTick: false });
    render(<PackView ctx={ctx} memberId={5} refreshToken={0} onChanged={() => {}} />);
    await screen.findByText('list no longer available');
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(invoke.mock.calls.filter(([p]) => p === '/assignableLists')).toHaveLength(1);
  });

  it('shows the empty hint', async () => {
    assignable = { ok: true, data: [] };
    render(<ListPicker ctx={ctx} currentListId={null} onAssigned={() => {}} />);
    await screen.findByText('You have no lists yet — create one on the Gear Closet page');
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('shows the empty hint in German', async () => {
    setLanguage('de');
    assignable = { ok: true, data: [] };
    render(<ListPicker ctx={ctx} currentListId={null} onAssigned={() => {}} />);
    await screen.findByText('Du hast noch keine Listen – lege eine auf der Seite Gear Closet an');
  });

  it('double click assigns once', async () => {
    let release: () => void = () => {};
    assignImpl = () => new Promise((resolve) => (release = () => resolve({ ok: true, data: { ok: true } })));
    const onAssigned = vi.fn();
    render(<ListPicker ctx={ctx} currentListId={null} onAssigned={onAssigned} />);
    const select = (await screen.findByRole('combobox')) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'l2' } });
    const button = screen.getByRole('button', { name: 'Assign' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(assignCalls()).toHaveLength(1));
    release();
    await waitFor(() => expect(onAssigned).toHaveBeenCalledTimes(1));
    expect(assignCalls()).toHaveLength(1);
  });

  it('shows an inline error and keeps the picker', async () => {
    assignImpl = async () => ({ ok: false, error: 'forbidden' });
    const onAssigned = vi.fn();
    render(<ListPicker ctx={ctx} currentListId={null} onAssigned={onAssigned} />);
    const select = (await screen.findByRole('combobox')) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'l1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await screen.findByText('You no longer have access to this list.');
    expect(onAssigned).not.toHaveBeenCalled();
    expect(screen.getByRole('combobox')).toBeTruthy();
    await waitFor(() => expect(invoke.mock.calls.filter(([p]) => p === '/assignableLists')).toHaveLength(2));
  });

  it('blocks Assign offline', async () => {
    render(<ListPicker ctx={ctx} currentListId={null} onAssigned={() => {}} />);
    const assign = await screen.findByRole('button', { name: 'Assign' });
    invoke.mockImplementation(() => Promise.reject(Object.assign(new Error('Network Error'), { code: 'error' })));
    act(() => offline.markOffline());
    await waitFor(() => expect(assign.getAttribute('aria-disabled')).toBe('true'));
    fireEvent.click(assign);
    expect(invoke.mock.calls.filter(([p]) => p === '/assignList')).toHaveLength(0);
    expect(offline.state().hint).toBe('Needs a connection');
    offline.reset();
    clearReadCache();
  });
});
