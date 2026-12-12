import type { TripError } from '../../envelope';
import { t, type MessageKey } from '../i18n';

const TEXT: Partial<Record<TripError, MessageKey>> = {
  not_configured: 'notice.secret',
  secret_mismatch: 'notice.secret',
  core_unavailable: 'notice.core',
  forbidden: 'notice.forbidden',
};

export function Notice({ error, onRetry }: { error: TripError; onRetry?: () => void }) {
  const key = TEXT[error];
  return (
    <div class="trek-glass trek-stack" role="alert" style="padding:12px">
      <span>{t(key ?? 'notice.generic')}</span>
      {!key && onRetry && (
        <button type="button" class="trek-btn trek-btn--secondary" onClick={onRetry}>
          {t('common.retry')}
        </button>
      )}
    </div>
  );
}
