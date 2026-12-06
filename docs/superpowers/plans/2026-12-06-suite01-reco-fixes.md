# Suite 01 GST Reconciliation Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (native, recommended for this plan) or superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the seven reconciliation-engine problems found in the Suite 01 analysis (cross-vendor false match, prefix false match, row-order matching, journal double count, blank-invoice date bypass, dead strictness controls, hidden ITC buckets) and show the two new review lists (Review Needed, Duplicate Removed) as tabs on the final results dashboard.

**Architecture:** The matching logic stays in `src/lib/reconciliation.ts` (pure function `reconcile()`). Journal de-duplication moves into a new pure module `src/lib/bookDuplicates.ts` that runs before `reconcile()` in `src/pages/Index.tsx`. Two new statuses (`Review Needed`, `Duplicate Removed`) flow through the existing results array and the existing category-tab mechanism in `src/components/ResultsCategoryTabs.tsx`. Dashboard money cards are in `src/components/SummaryCards.tsx`.

**Tech Stack:** React 18, TypeScript, Vite, Vitest, fuse.js, Tailwind/shadcn (existing). No new dependency. No DB schema change (see Global Constraints).

**Spec:** No separate spec file. This plan implements the approved analysis and the approval message of 2026-12-06 (items 1–7, plus the two dashboard tabs requested by the user). Source analysis: the Suite 01 deep-analysis reply in this session.

## Global Constraints

- Desktop app only (`E:\Software\reco-with-vaswani`). Do not touch `finpulse-web/`. This plan changes nothing that the website shares. If a task finds that it does, stop and ask the user first (global CLAUDE.md rule 5).
- Default tolerances stay: invoice tax ₹2 (`tolerance`), party net ₹5 (`partyTolerance`). Do not change them.
- New date window default: 15 days (`dateWindowDays`). Exact invoice-number matches keep no date limit and get the `Matched (Diff Date)` status, as today.
- Status strings are exact and must not be renamed: `'Review Needed'`, `'Duplicate Removed'`.
- No new SQLite table or column (CLAUDE.md §2A stays as is). Saved run data goes into the existing `metadata` JSON and `Reco_Run.json`.
- Every UI task: run `/ui-ux-pro-max` and `/emil-design-eng` before editing and again to review (global CLAUDE.md rule 3).
- Finish with `/ponytail-review` on the changed files (project CLAUDE.md §0).
- Git: the working tree already has many unrelated modified files. Stage only the files named in each task. Create a new branch `fix/suite01-reco` from `web/landing-phase-44` before the first commit (see Open Question 4).

## Review Focus

1. **Same PAN, different GSTIN** (books `27…`, 2B `29…`, same invoice number, same tax). Expected: `Wrong GSTIN`, never `Perfect Match`, and counted in the dashboard at-risk figure. Covered by Task 4 and Task 10.
2. **Two blank invoice numbers, 20 days apart, same tax.** Expected: not matched. Covered by Task 7.
3. **Same bill in Purchase Register and Journal, plus a third copy inside the register.** Expected: one copy kept, the rest listed as `Duplicate Removed`, and a single 2B row matched once. Covered by Task 1 and Task 2.
4. **Invoice numbers with FY tokens and leading zeros** (`INV/0012/2526` vs `INV/12/25-26`). Expected: still matched, as today. Regression test in Task 5.
5. **Empty 2B file, or every Books row with blank GSTIN.** Expected: no crash; unmatched rows show `Not in 2B` or `Review Needed`. Covered by Task 4 and Task 6.

---

### Task 1: Journal and register duplicate remover

**Files:**
- Create: `src/lib/bookDuplicates.ts`
- Test: `src/test/bookDuplicates.test.ts`

**Interfaces:**
- Consumes: `InvoiceRecord` from `src/lib/reconciliation.ts` (fields `gstin`, `invoiceNo`, `cleanedInvoice`, `invoiceDate`, `igst`, `cgst`, `sgst`, `sourceLabel`); `normalizePartyName`, `parseDate` from the same file.
- Produces:
  ```ts
  export interface DuplicateRemoval {
    rec: InvoiceRecord;          // the row that was dropped
    keptFrom: string;            // sourceLabel of the kept row ("Purchase Register" | "Journal")
    keptInvoiceNo: string;
    reason: 'Same bill in Journal and Register' | 'Same bill repeated in Register';
  }
  export function removeDuplicateBookRows(rows: InvoiceRecord[]): { kept: InvoiceRecord[]; removed: DuplicateRemoval[] };
  ```

