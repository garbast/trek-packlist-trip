import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { TripError } from '../../envelope';
import type { CategoryGroup, EntryView, Money, PackViewResult, PriceTotals } from '../../shared/types';
import { call } from '../api';
import type { TripCtx } from '../context';
import { money, weight } from '../format';
import { t } from '../i18n';
import { readSession, writeSession } from '../session';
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

/** How long the undo hint for an entry hidden by "hide packed" stays. */
export const UNDO_MS = 5000;

const hideKey = (tripId: number) => `hidePacked:${tripId}`;
const collapsedKey = (tripId: number) => `collapsed:${tripId}`;
/** Categories are remembered by name; the uncategorized one by the empty string. */
const groupKey = (group: CategoryGroup) => group.name ?? '';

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
  // Compact only: packed entries can be hidden so the open ones are all that is left.
  // The choice is kept per trip in the session, so it survives member switches and reloads.
  const [hidePacked, setHidePacked] = useState(false);
  const hideTouched = useRef(false);
  // The entry that just vanished under "hide packed", offered back for UNDO_MS.
  const [undo, setUndo] = useState<{ itemId: string; name: string } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Collapsed categories, kept per trip in the session like the hide-packed choice.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const collapseTouched = useRef(false);

  useEffect(() => {
    if (tripId === null) return;
    let alive = true;
    // A click before the store answered wins over the stored value.
    void readSession(hideKey(tripId)).then((value) => {
      if (alive && !hideTouched.current && typeof value === 'boolean') setHidePacked(value);
    });
    void readSession(collapsedKey(tripId)).then((value) => {
      if (!alive || collapseTouched.current || !Array.isArray(value)) return;
      setCollapsed(new Set(value.filter((key): key is string => typeof key === 'string')));
    });
    return () => {
      alive = false;
    };
  }, [tripId]);

  useEffect(
    () => () => {
      if (undoTimer.current) clearTimeout(undoTimer.current);
    },
    [],
  );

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

  const dismissUndo = () => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = null;
    setUndo(null);
  };

  const tick = (itemId: string, packed: boolean) => {
    toggle(itemId, packed);
    if (!(packed && hidePacked && ctx.compact)) {
      if (undo?.itemId === itemId) dismissUndo();
      return;
    }
    const entry = loaded?.list?.groups.flatMap((g) => g.entries).find((e) => e.itemId === itemId);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo({ itemId, name: entry?.name ?? '' });
    undoTimer.current = setTimeout(() => {
      undoTimer.current = null;
      setUndo(null);
    }, UNDO_MS);
  };

  const changeHidePacked = (hide: boolean) => {
    hideTouched.current = true;
    setHidePacked(hide);
    if (tripId !== null) writeSession(hideKey(tripId), hide);
    if (!hide) dismissUndo();
  };

  const changeCollapsed = (key: string, collapse: boolean) => {
    collapseTouched.current = true;
    const next = new Set(collapsed);
    if (collapse) next.add(key);
    else next.delete(key);
    setCollapsed(next);
    if (tripId !== null) writeSession(collapsedKey(tripId), [...next]);
  };

  const isOk = loaded?.state === 'ok' && !!loaded.list;
  if (loadError && !loaded) return <Notice error={loadError} onRetry={() => void load()} />;
  if (!loaded) return <p class="trek-muted">{t('common.loading')}</p>;

  // With a list the change button belongs to the header; without one the picker sits right under the notice.
  const changeButton =
    loaded.canChange && isOk ? (
      <button type="button" class="trek-btn trek-btn--secondary" onClick={() => setChanging((open) => !open)}>
        {t('picker.change')}
      </button>
    ) : null;
  const pickerPanel =
    loaded.canChange && (!isOk || changing) ? (
      <ListPicker
        key={`${loaded.state}:${loaded.list?.id ?? ''}`}
        ctx={ctx}
        currentListId={loaded.list?.id ?? null}
        onAssigned={() => {
          setChanging(false);
          onChanged();
        }}
      />
    ) : null;

  return (
    <section class="trek-stack" aria-busy={false}>
      {loadError && <Notice error={loadError} onRetry={() => void load()} />}
      {tickError && <Notice error={tickError} mutation />}
      <Body
        view={loaded}
        ctx={ctx}
        overlay={overlay}
        onToggle={tick}
        changeButton={changeButton}
        pickerPanel={isOk ? pickerPanel : null}
        hidePacked={hidePacked}
        onHidePacked={changeHidePacked}
        collapsed={collapsed}
        onCollapse={changeCollapsed}
      />
      {!isOk && pickerPanel && <div class="trek-stack">{pickerPanel}</div>}
      {undo && (
        <div class="gc-undo" role="status">
          <span>{t('pack.undoPacked', { name: undo.name })}</span>
          <button
            type="button"
            class="trek-btn trek-btn--secondary"
            onClick={() => {
              dismissUndo();
              toggle(undo.itemId, false);
            }}
          >
            {t('pack.undo')}
          </button>
        </div>
      )}
    </section>
  );
}

