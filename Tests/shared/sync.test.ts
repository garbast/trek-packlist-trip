import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { BridgeError, ExportApi, PackViewResult } from '../../src/shared/types';

const FILES = ['types.ts', 'units.ts', 'money.ts'] as const;
const root = resolve(__dirname, '../..');

// Same resolution as scripts/sync-shared.mjs: the parent of the main checkout's git dir, then ../TREK-packlist.
function coreRepo(): string {
  if (process.env.CORE_REPO) return resolve(process.env.CORE_REPO);
  const commonDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
  return resolve(dirname(dirname(commonDir)), 'TREK-packlist');
}

const header = (file: string) =>
  `// Copied from trek-packlist src/shared/${file} — do not edit here; run \`npm run sync-shared\`.\n`;

describe('shared files', () => {
  it('every shared file carries the copy header', () => {
    for (const file of FILES) {
      const content = readFileSync(resolve(root, 'src/shared', file), 'utf8');
      expect(content.startsWith(header(file))).toBe(true);
    }
  });

  const core = coreRepo();
  it.skipIf(!existsSync(resolve(core, 'src/shared')))('copied bodies equal the core files', () => {
    for (const file of FILES) {
      const copy = readFileSync(resolve(root, 'src/shared', file), 'utf8');
      const original = readFileSync(resolve(core, 'src/shared', file), 'utf8');
      expect(copy.slice(header(file).length)).toBe(original);
    }
  });

  it('exposes the export contract', () => {
    expectTypeOf<ReturnType<ExportApi['packView']>>().toEqualTypeOf<Promise<PackViewResult | BridgeError>>();
  });
});
