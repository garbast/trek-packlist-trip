// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeContext } from '../../src/client/context';
import { setLanguage } from '../../src/client/i18n';
import { MemberSidebar } from '../../src/client/views/MemberSidebar';
import type { MemberOverview } from '../../src/shared/types';

const members: MemberOverview[] = [
  { userId: 5, name: 'Anna', assignment: { listId: 'l1', listName: 'Alps', available: true }, progress: { packed: 6, total: 15 } },
  { userId: 7, name: 'Ben', assignment: null, progress: null },
  { userId: 9, name: 'Cleo', assignment: { listId: 'l2', listName: 'Old', available: false }, progress: null },
];
const ctxFor = (tripId: string, userId = '7') => normalizeContext({ tripId, userId, locale: 'en-US' });

let invoke: ReturnType<typeof vi.fn>;
let sessionGet: ReturnType<typeof vi.fn>;
let sessionSet: ReturnType<typeof vi.fn>;
let response: unknown;

beforeEach(() => {
  response = { ok: true, data: { members } };
  invoke = vi.fn(async () => response);
  sessionGet = vi.fn(async () => undefined);
  sessionSet = vi.fn(async () => undefined);
  (globalThis as { trek?: unknown }).trek = { invoke, session: { get: sessionGet, set: sessionSet } };
});

afterEach(() => {
  cleanup();
  setLanguage('en');
  delete (globalThis as { trek?: unknown }).trek;
});

describe('MemberSidebar', () => {
  it('renders progress 6/15 and no list yet', async () => {
    render(<MemberSidebar ctx={ctxFor('1')} selectedId={7} onSelect={() => {}} refreshToken={0} />);
    await screen.findByText('Anna');
    expect(screen.getByText('6/15')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('6');
    expect(screen.getByLabelText('6 of 15 packed')).toBeTruthy();
    expect(screen.getByText('no list yet')).toBeTruthy();
    expect(screen.getByText('list no longer available')).toBeTruthy();
    expect(screen.getByText('In this trip')).toBeTruthy();
  });

  it('selects the actor by default', async () => {
    const onSelect = vi.fn();
    render(<MemberSidebar ctx={ctxFor('1', '7')} selectedId={null} onSelect={onSelect} refreshToken={0} />);
    await screen.findByText('Anna');
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(7));
    expect(screen.getByText('you')).toBeTruthy();
  });

  it('prefers a stored selection that is in the overview', async () => {
    sessionGet.mockResolvedValue(9);
    const onSelect = vi.fn();
    render(<MemberSidebar ctx={ctxFor('1', '7')} selectedId={null} onSelect={onSelect} refreshToken={0} />);
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(9));
    expect(sessionGet).toHaveBeenCalledWith('member:1');
  });

  it('ignores a stored selection that is not in the overview', async () => {
    sessionGet.mockResolvedValue(99);
    const onSelect = vi.fn();
    render(<MemberSidebar ctx={ctxFor('1', '7')} selectedId={null} onSelect={onSelect} refreshToken={0} />);
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(7));
  });

  it.each([
    ['rejects', () => sessionGet.mockRejectedValue(new Error('boom'))],
    ['throws synchronously', () => sessionGet.mockImplementation(() => { throw new Error('sync'); })],
  ])('falls back to the actor when session.get %s', async (_name, arrange) => {
    arrange();
    sessionSet.mockImplementation(() => {
      throw new Error('sync');
    });
    const onSelect = vi.fn();
    render(<MemberSidebar ctx={ctxFor('1', '7')} selectedId={null} onSelect={onSelect} refreshToken={0} />);
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(7));
    fireEvent.click(await screen.findByText('Anna'));
    expect(onSelect).toHaveBeenCalledWith(5);
  });

  it('keeps the previous list while a refreshToken reload is pending', async () => {
    const { rerender } = render(<MemberSidebar ctx={ctxFor('1')} selectedId={7} onSelect={() => {}} refreshToken={0} />);
    await screen.findByText('Anna');
    let resolveNext!: (v: unknown) => void;
    invoke.mockImplementationOnce(() => new Promise((r) => (resolveNext = r)));
    rerender(<MemberSidebar ctx={ctxFor('1')} selectedId={7} onSelect={() => {}} refreshToken={1} />);
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Anna')).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
    resolveNext({ ok: true, data: { members: [{ userId: 7, name: 'Ben2', assignment: null, progress: null }] } });
    await screen.findByText('Ben2');
    expect(screen.queryByText('Anna')).toBeNull();
  });

  it('does not call callbacks for a response arriving after unmount', async () => {
    let resolveFirst!: (v: unknown) => void;
    invoke.mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)));
    const onOverview = vi.fn();
    const onSelect = vi.fn();
    const { unmount } = render(
      <MemberSidebar ctx={ctxFor('1')} selectedId={null} onSelect={onSelect} refreshToken={0} onOverview={onOverview} />,
    );
    act(() => unmount());
    resolveFirst({ ok: true, data: { members } });
    await new Promise((r) => setTimeout(r, 10));
    expect(onOverview).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('shows the setup notice for not_configured', async () => {
    response = { ok: false, error: 'not_configured' };
    render(<MemberSidebar ctx={ctxFor('1')} selectedId={null} onSelect={() => {}} refreshToken={0} />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/bridge secret/);
    expect(screen.queryByText('In this trip')).toBeNull();
  });

  it('shows the core-missing notice for core_unavailable', async () => {
    response = { ok: false, error: 'core_unavailable' };
    render(<MemberSidebar ctx={ctxFor('1')} selectedId={null} onSelect={() => {}} refreshToken={0} />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/not installed/);
  });

  it('ignores a stale overview from the previous trip', async () => {
    let resolveFirst!: (v: unknown) => void;
    invoke.mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)));
    const onOverview = vi.fn();
    const { rerender } = render(
      <MemberSidebar ctx={ctxFor('1')} selectedId={null} onSelect={() => {}} refreshToken={0} onOverview={onOverview} />,
    );
    response = { ok: true, data: { members: [{ userId: 7, name: 'Zed', assignment: null, progress: null }] } };
    rerender(<MemberSidebar ctx={ctxFor('2')} selectedId={null} onSelect={() => {}} refreshToken={0} onOverview={onOverview} />);
    await screen.findByText('Zed');
    resolveFirst({ ok: true, data: { members } });
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.queryByText('Anna')).toBeNull();
    expect(onOverview).toHaveBeenCalledTimes(1);
  });

  it('reloads on visibilitychange and stops listening after unmount', async () => {
    const { unmount } = render(<MemberSidebar ctx={ctxFor('1')} selectedId={7} onSelect={() => {}} refreshToken={0} />);
    await screen.findByText('Anna');
    expect(invoke).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
    act(() => unmount());
    document.dispatchEvent(new Event('visibilitychange'));
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('reloads on refresh button and refreshToken change', async () => {
    const { rerender } = render(<MemberSidebar ctx={ctxFor('1')} selectedId={7} onSelect={() => {}} refreshToken={0} />);
    await screen.findByText('Anna');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
    rerender(<MemberSidebar ctx={ctxFor('1')} selectedId={7} onSelect={() => {}} refreshToken={1} />);
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(3));
  });
});
