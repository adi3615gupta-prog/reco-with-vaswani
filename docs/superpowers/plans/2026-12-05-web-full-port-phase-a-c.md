# Website Full Port (Phases A–C) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the website (finpulse-web) run Monthly Audit, Statutory Audit and Income Tax the same way as the desktop app, with browser-folder data that the desktop app can import, and no server.

**Architecture:** The website already answers `/api/...` calls in the browser (`finpulse-web/src/lib/webApi/`), storing each SQLite table as a JSON array in `FinPulse Data/<table>.json` inside the user's chosen folder. This plan adds (1) a shared bundle format that both apps read and write, (2) the missing browser handlers, (3) a desktop import endpoint so website data opens in the desktop app, and (4) ports of the desktop suite code that keep website-only adapters.

**Tech Stack:** React 18, TypeScript, Vite, Vitest + jsdom, Express + better-sqlite3 (desktop `monthly_audit_routes.js`), File System Access API (`webFolderStore.ts`).

**Spec:** `docs/superpowers/specs/2026-12-05-web-full-port-design.md`. Phase D (Notices, Practice & WIP) is out of this plan.

## Global Constraints

- Website build: `VITE_WEB_BUILD=true`; routes from `WEB_ALLOWED_ROUTES` in `finpulse-web/src/lib/webBuild.ts`.
- Tally access on the website only through the FinPulse Tally Bridge extension path in `tallyApi.ts`; no direct localhost calls from website code.
- Website copy is professional English; no Hinglish.
- No serial keys, activation codes or licence checks on the website.
- Desktop behaviour must not change, except the additive import endpoint in Task 2.
- Cloud sync on the website: GET returns "nothing pending"; POST returns HTTP 403 with message "Cloud sync is desktop-only".
- Sign-off on the website: any user, for now. Desktop keeps its JWT role check.
- Commits add only the files they change, by explicit path. Never stage `monthly_audits/`, `reports/`, `Inward 2B Autopilot/`, `.planning/backups/`, `finpulse-web/test_output.xlsx`.
- Baseline before starting: `npx tsc --noEmit -p tsconfig.app.json` in `finpulse-web` reports 30 errors; `npx vitest run` in `finpulse-web` has one known failing test ("steps through modules" in `landingPage.test.tsx`). Record the baseline counts before Task 1 and do not increase them.

## Review Focus

1. **No data folder chosen.** Browser handler called before a folder is picked: must return a clear error or prompt, never write to memory silently. Test: `folderTables.read` returns `[]` and `write` throws a readable error when no folder is set.
2. **Corrupt or partial JSON in the folder.** A table file that is not valid JSON: `readJson` falls back to `[]`; the bundle import must not overwrite other tables. Test: import with one bad table leaves other tables unchanged.
3. **Re-importing the same bundle.** Importing twice must not duplicate rows. Test: bundle import is idempotent by `id`.
4. **Import of a bundle from a newer version.** `version` above what the app knows: reject with a message, write nothing. Test: `parseBundle` rejects `version: 2`.
5. **Tally Bridge extension missing.** Tally-dependent steps show "Offline" and do not throw. Test: `sendTallyRequest` failure returns `{ success: false }` from the handler (already true for `test-connection`; add test for client sync).

---

## File Structure

- Create: `finpulse-web/src/lib/webApi/bundle.ts` — bundle format: build, parse, merge. One responsibility.
- Create: `finpulse-web/src/lib/webApi/monthlyAuditBundle.ts` — web routes for export and import (uses `bundle.ts`).
- Modify: `finpulse-web/src/lib/webApi/monthlyAudit.ts` — add cash-scan, cloud-sync, reco-data, save-working-paper handlers.
- Modify: `finpulse-web/src/lib/webApi/index.ts` — register the new route arrays.
- Modify: `monthly_audit_routes.js` (desktop root) — add `POST /api/monthly-audits/import-bundle`.
- Create: `finpulse-web/src/test/webBundle.test.ts`, `finpulse-web/src/test/webMonthlyAuditHandlers.test.ts`.
- Phase B/C ports: `finpulse-web/src/lib/auditEngine.ts`, `finpulse-web/src/lib/tallyApi.ts`, `finpulse-web/src/pages/AuditModule.tsx`, `finpulse-web/src/pages/IncomeTaxDashboard.tsx`, `finpulse-web/src/pages/MonthlyAuditSuite.tsx`, `finpulse-web/src/components/monthly-audit/` and the desktop-only engine modules listed in Task 5.

