# Monthly Audit Report Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the Monthly Audit PDF and Excel report as a junior → senior → partner review document: cover with sign-off trail, a 15-card checks-at-a-glance page, one-line crux per open query, review notes, release blocked while a High query is open, and the existing statutory sections kept as an appendix.

**Architecture:** A pure rules module (`monthlyAuditCrux.ts`) builds the glance cards, crux lines, status labels and the open-High count from the existing verification data. The PDF and Excel builders only draw what it returns. The existing jsPDF code for sections 01–12 is reused as the appendix. The release guard lives in the server-side release path so the UI cannot bypass it.

**Tech Stack:** TypeScript, React 18, jsPDF 4 (`jspdf`), SheetJS (`xlsx`), Vitest + Testing Library, Inter (OFL) TTF embedded for PDF.

**Spec:** `docs/superpowers/specs/2026-12-04-monthly-audit-report-design.md`

## Global Constraints

- PDF: A4 portrait, `unit: 'pt'`, margins 14 mm (39.7 pt).
- Font: Inter for headings and body; Helvetica only as fallback when the font fails to load.
- Colours: navy `#0F172A` headings, slate body, green `#059669` Clear, amber `#D97706` Needs attention, red `#DC2626` Open High.
- Glance page: exactly 15 cards, one per `CHECK_DEFS` entry, in `CHECK_DEFS` order, always shown.
- Crux line: target 90 characters, maximum 2 lines on a card, ends with an action verb phrase ("Check…", "Clear…", "Verify…").
- Status labels: DRAFT → Draft; SUBMITTED_FOR_REVIEW → Under Review; REVISION_REQUESTED → Sent back; APPROVED → Senior approved; RELEASED → Released.
- Release is blocked while any High query is open (expense or income analysis, not cleared). Medium and Low do not block.
- No new source data. Existing engine values only, exposed as structured fields.
- No git commit unless the user asks.

## Review Focus

1. A check with no queries and no checklist data shows **Clear** with key figure "—", never a blank card.
2. An open High query with amount 0 still shows **Open High**; the key figure reads "—" and the card is not hidden.
3. A ledger or party name longer than 60 characters wraps within 2 lines of the crux and never overflows the card or table cell.
4. Font file fails to load (offline, missing asset): the PDF still generates with Helvetica and no exception reaches the user.
5. Release attempted with an open High query through any path (button, API, or a second tab) is refused by the server, not only disabled in the UI.

---

### Task 1: Expose structured fields on query issues

**Files:**
- Modify: `src/lib/expenseAnalysis.ts` (ExpenseIssue interface line ~22; RCM, duplicate, large-entry, year-end, possible-capex, bank-charges, depreciation, insurance, credit-balance issue creation)
- Modify: `src/lib/incomeAnalysis.ts` (large-entry, year-end, classification, debit-balance issue creation)
- Test: `src/test/expenseAnalysis.test.ts` (extend), `src/test/incomeAnalysis.test.ts` (extend)

**Interfaces:**
- Produces: `ExpenseIssue` gets optional fields, all set where the `reason` text is already computed:
  - `sharePct?: number` (large-entry, year-end, bank-charges: the percentage already in the reason)
  - `groupTotal?: number` (large-entry: the group total used for the share)
  - `earlierVoucher?: string` (duplicate: "Journal #1470" of the earlier entry)
  - `latePct?: number` (year-end: the late-period share already in the reason)

- [ ] **Step 1: Write the failing test**

```ts
// src/test/expenseAnalysis.test.ts (add)
it('exposes share and earlier voucher as structured fields', () => {
  const issue = analysis.issues.find(i => i.kind === 'duplicate')!;
  expect(issue.earlierVoucher).toMatch(/#\d+/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/test/expenseAnalysis.test.ts -t "structured fields"`
Expected: FAIL, `earlierVoucher` is undefined.

- [ ] **Step 3: Add the optional fields to `ExpenseIssue` and set them next to each `reason:` line**

