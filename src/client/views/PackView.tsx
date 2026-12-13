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
  /** Called after ticks were saved; the parent answers by bumping `refreshToken`, which re-fetches the view. */
  onChanged(): void;
  /** The progress as shown in the header, including ticks still on their way to the server. */
  onProgress?(progress: Progress | null): void;
}

export interface Progress {
  packed: number;
  total: number;
}

function progressOf(view: PackViewResult | null, overlay: Record<string, boolean>): Progress | null {
  if (view?.state !== 'ok' || !view.list) return null;
  const serverPacked = new Set(view.packedItemIds);
  const all = view.list.groups.flatMap((g) => g.entries);
  const packed = all.filter((e) => overlay[e.itemId] ?? serverPacked.has(e.itemId)).length;
  return { packed, total: all.length };
}

export function PackView({ ctx, memberId, refreshToken, onChanged, onProgress }: PackViewProps) {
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
  const live = useRef({ ctx, onChanged, onProgress, tripId, memberId });
  live.current = { ctx, onChanged, onProgress, tripId, memberId };

  const progress = progressOf(loaded, overlay);
  const packedCount = progress?.packed ?? -1;
  const totalCount = progress?.total ?? -1;
  useEffect(() => {
    live.current.onProgress?.(packedCount < 0 ? null : { packed: packedCount, total: totalCount });
  }, [packedCount, totalCount]);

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
    // A saved tick makes the parent re-fetch this view and the sidebar together; otherwise reload here.
    if (sent) live.current.onChanged();
    else await load();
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
  const { packed, total } = progressOf(view, overlay)!;
  const pct = total > 0 ? Math.round((packed / total) * 100) : 0;
  const { totals } = list;

  return (
    <>
      <header class="trek-stack">
        <div class="trek-cluster" style="justify-content:space-between">
          <h2 class="trek-title">{list.name}</h2>
          <span>{`${packed}/${total}`}</span>
        </div>
        <span
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={packed}
          aria-label={t('pack.progress', { packed, total })}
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
      <footer class="trek-glass gc-totals" style="padding:12px">
        <div class="gc-table-wrap">
          <table class="trek-table gc-table">
            <Columns />
            <tbody>
              <TotalsRow label={t('pack.total')} weightText={weight(totals.weightCg, ctx)} />
              <TotalsRow label={t('pack.wornTotal')} weightText={weight(totals.wornCg, ctx)} />
              <TotalsRow label={t('pack.packWeight')} weightText={weight(totals.packCg, ctx)} />
              <TotalsRow label={t('pack.price')} price={<Prices totals={totals.price} ctx={ctx} />} />
            </tbody>
          </table>
        </div>
      </footer>
    </>
  );
}

/** One column layout for the group tables and the totals (as in the Gear Closet list), so the values line up. */
function Columns() {
  return (
    <colgroup>
      <col class="col-name" />
      <col class="col-product" />
      <col class="col-qty" />
      <col class="col-qty" />
      <col class="col-weight" />
      <col class="col-price" />
      <col class="col-actions" />
    </colgroup>
  );
}

/** A totals line: the label spans the name to worn columns, the value sits in the weight or price column. */
function TotalsRow({ label, weightText, price }: { label: string; weightText?: string; price?: ComponentChildren }) {
  return (
    <tr>
      <td colSpan={4}>{label}</td>
      <td class="num">{weightText}</td>
      <td class="num">{price}</td>
      <td />
    </tr>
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
  const title = group.name ?? t('pack.uncategorized');
  return (
    <section class="trek-glass trek-stack gc-card" style="padding:12px" aria-label={title}>
      <h3 class="trek-subtitle gc-group-title">{title}</h3>
      <div class="gc-table-wrap">
        <table class="trek-table gc-table">
          <Columns />
          <thead>
            <tr>
              <th scope="col">{t('pack.col.name')}</th>
              <th scope="col">{t('pack.col.product')}</th>
              <th scope="col">{t('pack.col.quantity')}</th>
              <th scope="col">{t('pack.col.worn')}</th>
              <th scope="col" class="num">{t('pack.col.weight')}</th>
              <th scope="col" class="num">{t('pack.col.price')}</th>
              <th scope="col" class="center">
                {t('pack.col.actions')}
              </th>
            </tr>
          </thead>
          <tbody>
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
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4} />
              <td class="num">{weight(group.weightCg, ctx)}</td>
              <td class="num">
                <Prices totals={group.price} ctx={ctx} />
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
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
    <tr style={entry.archived ? 'opacity:0.6' : undefined}>
      <td>
        {entry.name}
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
      </td>
      <td>{[entry.manufacturer, entry.product].filter(Boolean).join(' / ')}</td>
      <td>{entry.quantity}</td>
      <td>{entry.wornQuantity}</td>
      <td class="num">{weight(entry.lineWeightCg, ctx)}</td>
      <td class="num">
        <LinePrice price={entry.price} quantity={entry.quantity} ctx={ctx} />
      </td>
      <td class="center">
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
      </td>
    </tr>
  );
}
