# trek-packlist-trip (trip plugin) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the `trek-packlist-trip` TREK `trip-page` plugin: a trip tab showing every trip member's packing progress, the selected member's assigned list grouped by category with weight/price totals, ticking for the member themself, and the list picker — all data coming from the core plugin `trek-packlist` through its secret-guarded exports.

**Architecture:** Same toolchain as the core (`/mnt/data/projects/TREK-packlist`): TypeScript in `src/`, esbuild into committed `server/index.js` (CommonJS `definePlugin`) and `client/index.html` (Preact inlined, `<!-- trek:ui -->`). The server holds no data: five authenticated `POST` routes translate the iframe's calls into `ctx.plugins.call('trek-packlist', fn, { secret, userId, currency, … })`, with `userId` taken from `req.user.id` and the secret from `ctx.config.bridgeSecret`. Every route answers HTTP 200 with an envelope so the UI can tell setup problems from permission errors (the TREK host drops non-2xx bodies).

**Tech Stack:** as the core — Node 22+, TypeScript strict, esbuild, Preact, zod, Vitest (+ jsdom, @testing-library/preact), ESLint (typescript-eslint), `trek-plugin-sdk@^1.10.0`.

**Spec:** `/mnt/data/projects/TREK-packlist/docs/superpowers/specs/2026-12-11-gear-closet-plugin-design.md` (revision 3; lives in the core repo). Read "Architecture", "Constraints", "Trip assignment", "Packed state", "UI → Trip plugin", "Revocation and deletion effects". Plan 2 of 3; plan 1 (core) is merged on the core repo's `main`.

## Global Constraints

