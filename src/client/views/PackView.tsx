import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { TripError } from '../../envelope';
import type { CategoryGroup, EntryView, Money, PackViewResult, PriceTotals } from '../../shared/types';
import { call } from '../api';
import type { TripCtx } from '../context';
import { money, weight } from '../format';
import { t } from '../i18n';
import { ListPicker } from './ListPicker';
import { Notice } from './Notice';

export interface PackViewProps {
  ctx: TripCtx;
  memberId: number;
  refreshToken: number;
  onChanged(): void;
}

export function PackView({ ctx, memberId, refreshToken, onChanged }: PackViewProps) {
  const tripId = ctx.tripId;
  const [loaded, setLoaded] = useState<PackViewResult | null>(null);
  const [loadError, setLoadError] = useState<TripError | null>(null);
  const [tickError, setTickError] = useState<TripError | null>(null);
  const [overlay, setOverlay] = useState<Record<string, boolean>>({});
  const [changing, setChanging] = useState(false);

  const counter = useRef(0);
  const desired = useRef(new Map<string, boolean>());
  const running = useRef(false);
  const lastSent = useRef(new Map<string, boolean>());
  const live = useRef({ ctx, onChanged, tripId, memberId });
  live.current = { ctx, onChanged, tripId, memberId };

  const load = useCallback(async (): Promise<boolean> => {
    if (tripId === null) return false;
    const mine = ++counter.current;
    const result = await call<PackViewResult>('packView', { tripId, memberId }, live.current.ctx);
    if (mine !== counter.current || live.current.tripId !== tripId || live.current.memberId !== memberId) {
      return false;
    }
    if (!result.ok) {
      setLoadError(result.error);
      return true;
    }
    setLoadError(null);
    if (result.data.memberId === memberId) {
      setLoaded(result.data);
      // Whichever load lands while the queue is idle is authoritative; a click in flight keeps its own state.
      if (!running.current && desired.current.size === 0) setOverlay({});
    }
    return true;
  }, [tripId, memberId]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  useEffect(
    () => () => {
      counter.current++;
      desired.current.clear();
    },
    [],
  );

  const drain = useCallback(async () => {
    if (running.current || tripId === null) return;
    running.current = true;
    let sent = false;
    let failure: TripError | null = null;
    const stale = () => live.current.tripId !== tripId || live.current.memberId !== memberId;
    while (desired.current.size > 0 && !stale()) {
      const [itemId, packed] = desired.current.entries().next().value as [string, boolean];
      desired.current.delete(itemId);
      if (lastSent.current.get(itemId) === packed) continue;
      const result = await call<{ ok: true }>('setPacked', { tripId, itemId, packed }, live.current.ctx);
      if (stale()) break;
      if (!result.ok) {
        failure = result.error;
        desired.current.clear();
        break;
      }
      lastSent.current.set(itemId, packed);
      sent = true;
    }
    running.current = false;
    lastSent.current.clear();
    if (stale()) return;
    if (failure) setTickError(failure);
    await load();
    if (stale()) return;
    if (sent) live.current.onChanged();
  }, [tripId, memberId, load]);

  const toggle = (itemId: string, packed: boolean) => {
    setTickError(null);
    desired.current.set(itemId, packed);
    setOverlay((current) => ({ ...current, [itemId]: packed }));
    void drain();
  };

  const isOk = loaded?.state === 'ok' && !!loaded.list;
  // With a list the control belongs to the header; otherwise it sits right under the notice.
  const picker = (inHeader: boolean) => {
    if (!loaded?.canChange || inHeader !== isOk) return null;
    return (
      <div class="trek-stack">
        {isOk && (
          <div>
            <button type="button" class="trek-btn trek-btn--secondary" onClick={() => setChanging((open) => !open)}>
              {t('picker.change')}
            </button>
          </div>
        )}
        {(!isOk || changing) && (
          <ListPicker
            key={`${loaded.state}:${loaded.list?.id ?? ''}`}
            ctx={ctx}
            currentListId={loaded.list?.id ?? null}
            onAssigned={() => {
              setChanging(false);
              onChanged();
            }}
          />
        )}
      </div>
    );
  };

  if (loadError && !loaded) return <Notice error={loadError} onRetry={() => void load()} />;
  if (!loaded) return <p class="trek-muted">{t('common.loading')}</p>;

  return (
    <section class="trek-stack" aria-busy={false}>
      {loadError && <Notice error={loadError} onRetry={() => void load()} />}
      {tickError && <Notice error={tickError} mutation />}
      <Body view={loaded} ctx={ctx} overlay={overlay} onToggle={toggle} headerExtra={picker(true)} />
      {!isOk && picker(false)}
    </section>
  );
}

function Body({
  view,
  ctx,
  overlay,
  onToggle,
  headerExtra,
}: {
  view: PackViewResult;
  ctx: TripCtx;
  overlay: Record<string, boolean>;
  onToggle(itemId: string, packed: boolean): void;
  headerExtra: ComponentChildren;
}) {
  if (view.state === 'unavailable') return <p class="trek-muted">{t('pack.unavailable')}</p>;
  if (view.state !== 'ok' || !view.list) return <p class="trek-muted">{t('pack.noList')}</p>;
  const list = view.list;
  const serverPacked = new Set(view.packedItemIds);
  const isPacked = (itemId: string) => overlay[itemId] ?? serverPacked.has(itemId);
  const all = list.groups.flatMap((g) => g.entries);
  const packed = all.filter((e) => isPacked(e.itemId)).length;
  const pct = all.length > 0 ? Math.round((packed / all.length) * 100) : 0;
  const { totals } = list;

  return (
    <>
      <header class="trek-stack">
        <div class="trek-cluster" style="justify-content:space-between">
          <h2 class="trek-title">{list.name}</h2>
          <span>{`${packed}/${all.length}`}</span>
        </div>
        <span
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={all.length}
          aria-valuenow={packed}
          aria-label={t('pack.progress', { packed, total: all.length })}
          style="display:block;height:6px;border-radius:3px;background:var(--trek-border, #ccc);overflow:hidden"
        >
          <span style={`display:block;height:100%;width:${pct}%;background:var(--trek-accent, currentColor)`} />
        </span>
        <p class="trek-muted">{t('pack.hint')}</p>
        {headerExtra}
      </header>
      {list.groups.map((group) => (
        <Group
          key={group.name ?? ''}
          group={group}
          ctx={ctx}
          canTick={view.canTick}
          isPacked={isPacked}
          onToggle={onToggle}
        />
      ))}
      <footer class="trek-glass trek-stack" style="padding:12px">
        <Row label={t('pack.total')} weightText={weight(totals.weightCg, ctx)} />
        <Row label={t('pack.wornTotal')} weightText={weight(totals.wornCg, ctx)} />
        <Row label={t('pack.packWeight')} weightText={weight(totals.packCg, ctx)} />
        <Row label={t('pack.price')} price={<Prices totals={totals.price} ctx={ctx} />} />
      </footer>
    </>
  );
}

/** A totals line: the value sits in the weight or the price column of the item rows. */
function Row({ label, weightText, price }: { label: string; weightText?: string; price?: ComponentChildren }) {
  return (
    <div class="pack-row">
      <span class="pack-col-main">{label}</span>
      <span class="pack-col-weight">{weightText}</span>
      <span class="pack-col-price">{price}</span>
    </div>
  );
}

/** One line per currency when the totals could not be converted. */
function Prices({ totals, ctx }: { totals: PriceTotals; ctx: TripCtx }) {
  const lines: Money[] = totals.converted ? [totals.converted] : totals.perCurrency;
  return (
    <>
      {lines.map((m) => (
        <span key={m.currency} style="display:block">
          {money(m.cents, m.currency, ctx)}
        </span>
      ))}
    </>
  );
}

function Group({
  group,
  ctx,
  canTick,
  isPacked,
  onToggle,
}: {
  group: CategoryGroup;
  ctx: TripCtx;
  canTick: boolean;
  isPacked(itemId: string): boolean;
  onToggle(itemId: string, packed: boolean): void;
}) {
  return (
    <div class="trek-glass trek-stack" style="padding:12px">
      <div class="pack-row" style="align-items:baseline">
        <h3 class="trek-subtitle pack-col-main pack-group-title">{group.name ?? t('pack.uncategorized')}</h3>
        <span class="trek-muted pack-col-weight">{weight(group.weightCg, ctx)}</span>
        <span class="trek-muted pack-col-price">
          <Prices totals={group.price} ctx={ctx} />
        </span>
      </div>
      <ul class="trek-stack" style="list-style:none;margin:0;padding:0">
        {group.entries.map((entry) => (
          <EntryRow
            key={entry.itemId}
            entry={entry}
            ctx={ctx}
            canTick={canTick}
            packed={isPacked(entry.itemId)}
            onToggle={onToggle}
          />
        ))}
      </ul>
    </div>
  );
}

function LinePrice({ price, quantity, ctx }: { price: EntryView['price']; quantity: number; ctx: TripCtx }) {
  if (!price) return null;
  const shown = price.converted ?? price.original;
  const unit = money(shown.cents, shown.currency, ctx);
  const original = price.converted ? ` (${money(price.original.cents, price.original.currency, ctx)})` : '';
  return (
    <span title={t('pack.unitPrice', { price: `${unit}${original}` })}>
      {money(shown.cents * quantity, shown.currency, ctx)}
    </span>
  );
}

function EntryRow({
  entry,
  ctx,
  canTick,
  packed,
  onToggle,
}: {
  entry: EntryView;
  ctx: TripCtx;
  canTick: boolean;
  packed: boolean;
  onToggle(itemId: string, packed: boolean): void;
}) {
  return (
    <li class="pack-row" style={entry.archived ? 'opacity:0.6' : undefined}>
      {canTick ? (
        <input
          type="checkbox"
          aria-label={entry.name}
          checked={packed}
          onChange={(e) => onToggle(entry.itemId, e.currentTarget.checked)}
        />
      ) : (
        <span
          role="img"
          aria-label={packed ? t('pack.packed') : t('pack.notPacked')}
          style="display:inline-block;width:1.2em"
        >
          {packed ? '✓' : ''}
        </span>
      )}
      <span class="pack-col-main">
        <span>
          {entry.quantity} ×{' '}
          <strong>{entry.name}</strong>
        </span>
        {entry.owner && (
          <>
            {' '}
            <span class="trek-badge">{entry.owner.name}</span>
          </>
        )}
        {entry.archived && (
          <>
            {' '}
            <span class="trek-badge">{t('pack.archived')}</span>
          </>
        )}
        {entry.wornQuantity > 0 && (
          <>
            {' '}
            <span class="trek-badge">{t('pack.worn', { count: entry.wornQuantity })}</span>
          </>
        )}
        {(entry.manufacturer || entry.product) && (
          <div class="trek-muted">{[entry.manufacturer, entry.product].filter(Boolean).join(' · ')}</div>
        )}
      </span>
      <span class="pack-col-weight">{weight(entry.lineWeightCg, ctx)}</span>
      <span class="pack-col-price">
        <LinePrice price={entry.price} quantity={entry.quantity} ctx={ctx} />
      </span>
    </li>
  );
}
