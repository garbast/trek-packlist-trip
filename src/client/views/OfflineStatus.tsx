import { useEffect, useId, useRef } from 'preact/hooks';
import { t } from '../i18n';
import { offline, useOffline } from '../offline';

/** The connection line for the docked bar: offline, waiting changes, saving or a hint. */
export function OfflineStatus() {
  const state = useOffline();
  let text = '';
  if (state.hint) text = state.hint;
  else if (state.connection === 'flushing') text = t('offline.saving');
  else if (state.connection === 'offline') {
    text = state.pending > 0 ? t('offline.waiting', { count: state.pending }) : t('offline.offline');
    if (!state.persisted) text += ` (${t('offline.notPersisted')})`;
  }
  if (!text) return null;
  return (
    <span class="trek-muted gc-offline-status" role="status">
      {text}
    </span>
  );
}

/**
 * Every change the server refused after a flush, listed together and dismissed as a whole.
 * Escape, the backdrop and the button close it; focus moves in and back to where it was.
 */
export function RejectedModal() {
  const { rejected } = useOffline();
  if (rejected.length === 0) return null;
  return <RejectedDialog rejected={rejected} />;
}

function RejectedDialog({ rejected }: { rejected: string[] }) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const close = () => offline.dismissRejected();

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    return () => opener?.focus?.();
  }, []);

  return (
    <div
      class="gc-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        ref={panel}
        class="trek-glass trek-stack gc-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            close();
          }
        }}
      >
        <h2 id={titleId} class="trek-subtitle" style="margin:0">
          {t('offline.rejectedTitle')}
        </h2>
        <ul class="gc-rejected">
          {rejected.map((label, index) => (
            <li key={index}>{label}</li>
          ))}
        </ul>
        <div class="trek-cluster" style="justify-content:flex-end">
          <button type="button" class="trek-btn" onClick={close}>
            {t('offline.rejectedOk')}
          </button>
        </div>
      </div>
    </div>
  );
}

export interface OnlineOnlyProps {
  'aria-disabled'?: 'true';
  class?: string;
  title?: string;
  onClick(e: Event): void;
}

/**
 * Guards a control that needs the server: offline it stays in place, marked disabled, and a
 * tap shows "Needs a connection" in the status line instead of acting. `cls` is the control's
 * own class, kept in both states.
 */
export function useOnlineOnly(): (action?: (e: Event) => void, cls?: string) => OnlineOnlyProps {
  const { connection } = useOffline();
  return (action, cls) => {
    if (connection !== 'offline') return { class: cls, onClick: (e) => action?.(e) };
    return {
      'aria-disabled': 'true',
      class: cls ? `${cls} gc-offline-disabled` : 'gc-offline-disabled',
      title: t('offline.needsConnection'),
      onClick: (e) => {
        e.preventDefault();
        offline.showHint(t('offline.needsConnection'));
      },
    };
  };
}