**Key rule:** two books rows are the same bill when all of these are equal: normalised GSTIN (or normalised party name when GSTIN is blank), `cleanedInvoice` (must be non-empty), calendar day of `normalizedDate` (or `invoiceDate` string when unparsed), and total tax `round(igst+cgst+sgst, 2)`. Rows with a blank invoice number are never treated as duplicates.

- [ ] **Step 1: Write the failing tests**

```ts
it('keeps the register copy and drops the journal copy of the same bill', () => {
  const pr  = rec({ invoiceNo: 'INV/001', cgst: 450, sgst: 450, sourceLabel: 'Purchase Register' });
  const jv  = rec({ invoiceNo: 'INV/001', cgst: 450, sgst: 450, sourceLabel: 'Journal' });
  const { kept, removed } = removeDuplicateBookRows([pr, jv]);
  expect(kept).toHaveLength(1);
  expect(kept[0].sourceLabel).toBe('Purchase Register');
  expect(removed[0].reason).toBe('Same bill in Journal and Register');
});
it('drops a third copy repeated inside the register', () => { /* 3 rows same key -> kept 1, removed 2, reason 'Same bill repeated in Register' */ });
it('does not merge rows whose invoice number is blank', () => { /* 2 rows blank invoice -> kept 2 */ });
it('does not merge same invoice with different tax', () => { /* cgst 450 vs cgst 460 -> kept 2 */ });
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run src/test/bookDuplicates.test.ts`
Expected: FAIL with "Cannot find module '../lib/bookDuplicates'".

- [ ] **Step 3: Implement `removeDuplicateBookRows` in `src/lib/bookDuplicates.ts`**

Build the key as described above. Keep the first row of each key, in input order. Journal rows are input after register rows (Index.tsx pushes them last), so the register copy wins without extra code. Use `sourceLabel` for `keptFrom`. Return `kept` in the original order.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npx vitest run src/test/bookDuplicates.test.ts`
Expected: 4 passed.

- [ ] **Step 5: Commit**

```bash
git add src/lib/bookDuplicates.ts src/test/bookDuplicates.test.ts
git commit -m "feat(reco): detect duplicate bills across register and journals"
```

---

### Task 2: Wire the remover into the pipeline and persist its output

**Files:**
- Modify: `src/pages/Index.tsx` (state near line 450; pipeline near lines 927–932 and 1001–1008; `reconcileAsync` call near line 1134; `journals` prop near line 2628)
- Modify: `src/pages/Reconciliation.tsx` (props destructuring near line 59; save payload near lines 157–176; `Reco_Run.json` near lines 207–219; `handleRestoreSession` near line 278)

**Interfaces:**
- Consumes: `removeDuplicateBookRows`, `DuplicateRemoval` from Task 1.
- Produces: Index state `duplicatesRemoved: DuplicateRemoval[]` with setter `setDuplicatesRemoved`, passed to Reconciliation as props `duplicatesRemoved` and `setDuplicatesRemoved`. Persisted under localStorage key `np_reco_duplicates` (same pattern as `np_reco_issues`).

- [ ] **Step 1: Write the failing test**

Add a test in `src/test/bookDuplicates.test.ts`: `handleReconcile` is too large to unit-test, so test the helper that Index will call, `buildBooksRows(prRecs, journalRecs)`, which returns `{ rows, removed }`. Assert that a journal row duplicating a register row is removed and that the register row is still in `rows`.

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run src/test/bookDuplicates.test.ts`
Expected: FAIL, `buildBooksRows` is not exported.

- [ ] **Step 3: Implement**

- Add `buildBooksRows(prRecs, journalRecs)` to `bookDuplicates.ts`. It concatenates register then journal rows and calls `removeDuplicateBookRows`.
- In Index.tsx `handleReconcile`, replace the journal loop's direct push (`prRecs.push(...)` at ~line 931) with a collected `journalRecs` array, filtered to rows with GST > 0 as today. After the loop, call `buildBooksRows(prRecs, journalRecs)`, assign `prRecs = rows`, and call `setDuplicatesRemoved(removed)`. Keep the existing debit-note dedupe after it.
- Persist: `safeSetItem('np_reco_duplicates', JSON.stringify(removed))` next to the `np_reco_issues` write (~line 1150).
- In Reconciliation.tsx: add `duplicatesRemoved` to the destructured props; add it to `metadata` in the save payload and to `runJson`; in `handleRestoreSession` restore it from `payload.duplicatesRemoved` if present.

