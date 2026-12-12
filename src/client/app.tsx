import { useEffect, useState } from 'preact/hooks';
import { normalizeContext, type TripCtx } from './context';
import { setLanguage, t } from './i18n';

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
  return (
    <div key={ctx.tripId} class="trek-cluster" style="align-items:flex-start;gap:16px;padding:16px">
      <aside class="trek-glass trek-stack" style="padding:12px;min-width:200px">
        <h2 class="trek-title">{t('sidebar.title')}</h2>
      </aside>
      <main style="flex:1;min-width:0" />
    </div>
  );
}
