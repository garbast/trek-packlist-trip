import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { TripError } from '../../envelope';
import type { MemberOverview } from '../../shared/types';
import { call } from '../api';
import type { TripCtx } from '../context';
import { t } from '../i18n';
import { Notice } from './Notice';
import type { Progress } from './PackView';

export interface MemberSidebarProps {
  ctx: TripCtx;
  selectedId: number | null;
  onSelect(id: number): void;
  refreshToken: number;
  onRefresh(): void;
  /** The pack view's progress for the member it shows; it wins over the last overview for that member. */
  live?: { memberId: number; progress: Progress } | null;
}

const sessionKey = (tripId: number) => `member:${tripId}`;

async function readStored(tripId: number): Promise<number | null> {
  try {
    const value = await trek.session.get(sessionKey(tripId));
    return typeof value === 'number' ? value : null;
  } catch {
    return null;
  }
}

function writeStored(tripId: number, id: number): void {
  try {
    void Promise.resolve(trek.session.set(sessionKey(tripId), id)).catch(() => {});
  } catch {
    // session storage is a convenience only
  }
}

export function MemberSidebar({ ctx, selectedId, onSelect, refreshToken, onRefresh, live }: MemberSidebarProps) {
  const [loaded, setLoaded] = useState<{ tripId: number; members: MemberOverview[] } | null>(null);
  const [errored, setErrored] = useState<{ tripId: number; error: TripError } | null>(null);
  const counter = useRef(0);
  const tripRef = useRef(ctx.tripId);
  tripRef.current = ctx.tripId;
  const latest = useRef({ ctx, selectedId, onSelect, onRefresh });
  latest.current = { ctx, selectedId, onSelect, onRefresh };
  const tripId = ctx.tripId;

  const load = useCallback(async () => {
    if (tripId === null) return;
    const mine = ++counter.current;
    const result = await call<{ members: MemberOverview[] }>('overview', { tripId }, latest.current.ctx);
    if (mine !== counter.current || tripRef.current !== tripId) return;
    if (!result.ok) {
      setErrored({ tripId, error: result.error });
      return;
    }
    const list = result.data.members;
    setErrored(null);
    setLoaded({ tripId, members: list });
    const current = latest.current.selectedId;
    if (current !== null && list.some((m) => m.userId === current)) return;
    const stored = await readStored(tripId);
    if (mine !== counter.current || tripRef.current !== tripId) return;
    const userId = latest.current.ctx.userId;
    const pick =
      list.find((m) => m.userId === stored) ?? list.find((m) => m.userId === userId) ?? list[0];
    if (pick) latest.current.onSelect(pick.userId);
  }, [tripId]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  useEffect(
    () => () => {
      counter.current++;
    },
    [],
  );

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'hidden') latest.current.onRefresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const members = loaded?.tripId === tripId ? loaded.members : null;
  const error = errored?.tripId === tripId ? errored.error : null;
  if (error && members === null) return <Notice error={error} onRetry={() => void load()} />;

  const memberButton = (m: MemberOverview, extraClass = '') => (
    <button
      type="button"
      class={`trek-btn trek-btn--secondary${extraClass}`}
      aria-pressed={m.userId === selectedId}
      style="width:100%;text-align:start;display:block"
      onClick={() => {
        if (tripId !== null) writeStored(tripId, m.userId);
        onSelect(m.userId);
      }}
    >
      <strong>{m.name}</strong>
      {m.userId === ctx.userId && <span class="trek-muted"> <span>{t('sidebar.you')}</span></span>}
      <Status member={m} live={live?.memberId === m.userId ? live.progress : null} />
    </button>
  );

  // Phone: one row of member chips that scrolls sideways, so the list starts right below it.
  if (ctx.compact) {
    return (
      <aside class="trek-stack gc-members" aria-label={t('sidebar.title')} key={tripId}>
        {error && members !== null && <Notice error={error} onRetry={() => void load()} />}
        <div class="gc-members-row">
          {members === null ? (
            <p class="trek-muted" style="flex:1">{t('common.loading')}</p>
          ) : (
            <ul class="gc-chips">
              {members.map((m) => (
                <li key={m.userId}>{memberButton(m, ' gc-chip')}</li>
              ))}
            </ul>
          )}
          <button
            type="button"
            class="trek-btn trek-btn--secondary gc-refresh"
            aria-label={t('sidebar.refresh')}
            title={t('sidebar.refresh')}
            onClick={onRefresh}
          >
            <span aria-hidden="true">↻</span>
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside class="trek-glass trek-stack" style="padding:12px;min-width:200px" key={tripId}>
      <div class="trek-cluster" style="justify-content:space-between">
        <h2 class="trek-title">{t('sidebar.title')}</h2>
        <button type="button" class="trek-btn trek-btn--secondary" onClick={onRefresh}>
          {t('sidebar.refresh')}
        </button>
      </div>
      {error && members !== null && <Notice error={error} onRetry={() => void load()} />}
      {members === null ? (
        <p class="trek-muted">{t('common.loading')}</p>
      ) : (
        <ul class="trek-stack" style="list-style:none;margin:0;padding:0">
          {members.map((m) => (
            <li key={m.userId}>{memberButton(m)}</li>
          ))}
        </ul>
      )}
    </aside>
  );
}

function Status({ member, live }: { member: MemberOverview; live: Progress | null }) {
  if (!member.assignment) return <span class="trek-muted" style="display:block">{t('sidebar.noList')}</span>;
  if (!member.assignment.available) return <span class="trek-muted" style="display:block">{t('sidebar.unavailable')}</span>;
  const progress = live ?? member.progress;
  if (!progress) return null;
  const pct = progress.total > 0 ? Math.round((progress.packed / progress.total) * 100) : 0;
  return (
    <span style="display:block">
      <span>{`${progress.packed}/${progress.total}`}</span>
      <span
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.packed}
        aria-label={t('sidebar.progress', { packed: progress.packed, total: progress.total })}
        style="display:block;height:4px;border-radius:2px;background:var(--trek-border, #ccc);overflow:hidden;margin-top:2px"
      >
        <span style={`display:block;height:100%;width:${pct}%;background:var(--trek-accent, currentColor)`} />
      </span>
    </span>
  );
}