The reason strings do not change. Each field is the same number or voucher the reason already uses. One field set per issue kind listed in Interfaces.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/test/expenseAnalysis.test.ts src/test/incomeAnalysis.test.ts`
Expected: PASS, including all existing tests (reason text unchanged).

- [ ] **Step 5: Save checkpoint**

Stage the two files and their tests. No commit unless the user asks.

---

### Task 2: Crux, glance and status rules (pure module)

**Files:**
- Create: `src/lib/monthlyAuditCrux.ts`
- Test: `src/test/monthlyAuditCrux.test.ts`

**Interfaces:**
- Consumes: `ExpenseIssue` (Task 1), `CHECK_DEFS` and `CheckId` from `src/components/monthly-audit/checkDefs.ts`, `FullAuditVerificationSnapshot` and `AuditWorkflowStatus` from `src/lib/monthlyAuditEngine.ts`, the existing check status logic (`checkStatus` in `src/pages/MonthlyAuditSuite.tsx`, the `pick(hasData, hasIssue)` map near line 5721).
- Produces:
  ```ts
  export type ReportStatusLabel = 'Draft' | 'Under Review' | 'Sent back' | 'Senior approved' | 'Released';
  export const REPORT_STATUS_LABEL: Record<AuditWorkflowStatus, ReportStatusLabel>;
  export type CheckRag = 'Clear' | 'Needs attention' | 'Open High';
  export interface GlanceCard { checkId: CheckId; title: string; rag: CheckRag; keyFigure: number | null; crux: string; }
  export function cruxLine(issue: ExpenseIssue): string;
  export function buildGlanceCards(verification: FullAuditVerificationSnapshot): GlanceCard[]; // always 15
  export function openHighQueryCount(verification: FullAuditVerificationSnapshot): number;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
// src/test/monthlyAuditCrux.test.ts
import { describe, it, expect } from 'vitest';
import { cruxLine, buildGlanceCards, REPORT_STATUS_LABEL } from '../lib/monthlyAuditCrux';
import { CHECK_DEFS } from '../components/monthly-audit/checkDefs';

it('every query kind gives one line under 120 characters that ends with an action', () => {
  const line = cruxLine({ kind: 'duplicate', severity: 'High', ledger: 'Site Labour', group: 'Direct', date: '2026-10-13', voucherType: 'Journal', voucherNumber: '1493', amount: 80000, reason: '', earlierVoucher: 'Journal #1470' } as any);
  expect(line.length).toBeLessThan(120);
  expect(line).toMatch(/\.$/);
});

it('buildGlanceCards always returns one card per CHECK_DEFS entry', () => {
  const cards = buildGlanceCards(emptyVerificationSnapshot());
  expect(cards).toHaveLength(CHECK_DEFS.length);
  expect(cards.map(c => c.checkId)).toEqual(CHECK_DEFS.map(d => d.id));
});

it('an open High query makes its check Open High, never Clear', () => {
  const cards = buildGlanceCards(snapshotWithOpenHighDuplicate());
  expect(cards.find(c => c.checkId === 'expenses')!.rag).toBe('Open High');
});

