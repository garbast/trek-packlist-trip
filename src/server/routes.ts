import { z } from 'zod';
import type { PluginRoute } from 'trek-plugin-sdk';
import type { Envelope } from '../envelope';
import type { ExportApi } from '../shared/types';
import { callCore } from './bridge';

// The host context tripId is a string, so numeric strings are accepted; only plain digit strings (no hex, exponent or whitespace).
const idStrict = z
  .union([z.number(), z.string().regex(/^\d+$/).transform(Number)])
  .pipe(z.number().int().positive());
const text = z.string().min(1);

const table = {
  '/overview': { fn: 'tripOverview', input: z.object({ tripId: idStrict }) },
  '/packView': { fn: 'packView', input: z.object({ tripId: idStrict, memberId: idStrict }) },
  '/assignableLists': { fn: 'assignableLists', input: z.object({}) },
  '/assignList': { fn: 'assignList', input: z.object({ tripId: idStrict, listId: text }) },
  '/setPacked': {
    fn: 'setPacked',
    input: z.object({ tripId: idStrict, itemId: text, packed: z.boolean() }),
  },
} as const satisfies Record<string, { fn: keyof ExportApi; input: z.ZodType }>;

// `userId`, `secret` and `currency` inside `input` are dropped by the non-strict schemas.
const body = z.object({ currency: z.unknown().optional(), input: z.unknown() });

const respond = (envelope: Envelope<unknown>) => ({ status: 200, body: envelope });

export const routes: PluginRoute[] = Object.entries(table).map(([path, { fn, input }]) => ({
  method: 'POST',
  path,
  auth: true,
  async handler(req, ctx) {
    const parsedBody = body.safeParse(req.body);
    const parsedInput = parsedBody.success ? input.safeParse(parsedBody.data.input) : null;
    if (!parsedBody.success || !parsedInput?.success) return respond({ ok: false, error: 'bad_request' });
    const result = await callCore(
      ctx,
      req,
      fn,
      parsedInput.data as never,
      parsedBody.data.currency,
    );
    return respond(result);
  },
}));
