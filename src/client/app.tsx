import { useEffect, useState } from 'preact/hooks';
import { normalizeContext, type TripCtx } from './context';
import { setLanguage, t } from './i18n';
import { MemberSidebar } from './views/MemberSidebar';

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
  // Task 7 bumps this after an assignment so the sidebar re-fetches.
  const [refreshToken] = useState(0);

  return (
    <div class="trek-cluster" style="align-items:flex-start;gap:16px;padding:16px">
      <MemberSidebar ctx={ctx} selectedId={selectedId} onSelect={setSelectedId} refreshToken={refreshToken} />
      <main style="flex:1;min-width:0" />
    </div>
  );
}