---

### Task 1: Bundle format

**Files:**
- Create: `finpulse-web/src/lib/webApi/bundle.ts`
- Test: `finpulse-web/src/test/webBundle.test.ts`

**Interfaces:**
- Produces:
  - `export const BUNDLE_FORMAT = 'finpulse-monthly-audit'`
  - `export const BUNDLE_VERSION = 1`
  - `export const MONTHLY_AUDIT_TABLES: readonly string[]` = `['monthly_audits','audit_checklists','audit_observations','audit_pending_points','audit_verification_data','audit_voucher_samples','monthly_audit_clients','monthly_audit_cash_scans']`
  - `export interface Bundle { format: string; version: number; exportedAt: string; tables: Record<string, Row[]> }`
  - `export function buildBundle(tables: Record<string, Row[]>, now?: Date): Bundle`
  - `export function parseBundle(input: unknown): Bundle` — throws `Error` with message on wrong format or version above `BUNDLE_VERSION`; drops tables not in `MONTHLY_AUDIT_TABLES`.
  - `export function mergeRows(existing: Row[], incoming: Row[]): Row[]` — keyed by `id`; incoming wins; order: existing order, then new rows.

- [ ] **Step 1: Write the failing test**

```ts
// finpulse-web/src/test/webBundle.test.ts
import { describe, it, expect } from 'vitest';
import { buildBundle, parseBundle, mergeRows, BUNDLE_VERSION, MONTHLY_AUDIT_TABLES } from '@/lib/webApi/bundle';

describe('bundle', () => {
  it('round-trips tables', () => {
    const b = buildBundle({ monthly_audits: [{ id: 'a1' }] });
    const back = parseBundle(JSON.parse(JSON.stringify(b)));
    expect(back.tables.monthly_audits).toEqual([{ id: 'a1' }]);
    expect(back.version).toBe(BUNDLE_VERSION);
  });
  it('rejects a newer version and writes nothing', () => {
    expect(() => parseBundle({ format: 'finpulse-monthly-audit', version: 2, tables: {} })).toThrow(/version/i);
  });
  it('rejects a wrong format', () => {
    expect(() => parseBundle({ format: 'other', version: 1, tables: {} })).toThrow(/format/i);
  });
  it('drops unknown tables', () => {
    const b = parseBundle({ format: 'finpulse-monthly-audit', version: 1, tables: { monthly_audits: [], evil: [] } });
    expect(Object.keys(b.tables)).toEqual(['monthly_audits']);
    expect(MONTHLY_AUDIT_TABLES).toContain('monthly_audits');
  });
  it('merge is idempotent by id', () => {
    const once = mergeRows([{ id: 'x', v: 1 }], [{ id: 'x', v: 2 }, { id: 'y' }]);
    const twice = mergeRows(once, [{ id: 'x', v: 2 }, { id: 'y' }]);
    expect(twice).toEqual(once);
    expect(once).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run (in `finpulse-web`): `npx vitest run src/test/webBundle.test.ts`
Expected: FAIL with "Cannot find module '@/lib/webApi/bundle'".

- [ ] **Step 3: Implement `bundle.ts`** with the signatures above. Use a `Map` keyed by `String(row.id)` for `mergeRows`; rows without `id` are appended.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/test/webBundle.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add finpulse-web/src/lib/webApi/bundle.ts finpulse-web/src/test/webBundle.test.ts
git commit -m "feat(web): shared monthly audit bundle format"
```

---

### Task 2: Desktop import endpoint

**Files:**
- Modify: `monthly_audit_routes.js` (root). Add `POST /api/monthly-audits/import-bundle` next to the existing monthly routes.
- Test: a Node test next to existing desktop route tests (find with `Glob src/**/*monthly*test*` and `tests/`; follow the file that already tests `monthly_audit_routes.js`).