- [ ] **Step 4: Run tests and type check**

Run: `npx vitest run src/test/bookDuplicates.test.ts src/test/gstRecoStep3Step4Ui.test.tsx` then `npx tsc --noEmit`
Expected: all tests pass; tsc reports no new errors (compare the error count with `git stash`-free baseline: run `npx tsc --noEmit` once before Task 2 and record the count).

- [ ] **Step 5: Commit**

```bash
git add src/lib/bookDuplicates.ts src/test/bookDuplicates.test.ts src/pages/Index.tsx src/pages/Reconciliation.tsx
git commit -m "feat(reco): drop duplicate journal bills before matching and save the list"
```

---

### Task 3: Add the two statuses and the summary count

**Files:**
- Modify: `src/lib/reconciliation.ts` (MatchStatus union at lines 54–90; `ReconciliationSummary` at lines 117–135; `getSummary` at lines 864–892)
- Modify: `src/components/StatusBadge.tsx` (colour map near line 5)
- Test: `src/test/reconciliationEngine.test.ts` (extend)

**Interfaces:**
- Produces: `MatchStatus` gains `'Review Needed' | 'Duplicate Removed'`. `ReconciliationSummary` gains `reviewNeeded: number` and `duplicateRemoved: number`. `getSummary` fills both.

- [ ] **Step 1: Write the failing test**

```ts
it('counts Review Needed and Duplicate Removed in the summary', () => {
  const s = getSummary([
    { status: 'Review Needed' } as any,
    { status: 'Review Needed' } as any,
    { status: 'Duplicate Removed' } as any,
  ]);
  expect(s.reviewNeeded).toBe(2);
  expect(s.duplicateRemoved).toBe(1);
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run src/test/reconciliationEngine.test.ts -t "counts Review Needed"`
Expected: FAIL, `reviewNeeded` is undefined.

- [ ] **Step 3: Implement**

Add the two union members and the two summary fields; compute them in `getSummary` with the same `count` helper the file already uses. Add colour entries in `StatusBadge.tsx`: amber for `Review Needed`, slate for `Duplicate Removed`. `duplicateRemoved` counts results with that status; it is 0 for `reconcile()` output and is filled by the dashboard in Task 11, so keep the field but document it as "set by the caller".

- [ ] **Step 4: Run tests and confirm they pass**

Run: `npx vitest run src/test/reconciliationEngine.test.ts src/test/gstRecoStep3Step4Ui.test.tsx`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/reconciliation.ts src/components/StatusBadge.tsx src/test/reconciliationEngine.test.ts
git commit -m "feat(reco): add Review Needed and Duplicate Removed statuses"
```

---

### Task 4: Vendor-scoped invoice matching and Review Needed (item 1)

**Files:**
- Modify: `src/lib/reconciliation.ts` (vendor resolution lines 501–538; `processMatchedPair` lines 674–745)
- Test: `src/test/reconciliationEngine.test.ts` (extend)

**Interfaces:**
- Consumes: `MatchStatus` from Task 3.
- Behaviour contract:
  - Vendor resolved by GSTIN or PAN: unchanged.
  - Vendor resolved by name only (`matchMethod` `'Name (Exact)'` or `'Name (Fuzzy)'`) and the books row GSTIN is blank: the pair is classified `'Review Needed'`, with `remark` starting `"Name-only match: books GSTIN blank."`. It is never `'Perfect Match'`.
  - Substring path: candidates come from one vendor only. Choose the vendor whose 2B rows contain the same invoice number; if none, no match. The current code unions indices of all matched vendors, which allows cross-vendor pairing.
  - A 2B row used in a `Review Needed` pair is consumed (`matched2B.add`), so it cannot pair twice. Reviewer accept/reject is out of scope (Open Question 1).

- [ ] **Step 1: Write the failing tests**

```ts
it('does not pair a blank-GSTIN books row with a different vendor sharing a name fragment', () => {
  const res = reconcile(
    [rec({ name: 'Sharma Enterprises', gstin: '', invoiceNo: 'INV/1', cgst: 450, sgst: 450 })],
    [rec({ name: 'Sharma Electric Works', gstin: '09BBBPS9999K1Z3', invoiceNo: 'INV/1', cgst: 450, sgst: 450, source: '2B' })],
    'input');
  expect(res[0].status).toBe('Review Needed');
  expect(res[0].status).not.toBe('Perfect Match');
});
it('keeps GSTIN-matched pairs as Perfect Match', () => { /* same gstin, same invoice -> 'Perfect Match' */ });
it('does not pair two different vendors that both match by name fragment', () => { /* two 2B vendors, PR matches only one by invoice -> single pair, correct vendor */ });
```

(`rec` is a small local factory in the test file; the existing tests build records inline, follow them.)

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run src/test/reconciliationEngine.test.ts -t "blank-GSTIN"`
Expected: FAIL, status is `'Perfect Match'`.

