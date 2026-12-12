import type { Envelope } from '../envelope';
import type { TripCtx } from './context';

export type Route = 'overview' | 'packView' | 'assignableLists' | 'assignList' | 'setPacked';

const INTERNAL = { ok: false, error: 'internal' } as const;

function isEnvelope(value: unknown): value is Envelope<unknown> {
  const v = value as { ok?: unknown; error?: unknown } | null;
  return !!v && typeof v === 'object' && (v.ok === true || (v.ok === false && typeof v.error === 'string'));
}

export async function call<T>(route: Route, input: unknown, ctx: TripCtx): Promise<Envelope<T>> {
  try {
    const response = await trek.invoke(`/${route}`, {
      method: 'POST',
      body: { currency: ctx.currency, input },
    });
    return isEnvelope(response) ? (response as Envelope<T>) : INTERNAL;
  } catch {
    return INTERNAL;
  }
}
