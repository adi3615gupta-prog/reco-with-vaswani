# GSTR-3B Working UI: Remaining Steps Plan

> **For agentic workers:** Steps use checkbox (`- [ ]`) syntax for tracking. Follows the earlier fixes in `2026-12-04-gstr3b-working-fixes.md`.

**Goal:** Finish the UI gaps left after the honesty fixes on the GSTR-3B Working screen, split into small steps that can each be tested alone.

**Architecture:** Data loading goes into pure helpers under `src/lib/`. `ReturnsDashboard.tsx` only renders them. Each UI change follows CLAUDE.md: run `/ui-ux-pro-max` (and `/ui-styling` for Tailwind/shadcn) before editing and again to review.

**Tech Stack:** React 18, TypeScript, Tailwind, lucide-react, sonner, Vitest.

## Global Constraints

- A figure with no source shows `—`, never `0` or sample data.
- A locked month accepts no edit through any path.
- Never delete or truncate saved working data (CLAUDE.md Rule 2).
- Do not edit `finpulse-web/`.
- Do not open the browser preview unless the user asks (memory rule). Verify by type-check, lint and tests.

## Review Focus

1. Client with saved reco runs but no 3B months: GSTR-1 row shows `—`, not 0.
2. Reco run saved for one month only: the other 11 months stay `—`.
3. Locked month: no UI control can change its values.
4. Narrow screen (375px): matrix scrolls horizontally, no overlap of KPI cards.
5. Reset or Clear Month cancelled in the confirm dialog: no data changes.

---

### Step 1: Load GSTR-1 outward figures into the matrix

**Files:**
- Modify: `src/lib/gstr3bMatrixView.ts` (add a loader that takes saved reco summaries and returns `(number | null)[]` for 12 months)
- Modify: `src/pages/ReturnsDashboard.tsx` (pass the loaded array into `buildTieOutRows`)
- Test: `src/lib/__tests__/gstr3bMatrixView.test.ts`

- [ ] **Step 1: Write failing test** — a month with a saved reco summary returns its taxable value; months without one return `null`.
- [ ] **Step 2: Run** `npx vitest run src/lib/__tests__/gstr3bMatrixView.test.ts` → expect FAIL.
- [ ] **Step 3: Implement** the loader using `salesRowsFromRunSummaries` (check its signature in `src/lib/salesRecoSource.ts` first).
- [ ] **Step 4: Wire** the array into the GSTR-1 row of the matrix; variance = 3B − GSTR-1 only when both are non-null.
- [ ] **Step 5: Run** tests → PASS. Run `npx tsc -p tsconfig.app.json --noEmit` filtered to changed files → 0 errors.

### Step 2: Load Books figures into the matrix

**Files:**
- Modify: `src/lib/gstr3bMatrixView.ts`
- Modify: `src/pages/ReturnsDashboard.tsx`
- Test: `src/lib/__tests__/gstr3bMatrixView.test.ts`

- [ ] **Step 1: Write failing test** for Books outward and Books ITC per month, `null` when no run exists.
- [ ] **Step 2: Run** → expect FAIL.
- [ ] **Step 3: Implement** using `src/lib/purchaseRecoSource.ts` for ITC and the sales source for outward.
- [ ] **Step 4: Run** tests → PASS. Run type-check on changed files → 0 errors.

### Step 3: Decide matrix editing (user decision, do not start until answered)

**Options:**
- A. Keep matrix read-only (current state). No work.
- B. Restore editing with a lock check on every cell and no write to the GSTR-2B row.

- [ ] **Step 1:** Ask the user which option. Do nothing until answered.
- [ ] **Step 2 (only if B):** Write failing tests that a locked month rejects a cell edit, then implement.

### Step 4: Empty state for a fresh client

**Files:**
- Modify: `src/pages/ReturnsDashboard.tsx` (KPI strip and matrix header)

- [ ] **Step 1: Invoke** `/ui-ux-pro-max` and `/ui-styling` before editing.
- [ ] **Step 2:** When no month has data, show one short empty-state line with the next action, instead of a grid of `—`.
- [ ] **Step 3: Verify** by type-check and a unit test of the empty-state condition helper.
- [ ] **Step 4: Invoke** the same skills again to review the result.

### Step 5: Save and lock status indicator

**Files:**
- Modify: `src/pages/ReturnsDashboard.tsx`

- [ ] **Step 1:** Add one status chip showing one of three states: "Saved to server", "Saved on this PC only", "Not saved". Driven by the existing save and lock results, not by new guesses.
- [ ] **Step 2:** Verify type-check and lint count does not rise above the HEAD count (77 on `ReturnsDashboard.tsx`).
- [ ] **Step 3:** Invoke `/ui-ux-pro-max` before and after editing.

### Step 6: Mobile layout of matrix and PMT-06 row

**Files:**
- Modify: `src/pages/ReturnsDashboard.tsx` (matrix wrapper and the PMT-06 row classes)

- [ ] **Step 1:** Invoke `/ui-ux-pro-max` and `/ui-styling` before editing.
- [ ] **Step 2:** Matrix gets horizontal scroll with a sticky first column; KPI cards stack on narrow widths.
- [ ] **Step 3:** Check with a class-level review only (no browser preview). Type-check → 0 errors.

### Step 7: Final verification

- [ ] **Step 1:** `npx vitest run` on the GSTR-3B suites (the 8 files, 63+ tests) → all PASS.
- [ ] **Step 2:** Type-check changed files → 0 errors.
- [ ] **Step 3:** Lint on `ReturnsDashboard.tsx` → count not above HEAD.
- [ ] **Step 4:** Report the output of each command. Do not claim done without it.