it('maps stored statuses to report labels', () => {
  expect(REPORT_STATUS_LABEL.SUBMITTED_FOR_REVIEW).toBe('Under Review');
  expect(REPORT_STATUS_LABEL.REVISION_REQUESTED).toBe('Sent back');
});
```

`emptyVerificationSnapshot()` and `snapshotWithOpenHighDuplicate()` are test helpers in the same file that build a minimal `FullAuditVerificationSnapshot` (copy the shape from `src/test/monthlyAuditExcel.test.ts`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/test/monthlyAuditCrux.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `monthlyAuditCrux.ts`**

- `cruxLine` uses one template per kind from the design doc table. Inputs come from `ExpenseIssue` fields (`date`, `voucherType`, `voucherNumber`, `amount`, `ledger`, `earlierVoucher`, `sharePct`, `groupTotal`, `latePct`). Truncate the ledger name to 40 characters with "…" so the line stays under 120 characters.
- `buildGlanceCards` loops over `CHECK_DEFS`. For the expense and income checks (`expenses`, `incomes`) it uses the query analysis. For every other check it uses the existing `checkStatus` logic from `MonthlyAuditSuite.tsx` (extract that map into a shared function, do not copy it). Key figure is the open amount for that check, or `null` (shown as "—").
- `openHighQueryCount` counts issues with `severity === 'High'` whose key is not in `queryCleared`, across `expenseAnalysis` and `incomeAnalysis`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/test/monthlyAuditCrux.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Save checkpoint**

---

### Task 3: Review notes and release guard

**Files:**
- Modify: `src/lib/monthlyAuditEngine.ts` (`MonthlyAuditHeader`, near line 65–70: add fields)
- Modify: `src/lib/firebaseAuditSync.ts` (release path, `auditStatus: 'RELEASED'` near line 240)
- Modify: `src/pages/MonthlyAuditSuite.tsx` (release handler: call the guard before the release call; per-section junior note input; partner release note input)
- Test: `src/test/monthlyAuditRelease.test.ts`

**Interfaces:**
- Produces on `MonthlyAuditHeader`:
  ```ts
  juniorSectionNotes?: Partial<Record<CheckId, string>>;
  partnerReleaseNote?: string;
  ```
- Produces: the release path refuses with `Error('Release blocked: N High query(ies) open')` when `openHighQueryCount(verification) > 0`. `releaseAudit` in the tests is a placeholder name until Step 0 locates the real release function. The guard must sit in the Express server (`server.js` route), not only in `firebaseAuditSync.ts`, because a browser-side check can be bypassed.

- [ ] **Step 0: Locate the release path**

Run: `rg -n "RELEASED" src/lib/firebaseAuditSync.ts server.js src/pages/MonthlyAuditSuite.tsx`
Expected: the function and route that set `RELEASED`. Record their names in the commit notes and use them in Steps 1 to 4. If no server route sets `RELEASED`, stop and ask the user before adding one.

- [ ] **Step 1: Write the failing test**

```ts
// src/test/monthlyAuditRelease.test.ts
it('refuses release while a High query is open', async () => {
  await expect(releaseAudit({ ...payload, verification: snapshotWithOpenHighDuplicate() }))
    .rejects.toThrow(/Release blocked: 1 High query/);
});
it('allows release when only Medium queries are open', async () => {
  await expect(releaseAudit({ ...payload, verification: snapshotWithOpenMediumOnly() })).resolves.toBeDefined();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/test/monthlyAuditRelease.test.ts`
Expected: FAIL, release does not check queries.

- [ ] **Step 3: Implement**

- Add the two header fields (Interfaces).
- In the release function in `firebaseAuditSync.ts`, call `openHighQueryCount` first and throw when it is above 0.
- In `MonthlyAuditSuite.tsx`, the release button stays disabled while `openHighQueryCount > 0`, and shows the count. The per-section junior note is a small textarea under each check's header; the partner note is one textarea in the release modal. Both save with the existing autosave path.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/test/monthlyAuditRelease.test.ts src/test/monthlyAuditUi.test.ts`
Expected: release tests PASS. `monthlyAuditUi` shows only the known failure ("SUITE 08" in `Index.tsx`, present before this change).

- [ ] **Step 5: Save checkpoint**

---

### Task 4: Embed Inter and an async PDF entry

**Files:**
- Create: `public/fonts/Inter-Regular.ttf`, `public/fonts/Inter-Bold.ttf` (from the Google Fonts `ofl/inter` folder; keep the OFL.txt licence file next to them as `public/fonts/OFL-Inter.txt`)
- Create: `src/lib/monthlyAuditFont.ts`
- Modify: `src/lib/monthlyAuditPdf.ts` (new async entry point; existing sync function stays for tests)
- Test: `src/test/monthlyAuditFont.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export async function loadInterFonts(): Promise<{ regular: string; bold: string } | null>; // base64 TTF, null on failure
  export async function generateMonthlyAuditPdfAsync(bundle: MonthlyAuditExportBundle, options?: MonthlyAuditPdfOptions): Promise<MonthlyAuditPdfResult>;
  ```
- Consumes: the existing `generateMonthlyAuditPdf` body, which takes an optional font pair (new internal parameter) and registers Inter with `doc.addFileToVFS` and `doc.addFont` when given.

- [ ] **Step 0: Verify the Inter licence and get approval to download**

Check the OFL licence text in the Google Fonts `ofl/inter` folder. Ask the user for approval before downloading the two TTF files (file names, source URL and size stated in the ask). Do not download until they say yes.

- [ ] **Step 1: Write the failing test**

```ts
// src/test/monthlyAuditFont.test.ts
it('falls back to Helvetica when the font fetch fails, and still makes a PDF', async () => {
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  const result = await generateMonthlyAuditPdfAsync(sampleBundle());
  expect(result.blob.size).toBeGreaterThan(1000);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/test/monthlyAuditFont.test.ts`
Expected: FAIL, `generateMonthlyAuditPdfAsync` not exported.

- [ ] **Step 3: Implement**

- `loadInterFonts` fetches `/fonts/Inter-Regular.ttf` and `/fonts/Inter-Bold.ttf`, converts to base64, and returns null on any error. Cache the result in a module variable.
- `generateMonthlyAuditPdfAsync` awaits the fonts and passes them to the drawing code. The sync `generateMonthlyAuditPdf` keeps working with Helvetica.
- Callers in `StartStep.tsx`, `ProfitStep.tsx`, `ObservationsStep.tsx`, `VerificationStep.tsx` switch to `await generateMonthlyAuditPdfAsync(...)` in their existing handlers (they already run inside async handlers).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/test/monthlyAuditFont.test.ts src/test/monthlyAuditPdf.test.ts`
Expected: PASS.

- [ ] **Step 5: Save checkpoint**

---

### Task 5: Redesigned PDF pages

**Files:**
- Modify: `src/lib/monthlyAuditPdf.ts` (new functions `drawCoverPage`, `drawGlancePage`, `drawDetailPages`, `drawReviewTrailPage`, `drawHeaderFooter`; sections 01–12 are kept, moved after the review trail under an "Appendix" divider)
- Test: `src/test/monthlyAuditPdf.test.ts` (extend)

**Interfaces:**
- Consumes: `buildGlanceCards`, `cruxLine`, `REPORT_STATUS_LABEL` (Task 2); `juniorSectionNotes`, `partnerReleaseNote`, `seniorReviewNotes` (Task 3); Inter (Task 4).
- Produces: the page order in the PDF is fixed as: 1 Cover, 2 Checks at a glance, 3..n Detail (one row per open query, 2 lines max), Review trail, Appendix divider, then the existing sections 01–12.

- [ ] **Step 1: Write the failing test**

```ts
// src/test/monthlyAuditPdf.test.ts (add)
it('builds the page order: cover, glance, detail, review trail, appendix', async () => {
  const { doc } = await generateMonthlyAuditPdfAsync(sampleBundleWithOpenMedium());
  const pages = pageTexts(doc); // helper: text per page via doc.getTextWithCoordinates or a pass-through spy
  expect(pages[0]).toContain('Monthly Audit Report');
  expect(pages[1]).toContain('Checks at a glance');
  expect(pages.join('\n')).toContain('Review trail');
  expect(pages.join('\n')).toContain('Appendix');
});
```

`pageTexts` is a test helper that records text drawn per page (spy on `doc.text`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/test/monthlyAuditPdf.test.ts -t "page order"`
Expected: FAIL.

- [ ] **Step 3: Implement**

- Cover: client, GSTIN, period, status badge (from `REPORT_STATUS_LABEL`), counts (checks clear, open, open queries, open High), sign-off block (Prepared by, Reviewed by, Released by, with dates; empty until each step is done).
- Glance: a 3-column grid of the 15 cards from `buildGlanceCards`. Each card: check number and title, status pill colour, key figure, crux (max 2 lines).
- Detail: per check with open queries, a table with No., What (crux), Amount, Status, Reviewer remark. High first, then by amount.
- Review trail: per check junior note, senior review notes, partner release note.
- Appendix: divider page, then the existing `drawSectionBanner('01'…'12')` code, unchanged in content.
- Header on every page: client name; footer: "Page x of y" and "Internal review: confidential". Two-pass page count.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/test/monthlyAuditPdf.test.ts`
Expected: PASS.

- [ ] **Step 5: Save checkpoint**

---

### Task 6: Excel glance sheet and crux column

**Files:**
- Modify: `src/lib/monthlyAuditExcel.ts` (new `buildChecksGlanceSheet`, added first in `generateMonthlyAuditWorkbook`; new "Crux" column in `buildObservationsSheet` and `buildPendingPointsSheet`)
- Test: `src/test/monthlyAuditExcel.test.ts` (extend)

**Interfaces:**
- Consumes: `buildGlanceCards` (Task 2).
- Produces: `buildChecksGlanceSheet(cards: GlanceCard[]): XLSX.WorkSheet` with columns Check, Title, Status, Key figure, Crux.

- [ ] **Step 1: Write the failing test**

```ts
it('puts a Checks at a glance sheet first, with 15 rows', () => {
  const wb = generateMonthlyAuditWorkbook(sampleBundle());
  expect(wb.SheetNames[0]).toBe('Checks at a glance');
  const rows = XLSX.utils.sheet_to_json(wb.Sheets['Checks at a glance']);
  expect(rows).toHaveLength(15);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/test/monthlyAuditExcel.test.ts -t "glance"`
Expected: FAIL.

- [ ] **Step 3: Implement** the sheet and the crux column, keeping the zero-merge guard (`removeAllMergesFromWorkbook`) applied to the new sheet.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/test/monthlyAuditExcel.test.ts`
Expected: PASS.

- [ ] **Step 5: Save checkpoint**

---

### Task 7: Full verification

- [ ] **Step 1:** Run the TDS, crux, release, font, PDF and Excel test files together.

Run: `npx vitest run src/test/monthlyAuditCrux.test.ts src/test/monthlyAuditRelease.test.ts src/test/monthlyAuditFont.test.ts src/test/monthlyAuditPdf.test.ts src/test/monthlyAuditExcel.test.ts src/test/expenseAnalysis.test.ts src/test/incomeAnalysis.test.ts src/test/monthlyAuditOverview.test.tsx src/test/monthlyAuditUi.test.ts`
Expected: all PASS except the known `SUITE 08` assertion in `monthlyAuditUi` (present before this work).

- [ ] **Step 2:** Type-check touched files.

Run: `npx tsc --noEmit -p . 2>&1 | grep -E "monthlyAudit|expenseAnalysis|incomeAnalysis|firebaseAuditSync"`
Expected: no output.

- [ ] **Step 3:** Generate a sample PDF and Excel from the test bundle into the scratchpad, and open the PDF pages 1 and 2 to check the cover and the glance page by eye. Report the file paths to the user.

- [ ] **Step 4:** Report results with the actual output, and list anything not checked (browser view with live Tally data).