- Manifest: `"id": "trek-packlist-trip"`, `"name": "Gear"` (the trip tab label is the manifest name), `"type": "trip-page"`, `"trek": ">=5.3.0 <6.0.0"`, `"apiVersion": 1`, `"nativeModules": false`, `"license": "MIT"`, `"author": "Sebastian Fischer"`, `"homepage": "https://github.com/garbast/trek-packlist-trip"`, `"icon": "ListChecks"`, `"capabilities": { "tripPage": { "position": 4 } }` (lands directly after Lists with the packing addon on and no tours addon; one slot off otherwise — spec), `"pluginDependencies": [{ "id": "trek-packlist", "version": ">=0.1.0 <2.0.0" }]`, `"permissions": []`, no `egress`.
- Settings: `[{ "key": "bridgeSecret", "label": "Bridge secret (same value as in Gear Closet)", "input_type": "password", "secret": true, "hint": "Generate it in the Gear Closet plugin's instance settings and paste the same value here." }]`.
- Core exports used, exactly as in the core's `src/shared/types.ts` `ExportApi`: `tripOverview`, `packView`, `assignableLists`, `assignList`, `setPacked`; each returns its result or a `BridgeError` value.
- `userId` sent to the core is ALWAYS `req.user.id` from the authenticated route, never a value from the iframe.
- Route response envelope (always HTTP 200 for handled cases): `{ ok: true, data } | { ok: false, error: TripError }` with `type TripError = 'not_configured' | 'secret_mismatch' | 'core_unavailable' | 'forbidden' | 'not_found' | 'bad_request' | 'internal'`.
- Shared files copied verbatim from the core repo (`src/shared/types.ts`, `src/shared/units.ts`, `src/shared/money.ts`) — never edited here; refreshed only via `npm run sync-shared`.
- UI strings English and German (`de*` → German). Weight display follows `formats.distanceUnit` (`'metric' | 'imperial'`); money via the server-converted `converted` value, original in a tooltip, per-currency lines when `converted` is null.
- Built bundles committed; a build-drift test fails when they differ from a fresh build (same pattern as the core's `Tests/build.test.ts` with `OUT_DIR`).
- Commit messages `[FEATURE|TASK|BUGFIX|CHORE] Title` + description, no co-author lines, never `git -C`. Tests in `Tests/`.

## Review Focus

1. **Core plugin missing/disabled or secret not configured**: the tab shows a clear notice (admin: install/enable Gear Closet, or set the same bridge secret) instead of an error toast loop → pinned in Task 3 (`maps a plugins.call refusal to core_unavailable`, `maps bridge_not_configured`) and Task 5 (`shows the setup notice`).
2. **Switching trips while a request is in flight** (context `tripId` changes): no data from the previous trip appears → pinned in Task 5 (`ignores a stale overview from the previous trip`).
3. **Double-click / rapid clicks on a pack checkbox**: exactly one `setPacked` per click sequence step, final state equals the server's → pinned in Task 6 (`serializes ticks`).
4. **Guests and members without a list**: they show "no list yet"; only the member themself sees the picker; nobody ticks for others → pinned in Task 6 (`other member's view is read-only`, `guest shows no list yet without picker`).
5. **Revoked list** (assignment `available: false`): the member sees "list no longer available" plus the picker; others see the notice only → pinned in Task 7 (`unavailable state offers the picker to the member only`).

---

## File Structure

```
trek-plugin.json  package.json  tsconfig.json  eslint.config.js  vitest.config.ts
.gitignore  .gitattributes  LICENSE  README.md  docs/screenshot.png  dev-fixtures.json
scripts/build.mjs            esbuild server + client inline (OUT_DIR support)
scripts/sync-shared.mjs      copies shared files from the core repo
server/index.js  client/index.html     GENERATED, committed
src/shared/{types,units,money}.ts      COPIED from core (header comment, do not edit)
src/server/index.ts          definePlugin wiring
src/server/bridge.ts         callCore(): secret/user injection + error mapping
src/server/routes.ts         the five routes
src/client/main.tsx  app.tsx  api.ts  i18n.ts  context.ts  format.ts  trek.d.ts
src/client/views/{MemberSidebar,PackView,ListPicker,Notice}.tsx
Tests/**
```

---

### Task 1: Scaffold, build pipeline, manifest

**Files:** Create everything in the file structure except `src/server/{bridge,routes}.ts`, `src/client/views/*`, `src/shared/*`, README/screenshot/fixtures. Copy and adapt from the core repo: `scripts/build.mjs` (with `OUT_DIR`), `tsconfig.json`, `eslint.config.js`, `vitest.config.ts`, `.gitattributes`, `.gitignore`, `LICENSE`, `src/client/index.html` template, `package.json` (name `trek-packlist-trip`, version `0.1.0`, same scripts and dev tooling; no `pg`, no `papaparse`).
- Test: `Tests/build.test.ts`

**Interfaces:** Produces `npm run build|test|lint|typecheck`; committed bundles.

- [ ] **Step 1: Write the failing test** `Tests/build.test.ts`: `builds a loadable plugin definition` (bundle evaluated with the core's require shim pattern has `routes` array), `inlines the client and keeps the trek:ui marker`, `has a valid manifest` (`validateManifest(...).ok`, and `manifest.type === 'trip-page'`, `capabilities.tripPage.position === 4`, `pluginDependencies[0].id === 'trek-packlist'`), `committed bundles match a fresh build` (build into a temp `OUT_DIR`, byte-compare).
- [ ] **Step 2: Run** `npx vitest run Tests/build.test.ts` → FAIL.
- [ ] **Step 3: Implement** the scaffold and a minimal `src/server/index.ts` (`definePlugin({ routes: [] })`) and `src/client/main.tsx`.
- [ ] **Step 4: Run** `npm run build && npm test && npm run lint && npm run typecheck` → PASS.
- [ ] **Step 5: Commit** `[TASK] Scaffold trip plugin repository and build pipeline`.

---

### Task 2: Shared files sync

**Files:** Create `scripts/sync-shared.mjs`, `src/shared/types.ts`, `src/shared/units.ts`, `src/shared/money.ts`. Test: `Tests/shared/sync.test.ts`.

**Interfaces:**
- Produces: `npm run sync-shared` (script `node scripts/sync-shared.mjs`) copying `types.ts`, `units.ts`, `money.ts` from `${CORE_REPO:-../TREK-packlist}/src/shared/` and prepending exactly `// Copied from trek-packlist src/shared/<file> — do not edit here; run \`npm run sync-shared\`.\n`. Fails with a clear message when the core path is missing.
- The copied `types.ts` exports at least `Money`, `PriceTotals`, `EntryView`, `CategoryGroup`, `ListView` (with `ownerClosetId`), `BridgeAuth`, `MemberOverview`, `PackViewResult`, `ExportApi`, `BridgeError`.

- [ ] **Step 1: Write the failing test**: `every shared file carries the copy header`; `copied bodies equal the core files` — skipped (`it.skipIf`) when the core repo is not present at `CORE_REPO`/`../TREK-packlist`, otherwise compares content after the header; `exposes the export contract` (type-level: `expectTypeOf<ExportApi['packView']>` returns `Promise<PackViewResult | BridgeError>`).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** the script, run it once. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `[TASK] Add shared contract files synced from the core plugin`.

---

### Task 3: Bridge client and routes

**Files:** Create `src/server/bridge.ts`, `src/server/routes.ts`; modify `src/server/index.ts`. Test: `Tests/server/routes.test.ts`.

**Interfaces:**
- Consumes: `ExportApi`, `BridgeError` from `src/shared/types.ts`.
- Produces:
  - `callCore<K extends keyof ExportApi>(ctx: PluginContext, req: PluginRequest, fn: K, args: Omit<Parameters<ExportApi[K]>[0], 'secret' | 'userId' | 'currency'>, currency: unknown): Promise<Envelope<Awaited<ReturnType<ExportApi[K]>>>>` where `type Envelope<T> = { ok: true; data: Exclude<T, BridgeError> } | { ok: false; error: TripError }`.
    - `secret = ctx.config.bridgeSecret` (string; empty/unset → `{ ok: false, error: 'not_configured' }` without calling the core).
    - `userId = req.user.id` (missing user → `forbidden`).
    - A result with an `error` field maps `bridge_not_configured → not_configured`, `bridge_secret_mismatch → secret_mismatch`, `forbidden|not_found|bad_request` 1:1.
    - A thrown `ctx.plugins.call` (dependency not active / not satisfied / not exported → message contains `RESOURCE_FORBIDDEN` or `not active`) → `core_unavailable`; any other throw → `internal` and `ctx.log.error`.
  - Routes (all `POST`, `auth: true`, JSON envelope, HTTP 200; body `{ currency?: string, input }` validated with zod; invalid → `{ ok: false, error: 'bad_request' }`):
    - `/overview` input `{ tripId: number }` → `tripOverview`
    - `/packView` input `{ tripId: number, memberId: number }` → `packView`
    - `/assignableLists` input `{}` → `assignableLists`
    - `/assignList` input `{ tripId: number, listId: string }` → `assignList`
    - `/setPacked` input `{ tripId: number, itemId: string, packed: boolean }` → `setPacked`
  - `tripId`/`memberId` positive integers (coerce numeric strings — the host context `tripId` is a string).

- [ ] **Step 1: Write the failing tests** with `createMockHost({ config: { bridgeSecret: 's3cret' }, actingUserId: 7, pluginExports: { 'trek-packlist': { … } } })` and `host.run(def).route({ method: 'POST', path }, { body, user: { id: 7, username: 'u', isAdmin: false } })` (check `mock-host.ts` for the exact request defaults):
  - `forwards secret and req.user.id, never an id from the body` (body input contains `userId: 99`; the export receives `userId: 7`, `secret: 's3cret'`).
  - `passes the currency through` (`currency: 'USD'`).
  - `returns not_configured without calling the core when the secret is unset`.
  - `maps bridge_secret_mismatch to secret_mismatch`, `maps forbidden through`.
  - `maps a plugins.call refusal to core_unavailable` (no `pluginExports` entry).
  - `logs and returns internal on an unexpected throw`.
  - `rejects a non-numeric tripId with bad_request`; `accepts tripId "12" as 12`.
  - `answers HTTP 200 with the envelope in every case`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `[FEATURE] Add bridge routes to the core plugin`.

---

### Task 4: UI shell, API client, i18n

**Files:** Create `src/client/{app.tsx,api.ts,i18n.ts,context.ts,format.ts,trek.d.ts}`, `src/client/views/Notice.tsx`; modify `src/client/main.tsx`. Tests: `Tests/client/api.test.ts`, `Tests/client/i18n.test.ts`, `Tests/client/context.test.ts`.

**Interfaces:**
- `normalizeContext(raw): TripCtx` → `{ tripId: number | null, userId: number | null, locale: string, lang: 'de' | 'en', system: 'metric' | 'imperial', currency: string | null, dir: 'ltr' | 'rtl' }` (`tripId`/`userId` parsed from strings; `distanceUnit === 'imperial'` → imperial; locale `formats.locale ?? locale ?? 'en'`; currency only if `^[A-Z]{3}$`).
- `call<T>(route: 'overview' | 'packView' | 'assignableLists' | 'assignList' | 'setPacked', input: unknown, ctx: TripCtx): Promise<Envelope<T>>` — `trek.invoke('/' + route, { method: 'POST', body: { currency, input } })`; a rejected invoke → `{ ok: false, error: 'internal' }`.
- `t(key, vars?)` with `en`/`de` dictionaries (type-checked parity).
- `Notice({ error: TripError })`: `not_configured`/`secret_mismatch` → "The administrator needs to set the same bridge secret in Gear Closet and Gear" (+ German); `core_unavailable` → "The Gear Closet plugin is not installed or not enabled"; others → generic message with a retry button.
- `app.tsx`: waits for context with a `tripId`; renders the two-pane layout (sidebar + content) keyed by `tripId`.

- [ ] **Step 1: Write the failing tests**: `normalizeContext parses string ids and maps imperial`, `drops an invalid currency`, `de and en define the same keys`, `call posts currency and input`, `call turns a rejected invoke into internal`.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit** `[FEATURE] Add trip tab shell, API client and translations`.

---

### Task 5: Member sidebar

**Files:** Create `src/client/views/MemberSidebar.tsx`; modify `src/client/app.tsx`. Test: `Tests/client/MemberSidebar.test.tsx` (`// @vitest-environment jsdom`).

**Interfaces:**
- Consumes `call('overview', { tripId })` → `{ members: MemberOverview[] }`.
- Sidebar heading "In this trip" / "In dieser Reise"; one row per member in server order: name, then `packed/total` (e.g. `6/15`) with a small progress bar when `progress` is set, "no list yet" when `assignment` is null, "list no longer available" when `assignment.available` is false. The actor's own row is marked "you" and is selected by default; selection is kept in `trek.session` under `member:<tripId>` (failures ignored).
- Overview loads on mount and whenever the document becomes visible again (`visibilitychange`); a manual refresh button; latest-wins guard (request counter) and the tab content keyed by `tripId`.
- An envelope error renders `Notice` instead of the sidebar.

- [ ] **Step 1: Write the failing tests**: `renders progress 6/15 and no list yet`, `selects the actor by default`, `shows the setup notice for not_configured`, `shows the core-missing notice for core_unavailable`, `ignores a stale overview from the previous trip` (first overview resolves after the context switched to another trip → not rendered), `reloads on visibilitychange`.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit** `[FEATURE] Add trip member sidebar with packing progress`.

---

### Task 6: Pack view and ticking

**Files:** Create `src/client/views/PackView.tsx`; modify `src/client/app.tsx`. Test: `Tests/client/PackView.test.tsx`.

**Interfaces:**
- Consumes `call('packView', { tripId, memberId })` → `PackViewResult`; `call('setPacked', { tripId, itemId, packed })`.
- Header: list name, progress bar (`packedItemIds ∩ entries` / entries), hint "Edit this list on the Gear Closet page" (no link — plugins cannot navigate to each other).
- Groups in server order; per group name (null → "Uncategorized"), weight (`formatWeight`), price; rows: checkbox (only when `canTick`, otherwise a read-only tick mark), `quantity ×`, name, `manufacturer · product`, line weight, line price (`converted` × quantity when present, original in tooltip), owner badge for `owner !== null`, worn marker ("1 worn") when `wornQuantity > 0`, archived badge.
- Footer: total, worn, pack weight, total price (`converted` or per-currency lines).
- Ticking: optimistic toggle, one request at a time (in-flight ref; further clicks queue the latest desired state per item and are sent after the current request), then re-fetch `packView` with a latest-wins guard; on an error revert to server state and show the error.
- `state === 'none'`: "no list yet" (picker only when `canChange`, Task 7); trip guests behave exactly like this.

- [ ] **Step 1: Write the failing tests**: `renders groups, totals and the worn marker`, `shows per-currency totals when converted is null`, `ticks and re-fetches`, `serializes ticks` (three fast clicks on one item → requests sent strictly one after another and the final UI equals the last server response), `other member's view is read-only` (`canTick: false` → no checkboxes), `guest shows no list yet without picker` (`state: 'none'`, `canChange: false`), `reverts a failed tick`.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit** `[FEATURE] Add pack view with ticking`.

---

### Task 7: List picker and unavailable state

**Files:** Create `src/client/views/ListPicker.tsx`; modify `src/client/views/PackView.tsx`. Test: `Tests/client/ListPicker.test.tsx`.

**Interfaces:**
- Consumes `call('assignableLists', {})` → `Array<{ id, name, ownerName }>`; `call('assignList', { tripId, listId })`.
- Shown only when `canChange` (the member themself): "change list" button when `state === 'ok'`; directly when `state === 'none'` or `'unavailable'`. Options show `name` and, for lists of others, `· ownerName`. Empty → "You have no lists yet — create one on the Gear Closet page".
- `state === 'unavailable'`: notice "list no longer available" for everyone; picker only for the member.
- After a successful assign: reload pack view and overview (callback from `app.tsx`). Submit disabled while in flight (ref guard).

- [ ] **Step 1: Write the failing tests**: `assigns a list and reloads`, `unavailable state offers the picker to the member only`, `shows the empty hint`, `double click assigns once`.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS).
- [ ] **Step 5: Commit** `[FEATURE] Add list picker for trip members`.

---

### Task 8: README, screenshot, gates

**Files:** Create `README.md`, `dev-fixtures.json` (trip 10, users 1 and 2), `docs/screenshot.png`; add `playwright` devDependency.

- README sections exactly `## What it does`, `## Screenshots`, `## Permissions` (state that it declares no permissions and reaches data only through its declared dependency `trek-packlist`; no outbound network), `## Setup` (install Gear Closet first; generate the bridge secret there; paste the same value into this plugin's `bridgeSecret`; tab position after Lists), plus `## Development`. ≥ 400 characters of prose. Every statement must match the code.
- [ ] **Step 1: Write README and fixtures.**
- [ ] **Step 2: Capture** `npx trek-plugin-sdk shot` (the dev server has no core plugin, so the screenshot shows the core-missing notice — acceptable placeholder; plan 3 replaces it with a populated one from the test instance).
- [ ] **Step 3: Run** `npm run build && npm test && npm run lint && npm run typecheck && npx trek-plugin-sdk validate` → all pass.
- [ ] **Step 4: Run** `npx trek-plugin-sdk pack --out <scratchpad>/trek-packlist-trip.zip` → contains only `trek-plugin.json`, `README.md`, `LICENSE`, `package.json`, `server/`, `client/`.
- [ ] **Step 5: Commit** `[TASK] Add README, screenshot and dev fixtures`.