function Body({
  view,
  ctx,
  overlay,
  onToggle,
  changeButton,
  pickerPanel,
  hidePacked,
  onHidePacked,
  collapsed,
  onCollapse,
}: {
  view: PackViewResult;
  ctx: TripCtx;
  overlay: Record<string, boolean>;
  onToggle(itemId: string, packed: boolean): void;
  changeButton: ComponentChildren;
  pickerPanel: ComponentChildren;
  hidePacked: boolean;
  onHidePacked(hide: boolean): void;
  collapsed: ReadonlySet<string>;
  onCollapse(key: string, collapsed: boolean): void;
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
      {/* A direct child of the pack view, so it can stay docked while the whole list scrolls. */}
      <div class="trek-stack gc-progress">
        <div class="trek-cluster" style="justify-content:space-between">
          <h2 class="trek-title">{list.name}</h2>
          {ctx.compact ? (
            <span class="trek-cluster">
              <button
                type="button"
                class="trek-btn trek-btn--secondary gc-hide-packed"
                aria-pressed={hidePacked}
                onClick={() => onHidePacked(!hidePacked)}
              >
                {hidePacked ? t('pack.showPacked') : t('pack.hidePacked')}
              </button>
              <span>{`${packed}/${total}`}</span>
            </span>
          ) : (
            <span>{`${packed}/${total}`}</span>
          )}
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
      </div>
      {ctx.compact ? (
        <header class="trek-stack">
          <div class="trek-cluster gc-hint-line">
            <p class="trek-muted">{t('pack.hint')}</p>
            {changeButton}
          </div>
          {pickerPanel}
        </header>
      ) : (
        <header class="trek-stack">
          <p class="trek-muted">{t('pack.hint')}</p>
          {(changeButton || pickerPanel) && (
            <div class="trek-stack">
              {changeButton && <div>{changeButton}</div>}
              {pickerPanel}
            </div>
          )}
        </header>
      )}
      {ctx.compact && hidePacked && total > 0 && packed === total && (
        <p class="trek-muted">{t('pack.allPacked')}</p>
      )}
      {list.groups.map((group, index) => (
        <Group
          key={group.name ?? ''}
          group={group}
          index={index}
          ctx={ctx}
          canTick={view.canTick}
          isPacked={isPacked}
          hidePacked={hidePacked}
          collapsed={collapsed.has(groupKey(group))}
          onCollapse={(next) => onCollapse(groupKey(group), next)}
          onToggle={onToggle}
        />
      ))}
      {ctx.compact ? (
        <footer class="trek-glass gc-totals" style="padding:12px">
          <dl class="gc-sums">
            <SumLine label={t('pack.total')}>{weight(totals.weightCg, ctx)}</SumLine>
            <SumLine label={t('pack.wornTotal')}>{weight(totals.wornCg, ctx)}</SumLine>
            <SumLine label={t('pack.packWeight')}>{weight(totals.packCg, ctx)}</SumLine>
            <SumLine label={t('pack.price')}>
              <Prices totals={totals.price} ctx={ctx} />
            </SumLine>
          </dl>
        </footer>
      ) : (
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
      )}
    </>
  );
}