**Interfaces:**
- Consumes: bundle shape from Task 1 (`format`, `version`, `tables`).
- Produces: response `{ success: true, counts: Record<string, number> }` on success; HTTP 400 `{ success: false, error }` for wrong format or version above 1.

- [ ] **Step 1: Write the failing test** — POST a v1 bundle with one `monthly_audits` row; assert 200, `counts.monthly_audits === 1`, and the row is readable through the existing `GET /api/monthly-audits/:id` route. POST the same bundle again; assert the row count is still 1. POST `version: 2`; assert 400 and no rows written.

- [ ] **Step 2: Run test to verify it fails**. Expected: 404 or assertion failure on the new route.

- [ ] **Step 3: Implement.** Wrap all inserts in one `db.transaction`. For each table in the list from Task 1 that exists in the bundle, use `INSERT OR REPLACE` with the columns that exist in the table (read them with `PRAGMA table_info`). Skip unknown tables. Desktop JWT role check is not added to this endpoint; it uses the same auth middleware as other `/api/monthly-audits` routes.

- [ ] **Step 4: Run test to verify it passes.** Also run the existing desktop route tests to confirm no regression.

- [ ] **Step 5: Commit**

```bash
git add monthly_audit_routes.js <test file path>
git commit -m "feat(monthly-audit): import endpoint for website bundles"
```

---

### Task 3: Website export and import handlers

**Files:**
- Create: `finpulse-web/src/lib/webApi/monthlyAuditBundle.ts`
- Modify: `finpulse-web/src/lib/webApi/index.ts` (register the routes with the other route arrays)
- Test: `finpulse-web/src/test/webMonthlyAuditHandlers.test.ts`

**Interfaces:**
- Consumes: `buildBundle`, `parseBundle`, `mergeRows`, `MONTHLY_AUDIT_TABLES` from Task 1; `Tables` and `Route` from `types.ts`.
- Produces: `export const monthlyAuditBundleRoutes: Route[]` with:
  - `GET /api/monthly-audits/export-bundle` → `buildBundle` of all `MONTHLY_AUDIT_TABLES` read through `t.read`.
  - `POST /api/monthly-audits/import-bundle` → `parseBundle(body)`, then for each table `t.write(table, mergeRows(await t.read(table), rows))`; returns `{ success: true, counts }`. On parse error returns `[400, { success: false, error }]` and writes nothing.

- [ ] **Step 1: Write the failing test** with an in-memory `Tables` object (`read`/`write` backed by a `Map`). Cases: export contains every table key; import then export returns the same rows; import of `version: 2` leaves the map unchanged; a second identical import does not duplicate rows.

- [ ] **Step 2: Run test to verify it fails.** Expected: module not found.

- [ ] **Step 3: Implement** the two routes; register them in `index.ts` next to `monthlyAuditRoutes`.

- [ ] **Step 4: Run test to verify it passes.**

- [ ] **Step 5: Website UI hook.** In `finpulse-web/src/pages/MonthlyAuditSuite.tsx` (after Task 5), add two buttons "Export data file" and "Import data file" that call these routes through `safeApiFetch`. Test in Task 5.

- [ ] **Step 6: Commit**

```bash
git add finpulse-web/src/lib/webApi/monthlyAuditBundle.ts finpulse-web/src/lib/webApi/index.ts finpulse-web/src/test/webMonthlyAuditHandlers.test.ts
git commit -m "feat(web): monthly audit export and import handlers"
```

---

### Task 4: Missing website handlers for Monthly Audit

**Files:**
- Modify: `finpulse-web/src/lib/webApi/monthlyAudit.ts` (append handlers to the existing `monthlyAuditRoutes` array; keep the same request and response shapes as `monthly_audit_routes.js`).
- Test: `finpulse-web/src/test/webMonthlyAuditHandlers.test.ts` (extend).