- [ ] **Step 3: Implement**

- In the substring branch (lines 514–523), replace `findSubstringCandidates` returning all indices with one that groups hits by vendor and returns the group whose rows contain an invoice-number match, falling back to no candidates.
- In `processMatchedPair`, after the existing status logic and before the Tax Type Error block: if `matchMethod` is name-based and `p.gstin` is blank, set `status = 'Review Needed'` and prepend the remark. Name-based with a GSTIN on both sides and different GSTINs stays `Wrong GSTIN` (existing).
- Keep the tax-type override as it is, so `Tax Type Error` still wins for a review-needed row only if the tax heads differ (document this in the remark).

- [ ] **Step 4: Run tests and confirm they pass**

Run: `npx vitest run src/test/reconciliationEngine.test.ts src/test/taxPowerCapabilities.test.ts`
Expected: all pass. If an existing test expected `Perfect Match` for a blank-GSTIN name match, update that expectation and list it in the commit message.

- [ ] **Step 5: Commit**

```bash
git add src/lib/reconciliation.ts src/test/reconciliationEngine.test.ts
git commit -m "fix(reco): keep name-only vendor matches out of Perfect Match"
```

---

### Task 5: Prefix match must be exact in tax and in the leftover characters (item 2)

**Files:**
- Modify: `src/lib/reconciliation.ts` (partial-invoice block, lines 585–624)
- Test: `src/test/reconciliationEngine.test.ts` (extend)

**Interfaces:** none new. Internal rule: a prefix/suffix match is accepted only when (a) the leftover part of the longer raw invoice number, after removing the shorter one, is only separators (`/ - _ . space`) or a financial-year token, and (b) each of CGST, SGST and IGST differs by no more than `tolerance` (AND, not OR).

- [ ] **Step 1: Write the failing tests**

```ts
it('does not match INV/1001 to INV/100 even when taxable differs by Rs 5', () => {
  // same tax, different invoices -> 'Not in 2B' for the PR row
});
it('still matches INV/100 with INV/100/25-26 (leftover is FY only)', () => {
  // -> 'Perfect Match'
});
it('keeps FY and leading-zero matches (INV/0012/2526 vs INV/12/25-26)', () => {
  // -> 'Perfect Match' (regression)
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run src/test/reconciliationEngine.test.ts -t "INV/1001"`
Expected: FAIL, status is `'Perfect Match'`.

- [ ] **Step 3: Implement**

Replace the `taxMatch || taxableMatch` expression with the AND of three per-head checks, and add the leftover check. Keep the `pNum === tNum` numeric branch unchanged; it already compares exact digit strings.

- [ ] **Step 4: Run tests and confirm they pass**

