import type { PluginContext, PluginRequest } from 'trek-plugin-sdk';
import type { Envelope, TripError } from '../envelope';
import type { BridgeError, ExportApi } from '../shared/types';

const CORE_ID = 'trek-packlist';

const ERROR_MAP: Record<BridgeError['error'], TripError> = {
  bridge_not_configured: 'not_configured',
  bridge_secret_mismatch: 'secret_mismatch',
  forbidden: 'forbidden',
  not_found: 'not_found',
  bad_request: 'bad_request',
};

const REFUSAL = /not active|satisfied dependency|does not export|RESOURCE_FORBIDDEN/i;

function isBridgeErrorCode(value: unknown): value is BridgeError['error'] {
  return typeof value === 'string' && Object.hasOwn(ERROR_MAP, value);
}

export async function callCore<K extends keyof ExportApi>(
  ctx: PluginContext,
  req: PluginRequest,
  fn: K,
  args: Omit<Parameters<ExportApi[K]>[0], 'secret' | 'userId' | 'currency'>,
  currency: unknown,
): Promise<Envelope<Awaited<ReturnType<ExportApi[K]>>>> {
  type Result = Envelope<Awaited<ReturnType<ExportApi[K]>>>;
  const secret = ctx.config.bridgeSecret;
  if (typeof secret !== 'string' || secret === '') return { ok: false, error: 'not_configured' };
  const userId = req.user?.id;
  if (typeof userId !== 'number') return { ok: false, error: 'forbidden' };

  let result: unknown;
  try {
    // Caller-controlled keys are spread first so they can never override the injected ones.
    result = await ctx.plugins.call(CORE_ID, fn, { ...args, secret, userId, currency });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (REFUSAL.test(message)) return { ok: false, error: 'core_unavailable' };
    ctx.log.error(`bridge call ${fn} failed`);
    return { ok: false, error: 'internal' };
  }

  if (typeof result !== 'object' || result === null) {
    ctx.log.error(`bridge call ${fn} returned a malformed result`);
    return { ok: false, error: 'internal' };
  }
  if ('error' in result) {
    const code = (result as { error: unknown }).error;
    if (isBridgeErrorCode(code)) return { ok: false, error: ERROR_MAP[code] };
    ctx.log.error(`bridge call ${fn} returned an unknown error code`);
    return { ok: false, error: 'internal' };
  }
  return { ok: true, data: result as Result extends { ok: true; data: infer D } ? D : never } as Result;
}