**Interfaces:**
- `GET /api/monthly-audit-cash-scans?client_gstin&fy` → rows from `monthly_audit_cash_scans` filtered by `client_gstin` and `fy`.
- `POST /api/monthly-audit-cash-scans` → appends a row with `id` (`rid()`), returns it.
- `GET /api/monthly-audits/cloud-sync-pending?client_gstin&fy` → `[]`.
- `GET /api/monthly-audits/:id/cloud-sync-state` → `{ state: 'LOCAL_ONLY', pending: false }`.
- `POST /api/monthly-audits/:id/cloud-sync-state` → `[403, { success: false, error: 'Cloud sync is desktop-only' }]`.
- `GET /api/reco-data/clients` → `[]` (the website has no saved reco runs; selector hidden by the page).
- `POST /api/monthly-audits/:id/save-working-paper` → writes the body as JSON to `Monthly Audits/<client>/<fy>/<month>/working-paper.json` through `t.writeFile` (reuse `auditFolder` helper in the file), returns `{ success: true, path }`.

- [ ] **Step 1: Write the failing tests**, one per handler, asserting the status and body above. Include the no-folder case for `save-working-paper` (expect a readable error, not a thrown exception).

- [ ] **Step 2: Run to verify they fail.**

- [ ] **Step 3: Implement** each handler in `monthlyAudit.ts`. Do not add a handler for `/api/monthly-audits/:id/cloud-sync-state` PUT; the desktop route list does not use it on the website.

- [ ] **Step 4: Run to verify they pass.** Run the full web test file.

- [ ] **Step 5: Commit**

```bash
git add finpulse-web/src/lib/webApi/monthlyAudit.ts finpulse-web/src/test/webMonthlyAuditHandlers.test.ts
git commit -m "feat(web): monthly audit cash scan, cloud-sync and working-paper handlers"
```

---

### Task 5: Port Monthly Audit page and engine (Phase A)

**Files:**
- Replace: `finpulse-web/src/pages/MonthlyAuditSuite.tsx` with the desktop `src/pages/MonthlyAuditSuite.tsx`, then re-apply website adapters (no `page.goto`-style server URLs; all API calls via `safeApiFetch`; export/import buttons from Task 3).
- Copy: `src/components/monthly-audit/` → `finpulse-web/src/components/monthly-audit/`.
- Copy the pure engine modules the page imports, if missing on the website: `monthlyAuditCrux.ts`, `monthlyAuditNextStep.ts`, `monthlyAuditRelease.ts`, `monthlyAuditFont.ts`, `cashScan.ts`, `salesRecoSource.ts`, `purchaseRecoSource.ts`, `tdsReceivableRecon.ts`, `expenseAnalysis.ts`, `incomeAnalysis.ts`, `partyLedgerScan.ts`, `loanLedgerScan.ts`, `salaryScan.ts`, `partyBills.ts`, `partyLedgerExcel.ts`, `queryFollowUps.ts`, `contentHash.ts`, into `finpulse-web/src/lib/`.
- Modify: `finpulse-web/src/lib/monthlyAuditEngine.ts` only where the desktop change is calculation (desktop wins).

**Interfaces:**
- Consumes: Task 3 export/import routes; Task 4 handlers.
- Produces: the page renders the same sections and steps as desktop; the website-only branches are the ones behind `IS_WEB_BUILD` and the Tally-offline state.

- [ ] **Step 1: Write the failing smoke test** `finpulse-web/src/test/monthlyAuditPort.test.tsx`: renders `MonthlyAuditSuite` with `IS_WEB_BUILD` true and no folder selected; expects the text "No Clients Configured in Master Vault" or the folder prompt, and no unhandled error. Also expects a button labelled "Export data file".

- [ ] **Step 2: Run to verify it fails** (`npx vitest run src/test/monthlyAuditPort.test.tsx`). Expected: missing button or module errors.

- [ ] **Step 3: Copy files and fix imports.** Run `npx tsc --noEmit -p tsconfig.app.json` and fix only errors in the files touched by this task. Keep the baseline count from Global Constraints for unrelated files.

- [ ] **Step 4: Run the smoke test and the existing Monthly Audit web tests** (`npx vitest run src/test/monthlyAudit`). Expected: PASS. Any test that asserted the old website text is updated to the new text, with the reason in the commit message.

- [ ] **Step 5: Commit** (explicit paths only, list the files actually copied).

```bash
git add finpulse-web/src/pages/MonthlyAuditSuite.tsx finpulse-web/src/components/monthly-audit finpulse-web/src/lib/<each copied module> finpulse-web/src/test/monthlyAuditPort.test.tsx
git commit -m "feat(web): port monthly audit suite from desktop (phase A)"
```

