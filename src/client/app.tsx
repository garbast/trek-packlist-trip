import { useEffect, useState } from 'preact/hooks';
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

function TripShell({ ctx }: { ctx: TripCtx }) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  // Bumped after ticks, assignments, Refresh and visibility changes so sidebar and pack view re-fetch.
  const [refreshToken, setRefreshToken] = useState(0);
  // The shown member's progress straight from the pack view, so the sidebar moves with each tick.
  const [live, setLive] = useState<{ memberId: number; progress: Progress } | null>(null);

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
