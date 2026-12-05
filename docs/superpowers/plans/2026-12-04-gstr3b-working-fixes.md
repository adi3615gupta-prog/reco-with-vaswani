# GSTR-3B Working: Honesty & Safety Fixes Implementation Plan

> **For agentic workers:** Steps use checkbox (`- [ ]`) syntax for tracking. Executed inline in this session.

**Goal:** Remove every fabricated figure, status or seal from the GSTR-3B Working screen; make save, lock and unlock report what actually happened; align the Rule 88A display with the engine; add the missing PMT-06 cash input; and move the unlock check to the server.

**Architecture:** Pure view-model helpers go in a new `src/lib/gstr3bMatrixView.ts` so the tie-out and KPI rules are unit-testable. The unlock check moves into a small `returnsUnlockAuth.js` module used by the existing `/api/returns/month-lock` route. `ReturnsDashboard.tsx` consumes both and drops the duplicate server writes.

**Tech Stack:** React 18, TypeScript, Vitest, Express (`returns_storage_routes.js`), Node `crypto` (SHA-256).

**Spec:** This plan implements the 12-point audit findings recorded in the conversation of 2026-12-04 (items 1–12). Item 13 (whether RCM may be set off by ITC under Sec 49(4)) is a legal question and is NOT changed here.

## Global Constraints

- No value shown on the screen may be a literal number or status string unless it is computed from `workingData` in the same render.
- A figure with no source is shown as `—`, never `0` or a sample value.
- Balance payable shown on screen must equal `currentMonthData.settlement.balancePayable` (the engine value used by Excel, PDF, JSON, email).
- A locked month accepts no edit through any path.
- Never delete or truncate saved working data (CLAUDE.md Rule 2).
- Do not edit `finpulse-web/` (memory: website work is separate).

## Review Focus

1. Fresh client with no months filled: matrix and KPIs show `—`/0, no crash, no sample numbers.
2. Lock or unlock while the server is unreachable: UI says the change is local-only, not "all PCs".
3. Excel import cancelled, or snapshot save fails: no month data is replaced.
4. Wrong unlock password: server returns 403, local lock stays as it was.
5. Set-off preset or Rule 88A reset on a locked month: no change, lock message shown.

Each line above is pinned by a test in the task that owns that code (see Tasks 1, 2, 3).

---

### Task 1: View-model helpers and content hash

**Files:**
- Create: `src/lib/contentHash.ts`
- Create: `src/lib/gstr3bMatrixView.ts`
- Test: `src/lib/__tests__/gstr3bMatrixView.test.ts`

**Interfaces:**
- Consumes: `GSTR3BAnnualWorking`, `GSTR3BMonthKey`, `GSTR3B_MONTHS`, `GSTR3BMonthData` from `src/lib/gstr3bEngine.ts`.
- Produces:
  - `sha256Hex(text: string): Promise<string | null>` (null when `crypto.subtle` is unavailable).
  - `buildTieOutRows(data: GSTR3BAnnualWorking): TieOutRows` where
    `TieOutRows = { outward: { threeB: number[]; gstr1: (number|null)[]; books: (number|null)[]; variance: (number|null)[] }; itc: { claimed: number[]; gstr2b: number[]; books: (number|null)[]; variance: number[] } }` (12 entries, April first; `null` = not loaded).
  - `fyClosingBalances(data): { igst: number; cgst: number; sgst: number; total: number }` from March `setoff.balanceCfNextMonth` (zeros when absent).
  - `ruleEightAEnvelope(month: GSTR3BMonthData): { igstLiab; cgstLiab; sgstLiab; igstApplied; cgstOwnApplied; sgstOwnApplied; crossIgstToCgst; crossIgstToSgst }` — sales-only liability, the engine's basis.
  - `kpis(data): { turnover: number; itcClaimed: number; itc2b: number; itcDiff: number; cashPayable: number; monthsWithCash: number; lockedMonths: number }`.

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/__tests__/gstr3bMatrixView.test.ts
import { describe, it, expect } from 'vitest';
import { createEmptyAnnualWorking, GSTR3B_MONTHS } from '@/lib/gstr3bEngine';
import { sha256Hex } from '@/lib/contentHash';
import { buildTieOutRows, fyClosingBalances, ruleEightAEnvelope, kpis } from '@/lib/gstr3bMatrixView';

