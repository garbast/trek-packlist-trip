import { useEffect, useRef, useState } from 'preact/hooks';
import { call, type ClientError } from '../api';
import type { TripCtx } from '../context';
import { t } from '../i18n';
import { Notice } from './Notice';
import { useOnlineOnly } from './OfflineStatus';

export interface ListPickerProps {
  ctx: TripCtx;
  currentListId: string | null;
  onAssigned(): void;
}

interface Option {
  id: string;
  name: string;
  ownerName: string;
}

// The trip context carries no display name of the viewer, so the owner suffix is shown for every list.
export function ListPicker({ ctx, currentListId, onAssigned }: ListPickerProps) {
  const tripId = ctx.tripId;
  const [options, setOptions] = useState<Option[] | null>(null);
  const [loadError, setLoadError] = useState<ClientError | null>(null);
  const [assignError, setAssignError] = useState<ClientError | null>(null);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const onlineOnly = useOnlineOnly();
  const counter = useRef(0);
  const inFlight = useRef(false);
  const live = useRef({ ctx, onAssigned, tripId });
  live.current = { ctx, onAssigned, tripId };

  const load = async () => {
    const mine = ++counter.current;
    const result = await call<Option[]>('assignableLists', {}, live.current.ctx);
    if (mine !== counter.current) return;
    if (!result.ok) {
      setLoadError(result.error);
      return;
    }
    setLoadError(null);
    setOptions(result.data);
    setSelected((current) => {
      if (result.data.some((o) => o.id === current)) return current;
      const keep = result.data.find((o) => o.id === currentListId);
      return (keep ?? result.data[0])?.id ?? '';
    });
  };

  useEffect(() => {
    void load();
    return () => {
      counter.current++;
    };
  }, []);

  const assign = async () => {
    if (inFlight.current || tripId === null || selected === '' || selected === currentListId) return;
    inFlight.current = true;
    setBusy(true);
    setAssignError(null);
    const result = await call<{ ok: true }>('assignList', { tripId, listId: selected }, live.current.ctx);
    inFlight.current = false;
    if (live.current.tripId !== tripId) return;
    setBusy(false);
    if (!result.ok) {
      setAssignError(result.error);
      // The list may have been revoked meanwhile, so refresh the offered options.
      if (result.error === 'forbidden') void load();
      return;
    }
    setDone(true);
    live.current.onAssigned();
  };

  if (done) return null;
  if (loadError) return <Notice error={loadError} onRetry={() => void load()} />;
  if (!options) return <p class="trek-muted">{t('common.loading')}</p>;
  if (options.length === 0) return <p class="trek-muted">{t('picker.empty')}</p>;

  return (
    <div class="trek-stack">
      <div class="trek-cluster">
        <select
          class="trek-input"
          aria-label={t('picker.label')}
          value={selected}
          disabled={busy}
          onChange={(e) => setSelected(e.currentTarget.value)}
        >
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.ownerName ? `${o.name} · ${o.ownerName}` : o.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={busy || selected === '' || selected === currentListId}
          {...onlineOnly(() => void assign(), 'trek-btn')}
        >
          {t('picker.assign')}
        </button>
      </div>
      {assignError && <Notice error={assignError} mutation />}
    </div>
  );
}