Run: `npx vitest run src/test/reconciliationEngine.test.ts src/test/taxPowerCapabilities.test.ts`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/reconciliation.ts src/test/reconciliationEngine.test.ts
git commit -m "fix(reco): require exact tax and clean leftover for prefix invoice matches"
```

---

### Task 6: Tier-wise global assignment instead of input-order greed (item 3)

**Files:**
- Modify: `src/lib/reconciliation.ts` (Pass 1 loop, lines 486–672)
- Test: `src/test/reconciliationEngine.test.ts` (extend)

**Interfaces:** none new. Behaviour: Pass 1 runs in tiers over all still-unmatched PR rows: (1) exact cleaned invoice, (2) core serial, (3) partial prefix/suffix, (4) value + date fuzzy. Within one tier, when several PR rows want the same 2B row, the row with the smaller date gap wins; ties keep input order. Vendor selection (GSTIN/PAN/name) runs once per PR row and is stored, not recomputed per tier. Output `results` is re-sorted to the original PR input order so the table order does not change.

- [ ] **Step 1: Write the failing test**

```ts
it('gives the single 2B invoice to the PR row with the closer date, not the first row', () => {
  // PR row A: 6 Apr Rs 900 (blank invoice); PR row B: 5 Apr Rs 900 (blank invoice); 2B: 5 Apr Rs 900 (blank)
  // expect B -> 'Matched' (Perfect Match), A -> 'Not in 2B'
});
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run src/test/reconciliationEngine.test.ts -t "closer date"`
Expected: FAIL (row A takes the 2B row today).

- [ ] **Step 3: Implement**

Refactor the single loop into a per-PR-row candidate precomputation (vendor candidates, normalised values) followed by four tier loops. Each tier loop only considers PR rows still unmatched and 2B rows still free. For the fuzzy tier, sort the (PR, 2B) pairs by date gap before assigning. Store results by original index and emit `results` in that order. Remove the per-row `results.push` calls that depend on loop order.

- [ ] **Step 4: Run tests and confirm they pass**

Run: `npx vitest run src/test/reconciliationEngine.test.ts src/test/taxPowerCapabilities.test.ts src/test/gstRecoStep3Step4Ui.test.tsx`
Expected: all pass. Existing tests that index results by position must still pass because the output order is preserved.

- [ ] **Step 5: Commit**

```bash
git add src/lib/reconciliation.ts src/test/reconciliationEngine.test.ts
git commit -m "fix(reco): assign matches tier by tier so row order does not decide"
```

---

### Task 7: 15-day date window applies to blank-invoice matches (item 5)

**Files:**
- Modify: `src/lib/reconciliation.ts` (fuzzy value/date block, lines 626–657; option type near lines 7–31)
- Test: `src/test/reconciliationEngine.test.ts` (extend)

**Interfaces:**
- Adds option `dateWindowDays?: number` to `ReconciliationOptions` (default 15). Index does not pass it, so the default applies.
- Behaviour: in the value + date fuzzy tier, both blank-invoice and one-blank-invoice cases require `|date gap| <= dateWindowDays`. If either date is missing, no match. The unconditional `return true` for two blank invoices is removed. Exact invoice matches are unchanged.

- [ ] **Step 1: Write the failing tests**

```ts
it('does not match two blank-invoice rows 20 days apart', () => { /* -> 'Not in 2B' */ });
it('matches two blank-invoice rows 13 days apart', () => { /* -> 'Matched (Diff Date)' or 'Perfect Match' */ });
it('matches an exact invoice number 200 days apart with Diff Date status', () => { /* -> 'Matched (Diff Date)' */ });
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run src/test/reconciliationEngine.test.ts -t "20 days apart"`
Expected: FAIL, status is a match today.

- [ ] **Step 3: Implement**

Replace the hard-coded `diffDays <= 15` with `dateWindowDays`. Remove the two-blank-invoice `return true`; the date check applies to every fuzzy value match. Read `dateWindowDays` from options with default 15.

- [ ] **Step 4: Run tests and confirm they pass**

Run: `npx vitest run src/test/reconciliationEngine.test.ts src/test/taxPowerCapabilities.test.ts`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/reconciliation.ts src/test/reconciliationEngine.test.ts
git commit -m "fix(reco): apply the date window to blank-invoice fuzzy matches"
```

---

### Task 8: Wire the strictness control to the engine, remove the dead checkbox (item 6)

**Files:**
- Modify: `src/lib/reconciliation.ts` (options near lines 7–31; `documentNoMatchType` handling near lines 354, 366, 576, 585, 626)
- Modify: `src/pages/Index.tsx` (`reconcileAsync` options near line 1134)
- Modify: `src/pages/Reconciliation.tsx` (strictness and checkbox UI near lines 500–520)
- Test: `src/test/reconciliationEngine.test.ts` (extend)