function SumLine({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <div class="gc-sum-line">
      <dt>{label}</dt>
      <dd class="num">{children}</dd>
    </div>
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
  index,
  ctx,
  canTick,
  isPacked,
  hidePacked,
  collapsed,
  onCollapse,
  onToggle,
}: {
  group: CategoryGroup;
  index: number;
  ctx: TripCtx;
  canTick: boolean;
  isPacked(itemId: string): boolean;
  hidePacked: boolean;
  collapsed: boolean;
  onCollapse(collapsed: boolean): void;
  onToggle(itemId: string, packed: boolean): void;
}) {
  const title = group.name ?? t('pack.uncategorized');
  const packedHere = group.entries.filter((e) => isPacked(e.itemId)).length;
  const shown = ctx.compact && hidePacked ? group.entries.filter((e) => !isPacked(e.itemId)) : group.entries;
  // A fully packed category disappears with its entries instead of leaving an empty card.
  if (shown.length === 0 && group.entries.length > 0) return null;
  const bodyId = `gc-group-${index}`;

  return (
    <section class="trek-glass trek-stack gc-card" style="padding:12px" aria-label={title}>
      <div class="gc-group-head">
        <h3 class="trek-subtitle gc-group-title">
          <button
            type="button"
            class="gc-group-toggle"
            aria-expanded={!collapsed}
            aria-controls={bodyId}
            onClick={() => onCollapse(!collapsed)}
          >
            <span class="gc-chevron" aria-hidden="true" />
            {title}
          </button>
        </h3>
        <span class="trek-countpill" aria-label={t('pack.progress', { packed: packedHere, total: group.entries.length })}>
          {`${packedHere}/${group.entries.length}`}
        </span>
      </div>
      <div id={bodyId} class="trek-stack" hidden={collapsed}>
        {ctx.compact ? (
          <>
            <ul class="gc-rows">
              {shown.map((entry) => (
                <EntryLine
                  key={entry.itemId}
                  entry={entry}
                  ctx={ctx}
                  canTick={canTick}
                  packed={isPacked(entry.itemId)}
                  onToggle={onToggle}
                />
              ))}
            </ul>
            <div class="gc-row-sum">
              <span>{t('pack.total')}</span>
              <span class="num">{weight(group.weightCg, ctx)}</span>
            </div>
          </>
        ) : (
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
                {shown.map((entry) => (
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
        )}
      </div>
    </section>
  );
}

/** The price as shown, and whether it was converted from another currency. */
function shownPrice(price: NonNullable<EntryView['price']>): { shown: Money; foreign: boolean } {
  // The server also "converts" a price already in the display currency; only another currency counts.
  const foreign = !!price.converted && price.converted.currency !== price.original.currency;
  return { shown: price.converted ?? price.original, foreign };
}

/** "€100.00", or "€100.00 ($50.00)" with the original price when it came from another currency. */
function unitPriceText(price: NonNullable<EntryView['price']>, ctx: TripCtx): string {
  const { shown, foreign } = shownPrice(price);
  const unit = money(shown.cents, shown.currency, ctx);
  return foreign ? `${unit} (${money(price.original.cents, price.original.currency, ctx)})` : unit;
}

function LinePrice({ price, quantity, ctx }: { price: EntryView['price']; quantity: number; ctx: TripCtx }) {
  if (!price) return null;
  const { shown } = shownPrice(price);
  return (
    <span title={t('pack.unitPrice', { price: unitPriceText(price, ctx) })}>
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
        <Tick entry={entry} canTick={canTick} packed={packed} onToggle={onToggle} />
      </td>
    </tr>
  );
}

/** The phone layout of an entry: tick first, name and weight above, product, quantity and price below. */
function EntryLine({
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
  const details = [
    [entry.manufacturer, entry.product].filter(Boolean).join(' / '),
    quantityText(entry, ctx),
    entry.wornQuantity > 0 ? t('pack.wornCount', { worn: entry.wornQuantity }) : '',
  ]
    .filter(Boolean)
    .join(' · ');
  // With a checkbox the whole row is its label, so a tap anywhere on the entry ticks it.
  const Row = canTick ? 'label' : 'div';
  return (
    <li style={entry.archived ? 'opacity:0.6' : undefined}>
      <Row class={packed ? 'gc-row gc-row--packed' : 'gc-row'}>
      <span class="gc-row-tick">
        <Tick entry={entry} canTick={canTick} packed={packed} onToggle={onToggle} />
      </span>
      <div class="gc-row-main">
        <div class="gc-row-line">
          <span class="gc-row-name">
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
          </span>
          <span class="num">{weight(entry.lineWeightCg, ctx)}</span>
        </div>
        <div class="gc-row-line trek-muted">
          <span>{details}</span>
          <span class="num">
            <LinePrice price={entry.price} quantity={entry.quantity} ctx={ctx} />
          </span>
        </div>
      </div>
      </Row>
    </li>
  );
}

/**
 * "2×", or "2 × €100.00" when the line price hides a unit price, with the original price
 * when it was converted: a phone has no hover, so the table's tooltip never shows there.
 */
function quantityText(entry: EntryView, ctx: TripCtx): string {
  const { price, quantity } = entry;
  if (!price || (quantity === 1 && !shownPrice(price).foreign)) return t('pack.quantity', { quantity });
  return t('pack.quantityPrice', { quantity, price: unitPriceText(price, ctx) });
}

function Tick({
  entry,
  canTick,
  packed,
  onToggle,
}: {
  entry: EntryView;
  canTick: boolean;
  packed: boolean;
  onToggle(itemId: string, packed: boolean): void;
}) {
  if (canTick) {
    return (
      <input
        type="checkbox"
        aria-label={entry.name}
        checked={packed}
        onChange={(e) => onToggle(entry.itemId, e.currentTarget.checked)}
      />
    );
  }
  return (
    <span
      role="img"
      aria-label={packed ? t('pack.packed') : t('pack.notPacked')}
      style="display:inline-block;width:1.2em"
    >
      {packed ? '✓' : ''}
    </span>
  );
}
