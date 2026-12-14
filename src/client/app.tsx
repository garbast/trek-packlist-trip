import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { normalizeContext, type TripCtx } from './context';
import { setLanguage, t } from './i18n';
import { offline } from './offline';
import { MemberSidebar } from './views/MemberSidebar';
import { RejectedModal } from './views/OfflineStatus';
import { PackView, type Progress } from './views/PackView';

export function App() {
  const [ctx, setCtx] = useState<TripCtx | null>(null);

  // Ticks queued before the frame was rebuilt in this app session.
  useEffect(() => void offline.restore(), []);

  useEffect(
    () =>
      trek.onContext((raw) => {
        const next = normalizeContext(raw);
        setLanguage(next.lang);
        document.documentElement.dir = next.dir;
        document.documentElement.lang = next.lang;
        setCtx(next);
      }),
    [],
  );

  if (!ctx || ctx.tripId === null) return <p class="trek-muted">{t('common.loading')}</p>;
  return (
    <>
      <TripShell key={ctx.tripId} ctx={ctx} />
      <RejectedModal />
    </>
  );
}

/** How often the shell re-fetches, so other members' ticks show up without a click. */
export const POLL_MS = 30_000;

/**
 * Calls `onPoll` every POLL_MS while the frame is on screen and the document is visible.
 * When the frame comes back on screen it polls at once; a visible document already makes
 * the sidebar refresh by itself.
 */
function usePolling(onPoll: () => void) {
  const latest = useRef(onPoll);
  latest.current = onPoll;

  useEffect(() => {
    let frameVisible = trek.isVisible?.() ?? true;
    let timer: ReturnType<typeof setInterval> | null = null;
    const shown = () => frameVisible && document.visibilityState !== 'hidden';
    const sync = () => {
      if (shown() && timer === null) timer = setInterval(() => latest.current(), POLL_MS);
      if (!shown() && timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const offFrame = trek.onVisibility?.((visible) => {
      const wasShown = shown();
      frameVisible = visible;
      sync();
      if (!wasShown && shown()) latest.current();
    });
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      offFrame?.();
      document.removeEventListener('visibilitychange', sync);
      if (timer !== null) clearInterval(timer);
    };
  }, []);
}

/**
 * Below this frame width the sidebar plus the seven-column table do not fit (a tablet in
 * portrait or a split view reports the desktop form factor), so the tab goes compact.
 */
export const COMPACT_BELOW_PX = 900;

/** Whether the element is narrower than `below`, kept current with a ResizeObserver. */
function useNarrow(ref: RefObject<HTMLElement | null>, below: number): boolean {
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    // Measured before the first paint, so a narrow frame never flashes the table.
    setNarrow(el.getBoundingClientRect().width < below);
    // The border box ignores the scrollbar, so the switch cannot flip-flop when one appears.
    const observer = new ResizeObserver(() => setNarrow(el.getBoundingClientRect().width < below));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, below]);
  return narrow;
}

function TripShell({ ctx }: { ctx: TripCtx }) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  // Bumped after ticks, assignments, Refresh, visibility changes and polling so sidebar and pack view re-fetch.
  const [refreshToken, setRefreshToken] = useState(0);
  // The shown member's progress straight from the pack view, so the sidebar moves with each tick.
  const [live, setLive] = useState<{ memberId: number; progress: Progress } | null>(null);
  usePolling(() => setRefreshToken((n) => n + 1));
  const scrollRef = useRef<HTMLDivElement>(null);
  const narrow = useNarrow(scrollRef, COMPACT_BELOW_PX);
  const layoutCtx = useMemo(() => (narrow && !ctx.compact ? { ...ctx, compact: true } : ctx), [ctx, narrow]);

  // The host gives the tab a fixed-height frame and the design kit locks the body in
  // that case, so the tab scrolls its own content (.trek-scroll applies only then).
  return (
    <div class="trek-scroll" ref={scrollRef}>
      <div
        class={layoutCtx.compact ? 'trek-cluster gc-shell gc-shell--compact' : 'trek-cluster gc-shell'}
        style="align-items:flex-start;gap:16px;padding:16px"
      >
        <MemberSidebar
          ctx={layoutCtx}
          selectedId={selectedId}
          onSelect={setSelectedId}
          refreshToken={refreshToken}
          onRefresh={() => setRefreshToken((n) => n + 1)}
          live={live}
        />
        <main style="flex:1;min-width:0">
          {selectedId !== null && (
            <PackView
              key={selectedId}
              ctx={layoutCtx}
              memberId={selectedId}
              refreshToken={refreshToken}
              onChanged={() => setRefreshToken((n) => n + 1)}
              onProgress={(progress) => setLive(progress && { memberId: selectedId, progress })}
            />
          )}
        </main>
      </div>
    </div>
  );
}