**Interfaces:**
- Adds option `valueDateFallback?: boolean` (default `true`).
- Mapping, used by Index.tsx from `fuzzyStrictness`:
  - `'high'` → `documentNoMatchType: 'exact'` (exact invoice number only)
  - `'medium'` → `documentNoMatchType: 'coreSerial'`, `valueDateFallback: false` (exact, core, partial)
  - `'low'` → `documentNoMatchType: 'coreSerial'`, `valueDateFallback: true` (all tiers, today's default)
- The `ignoreSpecialChars` checkbox is removed from the UI and its state is not used (Open Question 2).

Note: this changes the medium default (value + date fallback is now off). The recommendation is in Open Question 2; implement only after the user confirms.

- [ ] **Step 1: Write the failing tests**

```ts
it('high strictness: exact invoice only, core serial not used', () => { /* PR INV/0012 vs 2B 12 -> 'Not in 2B' with documentNoMatchType 'exact' */ });
it('medium: value+date fallback off, partial still on', () => { /* blank invoices, same value, 2 days -> 'Not in 2B' with valueDateFallback false */ });
it('low (default): value+date fallback on', () => { /* same case -> match */ });
```

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run src/test/reconciliationEngine.test.ts -t "strictness|fallback"`
Expected: FAIL, option not recognised.

- [ ] **Step 3: Implement**

Add the `valueDateFallback` option; gate the value + date tier on it. In Index.tsx, map `fuzzyStrictness` to the two options as in the table above. Remove the checkbox block and `ignoreSpecialChars` state from Reconciliation.tsx and Index.tsx props. Update the strictness description text in Reconciliation.tsx to match the three behaviours.

- [ ] **Step 4: Run tests and confirm they pass**

Run: `npx vitest run src/test/reconciliationEngine.test.ts src/test/gstRecoStep3Step4Ui.test.tsx` then `npx tsc --noEmit`
Expected: all pass; tsc error count not higher than the Task 2 baseline.

- [ ] **Step 5: Commit**

```bash
git add src/lib/reconciliation.ts src/pages/Index.tsx src/pages/Reconciliation.tsx src/test/reconciliationEngine.test.ts
git commit -m "fix(reco): make strictness buttons change matching and drop unused checkbox"
```

---

### Task 9: Fix wrong labels, copy and docs (item 10–13)

**Files:**
- Modify: `src/components/SettingsModal.tsx` (lines 2412–2413, tolerance copy; line 2404, the Section 16(4) sentence)
- Modify: `src/pages/Reconciliation.tsx` (line 389, header badge)
- Modify: `src/lib/reconciliation.ts` (doc comments lines 9–24 for `tolerance` and `considerITCNotAvailable`; line 884 comment on `matchedRounded`)
- Modify: `CLAUDE.md` (§3 item 1, the waterfall description)

**Interfaces:** none.

- [ ] **Step 1: Check current text**

Run: `npx vitest run src/test/landingPage.test.tsx` as a baseline (it reads Suite labels).
Expected: record the current pass/fail state before editing.

- [ ] **Step 2: Edit the text**

- Tolerance copy: "Matched as Perfect Match when each tax head varies by no more than this amount; above it the row is Value Mismatch."
- Header badge: `Suite 02 · Live` → `Suite 01 · Live`.
- Settings Section 16(4) sentence: remove it, or state "Section 16(4) time-limit tracking is shown as a Prior-FY total (see dashboard)." (Open Question 3.)
- `considerITCNotAvailable` doc: "When false, rows marked Ineligible/ITC not available are excluded. Default true keeps them."
- Party net-nil remark (`reconciliation.ts:855`): reword to "Party net nil but invoice-level gaps are still open", so a nil net no longer reads as clean.
- `matchedRounded`: comment "always 0; no rounding tier in the engine".
- CLAUDE.md §3 item 1: replace the waterfall with the actual order: GSTIN → PAN → exact name → substring → fuzzy name for the vendor; then exact invoice → core serial → partial prefix/suffix → value + date (15 days) for the invoice; name-only matches are Review Needed.

- [ ] **Step 3: Run tests**

Run: `npx vitest run src/test/landingPage.test.tsx src/test/gstRecoStep3Step4Ui.test.tsx`
Expected: pass, unless the landing test asserts the old "Suite 02" text; if so, update that assertion and mention it in the commit.

- [ ] **Step 4: Commit**

```bash
git add src/components/SettingsModal.tsx src/pages/Reconciliation.tsx src/lib/reconciliation.ts CLAUDE.md
git commit -m "docs(reco): fix tolerance copy, suite label and matching description"
```

---

### Task 10: Dashboard money cards for Review, Wrong GSTIN and Prior FY (items 7, 8)

**Files:**
- Modify: `src/components/SummaryCards.tsx` (`financials` memo lines 41–116; cards around lines 206–300)
- Test: `src/test/gstRecoStep3Step4Ui.test.tsx` (extend)

**Interfaces:**
- `financials` gains: `reviewTax` (sum of tax on `Review Needed` rows), `wrongGstinTax` (sum of books tax on `Wrong GSTIN` rows), `priorFyTax` (sum of tax on `Prior FY (Excluded)` rows, books side if present else 2B side).
- `Wrong GSTIN` rows add to `atRiskTax`. `Review Needed` rows are not added to `eligibleTax` and are not added to `atRiskTax`; they show in their own figure. `Prior FY` rows are not in eligible or at-risk.
- Remove the `continue` for `Prior FY (Excluded)` from the books/2B totals loop only for the new `priorFyTax` sum; keep it out of the totals as today.

- [ ] **Step 1: Write the failing test**

Using the existing `SAMPLE_RESULTS` pattern in `gstRecoStep3Step4Ui.test.tsx`, add one result with `Review Needed` and one with `Wrong GSTIN`, and assert that the cards render "Under review" and "Wrong GSTIN ITC" with the expected rupee values.

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run src/test/gstRecoStep3Step4Ui.test.tsx -t "Under review"`
Expected: FAIL, text not found.

- [ ] **Step 3: Implement**

Follow `/ui-ux-pro-max` and `/emil-design-eng`. Add the three sums to the memo and render one extra card row: "Under Review ITC", "Wrong GSTIN ITC (at risk)", "Prior-FY ITC (verify 16(4) deadline)". Keep the existing three cards unchanged except that at-risk now includes Wrong GSTIN.

- [ ] **Step 4: Run tests and confirm they pass**

Run: `npx vitest run src/test/gstRecoStep3Step4Ui.test.tsx`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/components/SummaryCards.tsx src/test/gstRecoStep3Step4Ui.test.tsx
git commit -m "feat(reco): show review, wrong-GSTIN and prior-FY ITC on the dashboard"
```

---

### Task 11: Review and Duplicate Removed tabs on the results dashboard (user request)

**Files:**
- Modify: `src/components/ResultsCategoryTabs.tsx` (`CategoryKey` lines 26–36; tab list lines 224–232; `filteredResults` near line 240; new props)
- Modify: `src/pages/Reconciliation.tsx` (`<ResultsCategoryTabs` usage near line 1409: pass `duplicateResults`)
- Modify: `src/components/ResultsTable.tsx` (only if the new status needs a remark column tweak; otherwise no change)
- Test: `src/test/gstRecoStep3Step4Ui.test.tsx` (extend)

**Interfaces:**
- `CategoryKey` gains `'review' | 'duplicates'`.
- `ResultsCategoryTabsProps` gains `duplicateResults?: ReconciliationResult[]`.
- Tab `review`: label "Review", statuses `['Review Needed']`, count `summary.reviewNeeded`.
- Tab `duplicates`: label "Duplicate Removed", data from `duplicateResults`, count its length.
- Reconciliation.tsx builds `duplicateResults` from `duplicatesRemoved` (Task 2):
  ```ts
  duplicatesRemoved.map(d => ({ prRecord: d.rec, status: 'Duplicate Removed', remark: `${d.reason}. Kept: ${d.keptFrom} ${d.keptInvoiceNo}` }))
  ```
  Memoise it with `useMemo`. These rows are display-only and never enter `results`, so totals are unaffected.

- [ ] **Step 1: Write the failing test**

Render `ResultsCategoryTabs` with one `Review Needed` result and one `duplicateResults` entry; assert the tab labels "Review" and "Duplicate Removed" appear with counts 1 and 1, and that clicking "Review" shows the review row.

- [ ] **Step 2: Run and confirm failure**

Run: `npx vitest run src/test/gstRecoStep3Step4Ui.test.tsx -t "Duplicate Removed"`
Expected: FAIL.

- [ ] **Step 3: Implement**

Follow `/ui-ux-pro-max` and `/emil-design-eng` first. Add the two keys and tabs in the same shape as the existing `debitNotes` tab. Use the amber icon for Review and the slate `Copy` icon (from lucide-react) for Duplicates. Show the Duplicate tab's `remark` in the table's remark column.

- [ ] **Step 4: Run tests and confirm they pass**

Run: `npx vitest run src/test/gstRecoStep3Step4Ui.test.tsx` then `npx tsc --noEmit`
Expected: pass; no new tsc errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/ResultsCategoryTabs.tsx src/pages/Reconciliation.tsx src/test/gstRecoStep3Step4Ui.test.tsx
git commit -m "feat(reco): add Review and Duplicate Removed tabs to results dashboard"
```

---

### Task 12 (optional, only if Open Question 5 is yes): Excel sheets for Review and Duplicate Removed

**Files:**
- Modify: `src/pages/Reconciliation.tsx` (`handleExportMonthly` / `handleExportParty` callers)
- Modify: the Excel builder that writes the party/monthly workbook (locate with `grep -rn "handleExportParty" src`)

**Interfaces:** the builder receives `reviewRows` and `duplicateRows` and writes sheets "Review Needed" and "Duplicate Removed". Column set copies the existing results sheet.

- [ ] Step 1: Write a test that the workbook contains both sheet names when the rows are non-empty.
- [ ] Step 2: Run, confirm failure.
- [ ] Step 3: Implement with the existing `XLSX` helper used by the other exports.
- [ ] Step 4: Run tests and confirm they pass.
- [ ] Step 5: Commit: `git commit -m "feat(reco): add Review and Duplicate sheets to reco export"`

---

### Task 13: Final verification

**Files:** none changed.

- [ ] **Step 1: Full test run**

Run: `npm test`
Expected: all tests pass. Record the pass/fail count. Any failure outside the files changed by this plan must be reported, not hidden.

- [ ] **Step 2: Type check and lint**

Run: `npx tsc --noEmit` and `npm run lint`
Expected: tsc error count equal to the Task 2 baseline or lower; lint reports no new errors in changed files.

- [ ] **Step 3: Review changed code**

Run `/ponytail-review` on the changed files. Fix findings before reporting.

- [ ] **Step 4: Update project state**

Update `.planning/STATE.md` with a one-line entry for this work (project CLAUDE.md §0 rule 1).

Do not open the browser preview (project memory: verify via tsc/tests). Report that the UI tabs are verified by tests only, not by a visual check.

---

## Self-Review

**1. Spec coverage**
- Item 1 cross-vendor → Task 4 (+ Review tab Task 11, card Task 10). ✓
- Item 2 prefix → Task 5. ✓
- Item 3 greedy order → Task 6. ✓
- Item 4 journal duplicate → Tasks 1, 2, plus Duplicate tab Task 11. ✓
- Item 5 date window → Task 7. ✓
- Item 6 dead controls → Task 8. ✓
- Item 7 hidden ITC buckets (wrong GSTIN, prior FY, net-nil remark) → Task 10 (wrong GSTIN, prior FY). The net-nil remark change is not yet a task. **Gap:** add to Task 9 as "reword the Party Net Balance remark to: 'Party net nil but invoice-level gaps are still open'" (edit `reconciliation.ts:855`). Task 9 now includes it.
- Items 10–13 → Task 9. ✓
- User request: Review tab and Duplicate tab on dashboard → Task 11. ✓

**2. Type consistency**
- `DuplicateRemoval` defined in Task 1, consumed in Tasks 2 and 11 with the same field names (`rec`, `keptFrom`, `keptInvoiceNo`, `reason`). ✓
- `MatchStatus` additions defined in Task 3, used in Tasks 4, 10, 11 with exact strings. ✓
- `ReconciliationSummary.reviewNeeded`, `duplicateRemoved` defined in Task 3, used in Task 11. ✓
- `dateWindowDays` (Task 7) and `valueDateFallback` (Task 8) are separate options; no collision. ✓

**3. Review Focus**
Each of the five lines has a test in a named task. ✓

**4. Proportion**
Plan is task-level; code appears only where the contract matters (the `DuplicateRemoval` type and the function signature). ✓

---

## Open Questions (answer before execution)

1. **Review Needed rows:** should a reviewer be able to accept or reject them in the dashboard (phase 2), or is read-only listing enough for now? This plan assumes read-only.
2. **Strictness mapping (Task 8):** the recommended mapping is High = exact only, Medium = exact + core + partial (value + date fallback OFF), Low = all tiers (today's behaviour). This changes the current default, so the current default users will see fewer fuzzy matches. Approve, or pick another mapping?
3. **Section 16(4) prior-FY:** show a total with a "verify deadline" note (this plan), or also list each prior-FY invoice with its deadline? The deadline rule needs to be confirmed by you or your CA before it goes on screen.
4. **Branch:** create `fix/suite01-reco` from `web/landing-phase-44` (this plan), or from `main`?
5. **Excel sheets (Task 12):** add Review and Duplicate sheets to the export now, or skip?

---

## Execution Handoff

Plan saved to `docs/superpowers/plans/2026-12-06-suite01-reco-fixes.md`. Please review the plan, answer the five open questions, and confirm the execution approach.

- **Subagent-driven:** a fresh subagent implements each task and a fresh reviewer checks it before the next one starts, then a whole-branch review at the end. Most thorough, but costs a fresh context per task and per review.
- **Native:** I implement every task myself in this session, then one fresh reviewer checks the whole branch. Cheaper and faster, and there is no independent review until the end.

I recommend **Native**. The tasks share interfaces (the `MatchStatus` union, `DuplicateRemoval`, and the `reconcile()` options), so one implementer keeps them consistent, and this is a desktop app with no shipped users yet, so a mistake is cheap to fix.

Does the plan capture what you want, and which approach should we use?

