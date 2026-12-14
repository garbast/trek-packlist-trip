import type { Envelope, TripError } from '../envelope';
import type { TripCtx } from './context';
import { offline, type PendingEdit, type SendResult } from './offline';

export type Route = 'overview' | 'packView' | 'assignableLists' | 'assignList' | 'setPacked';

/** A server error, or `offline` when the request never got an answer. */
export type ClientError = TripError | 'offline';

/** A route's envelope, or `offline` when the request never got an answer. */
export type Result<T> = Envelope<T> | { ok: false; error: 'offline' };

const INTERNAL = { ok: false, error: 'internal' } as const;
const OFFLINE = { ok: false, error: 'offline' } as const;

/** Reads answered from memory while offline: the last success per route and input. */
const READ_CACHE = new Set<Route>(['overview', 'packView', 'assignableLists']);
const readCache = new Map<string, Envelope<unknown>>();

export function clearReadCache(): void {
  readCache.clear();
}

function isEnvelope(value: unknown): value is Envelope<unknown> {
  const v = value as { ok?: unknown; error?: unknown } | null;
  return !!v && typeof v === 'object' && (v.ok === true || (v.ok === false && typeof v.error === 'string'));
}

/** A rejection without an HTTP status (the host sends `'error'`) means there was no answer. */
function isNetworkFailure(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return code !== undefined && code !== null && typeof code !== 'number';
}

/**
 * The display currency of the last call. Queued edits are sent without a context, but the
 * Gear Closet bridge requires the key (null is fine: it falls back to EUR).
 */
let lastCurrency: string | null = null;

async function send(route: Route, input: unknown, currency: string | null = lastCurrency): Promise<Result<unknown>> {
  try {
    const response = await trek.invoke(`/${route}`, {
      method: 'POST',
      body: { currency, input },
    });
    return isEnvelope(response) ? response : INTERNAL;
  } catch (err) {
    return isNetworkFailure(err) ? OFFLINE : INTERNAL;
  }
}

export async function call<T>(route: Route, input: unknown, ctx: TripCtx): Promise<Result<T>> {
  const cacheKey = READ_CACHE.has(route) ? `${route}:${JSON.stringify(input)}` : null;
  lastCurrency = ctx.currency;
  const result = await send(route, input, ctx.currency);
  if (result.ok === false && result.error === 'offline') {
    offline.markOffline();
    const cached = cacheKey ? readCache.get(cacheKey) : undefined;
    return (cached ?? OFFLINE) as Result<T>;
  }
  if (offline.state().connection === 'offline') offline.markOnline();
  if (cacheKey && result.ok) readCache.set(cacheKey, result);
  return result as Result<T>;
}

/** Sends one queued edit; a network failure leaves it queued, any server answer settles it. */
export async function sendEdit(edit: PendingEdit): Promise<SendResult> {
  const result = await send(edit.op as Route, edit.input);
  if (result.ok) return 'ok';
  if (result.error === 'offline') {
    offline.markOffline();
    return 'offline';
  }
  return 'rejected';
}

/** True when the server answers; never served from the read cache. */
export async function probeServer(): Promise<boolean> {
  const result = await send('assignableLists', {});
  return !(result.ok === false && result.error === 'offline');
}