---

### Task 6: Port Statutory Audit and Tally API (Phase B)

**Files:**
- Modify: `finpulse-web/src/lib/auditEngine.ts` — port desktop calculation changes; keep website storage calls.
- Modify: `finpulse-web/src/lib/tallyApi.ts` — port the ~70 real-line diff; keep the Tally Bridge path.
- Modify: `finpulse-web/src/pages/AuditModule.tsx` — port desktop changes; keep website adapters.

**Interfaces:**
- `auditEngine.ts` exported functions keep their current names and signatures (check with `grep -n "^export" finpulse-web/src/lib/auditEngine.ts` before and after).
- `tallyApi.ts` `sendTallyRequest(xml, { host, port }, timeoutMs)` keeps its signature.

- [ ] **Step 1: Write the failing tests** by copying the desktop tests for `auditEngine` (under `src/lib/__tests__/` or `src/test/`) into the website test folder, adjusted to website imports. Expect failures where desktop behaviour is not yet ported.

- [ ] **Step 2: Run to verify they fail.**

- [ ] **Step 3: Port the changes** (`git diff --no-index` between the two files to see them). Desktop calculation wins; website I/O stays.

- [ ] **Step 4: Run the tests and `tsc`.** Expected: PASS; no new `tsc` errors.

- [ ] **Step 5: Commit**

```bash
git add finpulse-web/src/lib/auditEngine.ts finpulse-web/src/lib/tallyApi.ts finpulse-web/src/pages/AuditModule.tsx <test files>
git commit -m "feat(web): port statutory audit engine and tally api (phase B)"
```

---

### Task 7: Port Income Tax (Phase C)

**Files:**
- Modify: `finpulse-web/src/pages/IncomeTaxDashboard.tsx` — port the ~60 real-line diff from `src/pages/IncomeTaxDashboard.tsx`, keep the `IS_WEB_BUILD` browser calculation branch.

**Interfaces:**
- Both paths call `compareRegimes(taxpayer, incomes, deds)` from `incomeTaxEngine.ts`; the website branch is the only one that does not call the server.

- [ ] **Step 1: Write the failing test** `finpulse-web/src/test/incomeTaxPort.test.tsx`: with `IS_WEB_BUILD` true, entering a salary and clicking calculate shows "Calculation Complete" and a non-zero tax figure, with no network request.

- [ ] **Step 2: Run to verify it fails.**

- [ ] **Step 3: Port the desktop changes** in the file; keep the browser branch.

- [ ] **Step 4: Run the test and `tsc`.** Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add finpulse-web/src/pages/IncomeTaxDashboard.tsx finpulse-web/src/test/incomeTaxPort.test.tsx
git commit -m "feat(web): port income tax dashboard changes (phase C)"
```

---

### Task 8: Full verification

**Files:** none changed unless a check fails.

- [ ] **Step 1: Type check.** Run `npx tsc --noEmit -p tsconfig.app.json` in `finpulse-web`. Expected: error count ≤ 30 (baseline), and zero errors in files this plan touched (`grep` the output for each touched file name).
- [ ] **Step 2: Web tests.** Run `npx vitest run` in `finpulse-web`. Expected: no new failures beyond the one known landing test.
- [ ] **Step 3: Web build.** Run `$env:VITE_WEB_BUILD='true'; npm run build` in `finpulse-web`. Expected: build succeeds.
- [ ] **Step 4: Desktop build and tests.** Run `npm run build` and `npm test` at the repo root. Expected: same result as before this plan started.
- [ ] **Step 5: Desktop import check.** Run the Task 2 test. Expected: PASS.
- [ ] **Step 6: Report** the before and after counts for each command in the final message. Do not deploy and do not push; deploy and push need the owner's go-ahead.

---

## Notes for the executor

- Phase D (Notices & Orders, Practice & WIP) has its own design doc and is not in this plan.
- The Statutory Audit and Monthly Audit website files were older than desktop; desktop wins for calculations, website keeps I/O. If a conflict is not covered by that rule, stop and ask the owner.
- Routes, storage paths and table names must match the desktop, because the bundle is read by the desktop import in Task 2.
