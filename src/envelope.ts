import type { BridgeError } from './shared/types';

export type TripError =
  | 'not_configured'
  | 'secret_mismatch'
  | 'core_unavailable'
  | 'forbidden'
  | 'not_found'
  | 'bad_request'
  | 'internal';

export type Envelope<T> = { ok: true; data: Exclude<T, BridgeError> } | { ok: false; error: TripError };
