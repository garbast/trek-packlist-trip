import { useEffect, useRef, useState } from 'preact/hooks';
import { normalizeContext, type TripCtx } from './context';
import { setLanguage, t } from './i18n';
import { MemberSidebar } from './views/MemberSidebar';
import { PackView, type Progress } from './views/PackView';

export function App() {
  const [ctx, setCtx] = useState<TripCtx | null>(null);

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
  return <TripShell key={ctx.tripId} ctx={ctx} />;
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

function TripShell({ ctx }: { ctx: TripCtx }) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  // Bumped after ticks, assignments, Refresh, visibility changes and polling so sidebar and pack view re-fetch.
  const [refreshToken, setRefreshToken] = useState(0);
  // The shown member's progress straight from the pack view, so the sidebar moves with each tick.
  const [live, setLive] = useState<{ memberId: number; progress: Progress } | null>(null);
  usePolling(() => setRefreshToken((n) => n + 1));

  // The host gives the tab a fixed-height frame and the design kit locks the body in
  // that case, so the tab scrolls its own content (.trek-scroll applies only then).
  return (
    <div class="trek-scroll">
      <div class="trek-cluster gc-shell" style="align-items:flex-start;gap:16px;padding:16px">
        <MemberSidebar
          ctx={ctx}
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
              ctx={ctx}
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
