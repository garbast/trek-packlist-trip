import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FILES = ['types.ts', 'units.ts', 'money.ts'];
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Default: sibling of the main checkout (works from a git worktree too).
function defaultCoreRepo() {
  const commonDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
  return resolve(dirname(commonDir), '..', 'TREK-packlist');
}

const core = process.env.CORE_REPO ? resolve(process.env.CORE_REPO) : defaultCoreRepo();
const sourceDir = resolve(core, 'src/shared');

if (!existsSync(sourceDir)) {
  console.error(
    `sync-shared: core repo not found at ${core} (missing ${sourceDir}). Set CORE_REPO to the trek-packlist checkout.`,
  );
  process.exit(1);
}

const targetDir = resolve(root, 'src/shared');
mkdirSync(targetDir, { recursive: true });

for (const file of FILES) {
  const source = resolve(sourceDir, file);
  if (!existsSync(source)) {
    console.error(`sync-shared: ${source} does not exist.`);
    process.exit(1);
  }
  const header = `// Copied from trek-packlist src/shared/${file} — do not edit here; run \`npm run sync-shared\`.\n`;
  writeFileSync(resolve(targetDir, file), header + readFileSync(source, 'utf8'));
  console.log(`synced ${file}`);
}