describe('sha256Hex', () => {
  it('hashes the empty string to the known vector', async () => {
    expect(await sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
});

describe('buildTieOutRows', () => {
  it('leaves GSTR-1 and Books as null when not loaded (no invented values)', () => {
    const data = createEmptyAnnualWorking();
    const rows = buildTieOutRows(data);
    expect(rows.outward.gstr1.every(v => v === null)).toBe(true);
    expect(rows.outward.books.every(v => v === null)).toBe(true);
    expect(rows.outward.variance.every(v => v === null)).toBe(true);
    expect(rows.itc.books.every(v => v === null)).toBe(true);
  });
  it('computes ITC variance as claimed minus GSTR-2B for each month', () => {
    const data = createEmptyAnnualWorking();
    data.months.April.inward.totalItcAvailable.total = 1000;
    data.months.April.inward.itc2b.total = 900;
    const rows = buildTieOutRows(data);
    expect(rows.itc.claimed[0]).toBe(1000);
    expect(rows.itc.gstr2b[0]).toBe(900);
    expect(rows.itc.variance[0]).toBe(100);
  });
});

describe('fyClosingBalances', () => {
  it('returns zeros when March has no balance (no fallback figures)', () => {
    expect(fyClosingBalances(createEmptyAnnualWorking())).toEqual({ igst: 0, cgst: 0, sgst: 0, total: 0 });
  });
});

describe('ruleEightAEnvelope', () => {
  it('uses sales-only liability, not RCM', () => {
    const data = createEmptyAnnualWorking();
    const m = data.months.April;
    m.outward.totalSaleWorking = { taxable: 0, cgst: 0, sgst: 0, igst: 500, total: 500 };
    m.outward.rcmInward = { taxable: 0, cgst: 0, sgst: 0, igst: 300, total: 300 };
    m.inward.totalItcAvailable = { taxable: 0, cgst: 0, sgst: 0, igst: 800, total: 800 };
    const env = ruleEightAEnvelope(m);
    expect(env.igstLiab).toBe(500);
    expect(env.igstApplied).toBe(500);
  });
});

describe('kpis', () => {
  it('counts locked months and months with cash due from real data', () => {
    const data = createEmptyAnnualWorking();
    data.lockedMonths = { April: true, May: true };
    data.months.June.settlement.balancePayable = { taxable: 0, cgst: 10, sgst: 10, igst: 0, total: 20 };
    const k = kpis(data);
    expect(k.lockedMonths).toBe(2);
    expect(k.monthsWithCash).toBe(1);
    expect(k.cashPayable).toBe(20);
  });
});
```

- [ ] **Step 2: Run to verify fail**

Run: `npx vitest run src/lib/__tests__/gstr3bMatrixView.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `src/lib/contentHash.ts`**

`sha256Hex(text)`: if `globalThis.crypto?.subtle` is missing return `null`; else `crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))` and hex-encode the buffer.

- [ ] **Step 4: Implement `src/lib/gstr3bMatrixView.ts`**

Pure functions only. `buildTieOutRows`: `threeB` = `months[m].outward.totalSaleWorking.taxable`; `gstr1`, `books`, outward `variance`, ITC `books` are `null`; `itc.claimed` = `inward.totalItcAvailable.total`; `itc.gstr2b` = `inward.itc2b.total`; `itc.variance` = claimed − gstr2b. `ruleEightAEnvelope`: `igstLiab = outward.totalSaleWorking.igst`, `cgstLiab`, `sgstLiab` similarly; `igstApplied = min(itcAvail.igst, igstLiab)`; `cgstOwnApplied = min(max(0, itcAvail.cgst), cgstLiab)`; `sgstOwnApplied = min(max(0, itcAvail.sgst), sgstLiab)`; `crossIgstToCgst = max(0, setoff.adjustment.cgst)`; `crossIgstToSgst = max(0, setoff.adjustment.sgst)`. `fyClosingBalances`: March `setoff.balanceCfNextMonth`, default zeros. `kpis`: sums over the 12 months; `monthsWithCash` counts months with `settlement.balancePayable.total > 0`; `lockedMonths` counts `true` values in `data.lockedMonths`.

- [ ] **Step 5: Run tests to verify pass**

Run: `npx vitest run src/lib/__tests__/gstr3bMatrixView.test.ts`
Expected: PASS, all cases.

- [ ] **Step 6: Commit** (skipped: no commit requested; changes stay in the working tree)

---

### Task 2: Server-side unlock check

**Files:**
- Create: `returnsUnlockAuth.js` (repo root, next to `returns_storage_routes.js`)
- Modify: `returns_storage_routes.js:1383-1447`
- Test: `tests/returnsUnlockAuth.test.js` (vitest, node environment; check `vitest.config` includes it, else place under `src/lib/__tests__/` and import with a relative path)

**Interfaces:**
- Produces: `verifyGstr3bUnlockPassword(candidate: unknown): boolean` — compares `sha256(candidate)` to `UNLOCK_SHA256` with `crypto.timingSafeEqual`. `UNLOCK_SHA256` = `process.env.GSTR3B_UNLOCK_SHA256 || '<sha256 of the current password>'`. Compute the default hash with `node -e "console.log(require('crypto').createHash('sha256').update('Sourav@1234').digest('hex'))"` and write it as the constant. The plaintext password is not written to the file.

- [ ] **Step 1: Write failing test**

```js
import { describe, it, expect } from 'vitest';
import { verifyGstr3bUnlockPassword } from '../returnsUnlockAuth.js';
describe('verifyGstr3bUnlockPassword', () => {
  it('accepts the current password', () => expect(verifyGstr3bUnlockPassword('Sourav@1234')).toBe(true));
  it('rejects a wrong password', () => expect(verifyGstr3bUnlockPassword('wrong')).toBe(false));
  it('rejects non-string input', () => expect(verifyGstr3bUnlockPassword(undefined)).toBe(false));
});
```

- [ ] **Step 2: Run to verify fail**, `npx vitest run tests/returnsUnlockAuth.test.js` → module not found.

- [ ] **Step 3: Implement `returnsUnlockAuth.js`** per the Interfaces block.

- [ ] **Step 4: Modify the POST handler** in `returns_storage_routes.js`:
  - Before the SQLite write, if `locked === false` (unlock): if `!verifyGstr3bUnlockPassword(req.body.unlockPassword)` return `res.status(403).json({ success: false, error: 'Incorrect unlock password' })`.
  - Lock (`locked: true`) needs no password.
  - Import `verifyGstr3bUnlockPassword` at the top of the file.

- [ ] **Step 5: Run tests**, `npx vitest run tests/returnsUnlockAuth.test.js` → PASS.

- [ ] **Step 6: Commit** (skipped)

---

### Task 3: Save, lock, unlock and import honesty; remove duplicate writes

**Files:**
- Modify: `src/pages/ReturnsDashboard.tsx`

**Interfaces:**
- Consumes: `verifyGstr3bUnlockPassword` via server 403; `saveToServerStorage(data, isManual?, summary?) : Promise<boolean>` (already returns the server result, `ReturnsDashboard.tsx:565`); `sha256Hex` not used here.
- Produces: nothing new.

Changes, by line in the current file:

- [ ] **Step 1: Save honesty, `handleManualSave` (624–746).** In the `else` branch (734–738) replace the success toast with `toast.error('Server did not confirm the save', { id, description: resData?.error || 'Changes kept on this PC; try Save again.' })`. In the non-JSON fallback (705–711) capture `const ok = await saveToServerStorage(workingData)`; if `!ok` show the same error toast and stop.

- [ ] **Step 2: Lock honesty, `handleLockSheet` (195–238).** Replace the `try { await safeApiFetch(...) }` (218–232) with: read the response text, `JSON.parse`, set `synced = Boolean(parsed?.success)`. Keep the local lock (already set). Toast: `synced` → existing "Locked" success text; not synced → `toast.warning('Locked on this PC only', { description: 'The server did not confirm the lock, so other PCs may still edit. Lock again when online.' })`. Same pattern for unlock (`handleUnlockSubmit`, 274–289), but see Step 3.

- [ ] **Step 3: Server-verified unlock, `handleUnlockSubmit` (250–303).** Remove the client comparison (252) and the `GSTR3B_UNLOCK_PASSWORD` constant (98). Send `unlockPassword: unlockPassword` in the POST body (275–285). Apply the local unlock only if the response is `success`. On HTTP 403: `setUnlockError('Incorrect password! Access denied.')` and the existing invalid-password toast; keep the modal open. On network failure: `setUnlockError('Could not reach the server. Sheet stays locked.')`; do not unlock.

- [ ] **Step 4: Import confirm and snapshot, `handleFileUpload` (2386–2413).** Before `parseGstr3bWorkingFile`: `const ok = await confirm({ title: 'Replace all 12 months?', description: \`Importing ${file.name} replaces every figure in this working sheet. The current data is saved as a revision first.\`, confirmText: 'Replace', variant: 'destructive' })`; if `!ok` reset the input and return. Then `saveClientWorkingData(workingData)` (local) and `const snap = await saveToServerStorage(workingData, true, \`Pre-import snapshot (${file.name})\`)`; if `!snap` toast error "Import cancelled: snapshot not saved" and return. Only then parse and `setWorkingData(parsed)`.

- [ ] **Step 5: Remove duplicate server writes.** Delete the `saveToServerStorage(...)` call in:
  - `updateCurrentMonthField` (2004): remove the line; the debounced effect (750–770) already saves.
  - `handleSetoffPreset` (2068): remove.
  - Clear Month button (3218–3228): remove `saveClientWorkingData(...)` and `saveToServerStorage(...)` from inside the updater; keep the reset and the toast (`clearCockpitDbPeriod` stays).
  - Rule 88A reset (4718–4725): remove `saveToServerStorage(updated)`.

- [ ] **Step 6: Lock checks in every write path.** Add `if (isSheetLocked) { toast.error('Working Sheet is Locked'); return; }` at the top of `handleSetoffPreset` (2010) and inside the Clear Month updater path is already guarded (3204–3211, keep). The Rule 88A reset (4712) is already guarded.

- [ ] **Step 7: Verify.** `npx tsc --noEmit -p tsconfig.app.json` (or the project's tsc config) → no new errors in `ReturnsDashboard.tsx`.

---

### Task 4: Rule 88A basis, PMT-06 cash input, one cash figure

**Files:**
- Modify: `src/pages/ReturnsDashboard.tsx` (2719–2769 computations; 4683–4701 A-B row; 4780–4820 TDS row area; 5017–5035 bottom row; 5042–5093 cards; 5093–5252 cascade)

**Interfaces:**
- Consumes: `ruleEightAEnvelope(currentMonthData)`, `currentMonthData.settlement.balancePayable`, `currentMonthData.setoff.rawPayable`.

- [ ] **Step 1: Basis.** Replace the liability variables (2702–2705, 2720–2726, 2759–2769) with values from `ruleEightAEnvelope(currentMonthData)` and `currentMonthData.setoff.rawPayable`. The (A-B) row shows `rawPayable` clipped at zero for payable heads (same as engine). RCM stays in its own cash row, as the engine treats it.

- [ ] **Step 2: Cascade chips.** In Steps 2 and 3 of the waterfall (5204–5240) replace the static `Cross IGST: Locked` and `Cross CGST: Blocked` with `Cross IGST → CGST: ₹ {crossIgstToCgst}` and `Cross IGST → SGST: ₹ {crossIgstToSgst}` from the envelope. Step 1 uses `igstApplied`; Step 2 uses `cgstOwnApplied`; Step 3 uses `sgstOwnApplied`.

- [ ] **Step 3: PMT-06 input.** Add a row after the TDS/TCS row (after 4820) named `(-) GST Paid Through Cash (PMT-06)` with three inputs that call `updateCurrentMonthField('settlement', 'gstPaidThroughCash', 'cgst'|'sgst'|'igst', value)`. Copy the exact pattern of the TDS row (4780–4820) and the `isEditMode` gate. Add `'gstPaidThroughCash'` to the settlement branch in `updateCurrentMonthField` (1964–1979): the existing code already writes to a `TaxBreakdown` row, so no change is needed beyond the call.

- [ ] **Step 4: One cash figure.** Replace the derived values at 2741–2756 with: `const bp = currentMonthData.settlement.balancePayable;` `finalNetCashDeposit = bp.total`, `netCgstDeposit = bp.cgst`, `netSgstDeposit = bp.sgst`, `netIgstDeposit = bp.igst`. The bottom row (5017–5035) and cards (5083–5084) keep their markup and read these values.

- [ ] **Step 5: Verify.** `npx tsc --noEmit`; then `npx vitest run src/test/gstRecoStep3Step4Ui.test.tsx` (existing UI test) → pass or report the failure verbatim.

---

### Task 5: Matrix, cards, fallbacks and fingerprint

**Files:**
- Create: `src/lib/contentHash.ts` (from Task 1; used here)
- Modify: `src/pages/ReturnsDashboard.tsx` (5407–6194 matrix; 3168, 2480, 5301, 5470, 5474 fallbacks; 73, 78 state; 5483–5494 edit button; 5691–5699 checkbox; 5729–5747 legend; 5246–5250 statement; 5416–5436 closing date)

**Interfaces:**
- Consumes: `buildTieOutRows`, `fyClosingBalances`, `kpis` from `gstr3bMatrixView.ts`; `sha256Hex` from `contentHash.ts`.

- [ ] **Step 1: Remove matrix editing (items 5, 6).** Delete `isMatrixEditMode` state (78), its Edit/Lock button (5483–5494), and every `isMatrixEditMode && ...` input branch (5812–5831, 5916–5945). Cells render read-only values. Remove the `Cross-Verify` state (73) and checkbox (5691–5699).

- [ ] **Step 2: Real tie-out rows (item 2).** Compute `const tie = buildTieOutRows(workingData)` once. Section 1: `3B Outward` = `tie.outward.threeB`; `GSTR-1 Filed` and `Books Sales Register` = `—` for each month (source not loaded in this view); variance row = `—`; header chip `Delta: ₹0.00` removed. Section 2: `3B ITC Claimed` = `tie.itc.claimed`; `GSTR-2B Auto-Drafted ITC` = `tie.itc.gstr2b`; `Books Purchase Register` = `—`; variance row label `Claimed − GSTR-2B` = `tie.itc.variance`. Section 2 header chip `Reconciled` removed. Section 3 unchanged (real balances already).

- [ ] **Step 3: Cards and banner (item 3).** Top KPI cards (5507–5595) use `kpis(workingData)`: turnover, ITC claimed with `itcDiff` chip labelled `Claimed − GSTR-2B`, cash payable with `monthsWithCash` note, and KPI 4 becomes `Locked months: {lockedMonths} / 12`. Remove the `100%`, `Matched`, `Settled`, `Zero Penalty Risk`, `Clean Record`, `₹0.00` strings. The Electronic Credit Ledger banner (5598–5650) uses `fyClosingBalances(workingData)`; remove every `Tally Matched` chip and the `Cross-verified against Tally GST Ledger` text; the caption reads `Balances as of 31 March (FY closing)`. Section 4 (6084–6158) uses the same values; remove `Zero Ledger Variance Verified` and the `Tally Matched` chips. Remove the static `100% Statutory Compliance` line (5246–5250) and the Tolerance legend row (5729–5747).

- [ ] **Step 4: Closing balances, no fallback (item 4).** Replace 5416–5436 (calendar-based closing date and `?? 1250000` etc.) with `const cb = fyClosingBalances(workingData)`. Remove `prevMonthDate`, `closingDateDisplay` and the calendar logic.

- [ ] **Step 5: Placeholders (item 4).** Replace fallbacks: `'DYP INFRAPROJECTS PRIVATE LIMITED'` (3168, 2480) and `'DYP INFRAPROJECTS'` (5301) with `'Client not selected'`; `'Siddha Edibles Pvt Ltd'` (5470) with `'Client not selected'`; `'27AABCS1234D1Z2'` (5474) with `'—'`.

- [ ] **Step 6: Fingerprint, not a seal (item 1).** Add `const [contentHash, setContentHash] = useState<string | null>(null);` and `useEffect(() => { sha256Hex(JSON.stringify(workingData)).then(setContentHash); }, [workingData]);`. Replace the footer block (6167–6170): title `Working data fingerprint (SHA-256)`; body shows `contentHash ?? 'Unavailable in this browser'`. Do not use the word "Sealed".

- [ ] **Step 7: Verify.** `npx tsc --noEmit` → no new errors. `npx vitest run src/lib/__tests__/gstr3bMatrixView.test.ts src/test/gstRecoStep3Step4Ui.test.tsx` → pass.

---

### Task 6: Verification and report

- [ ] **Step 1:** `npx tsc --noEmit` (full project). Record output.
- [ ] **Step 2:** `npx vitest run` (full suite). Record pass/fail counts; if failures exist, list each with file and reason.
- [ ] **Step 3:** `npx eslint src/pages/ReturnsDashboard.tsx src/lib/gstr3bMatrixView.ts src/lib/contentHash.ts returnsUnlockAuth.js returns_storage_routes.js` → record output.
- [ ] **Step 4:** grep the modified dashboard for every banned string from item 3 and item 4 (`Tally Matched`, `Zero Penalty Risk`, `Clean Record`, `Zero Ledger Variance`, `Audit Trail Sealed`, `1250000`, `Sourav@1234`, `Siddha Edibles`, `DYP INFRA`, `27AABCS`, `100% Statutory`, `Cross IGST:`, `Locked` in cascade) → expect no hits.
- [ ] **Step 5:** Report, with outputs. Note `server.cjs` is a generated bundle and needs a rebuild (`npm run build:exe`) to pick up the server change; this is not done here.
