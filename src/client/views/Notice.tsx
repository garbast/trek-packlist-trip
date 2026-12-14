import type { ClientError } from '../api';
import { t, type MessageKey } from '../i18n';

type NoticeError = ClientError;

const TEXT: Partial<Record<NoticeError, MessageKey>> = {
  offline: 'offline.unavailable',
  not_configured: 'notice.secret',
  secret_mismatch: 'notice.secret',
  core_unavailable: 'notice.core',
  forbidden: 'notice.forbidden',
};

// `forbidden` on a mutation means the list is no longer accessible, not that the user left the trip.
const MUTATION_TEXT: Partial<Record<NoticeError, MessageKey>> = { forbidden: 'notice.listAccess' };

// Setup problems are fixable without a reload, so they offer Retry too; only a membership error does not.
const NO_RETRY = new Set<NoticeError>(['forbidden']);

export function Notice({
  error,
  onRetry,
  mutation = false,
}: {
  error: NoticeError;
  onRetry?: () => void;
  mutation?: boolean;
}) {
  const key = (mutation ? MUTATION_TEXT[error] : undefined) ?? TEXT[error];
  return (
    <div class="trek-glass trek-stack" role="alert" style="padding:12px">
      <span>{t(key ?? 'notice.generic')}</span>
      {!NO_RETRY.has(error) && onRetry && (
        <button type="button" class="trek-btn trek-btn--secondary" onClick={onRetry}>
          {t('common.retry')}
        </button>
      )}
    </div>
  );
}
