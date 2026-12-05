# GSTR-3B Working Sheet: Stepper Plan

> **For agentic workers:** Steps use checkbox (`- [ ]`) syntax. Build only after the user approves the preview.

**Goal:** Turn the GSTR-3B Working screen in `ReturnsDashboard.tsx` from one long page into five steps, so each screen shows one job: select period, ingest returns, review working, save and lock, export.

**Architecture:** A `StepperBar` component shows progress and lets the user go back to any finished step. Each step renders its existing blocks unchanged; no calculation logic moves. Step state is UI-only and is not saved to working data.

**Tech Stack:** React 18, TypeScript, Tailwind, lucide-react, Vitest.

**Scope note:** This plan was written from the top section of the live screen (header, FY and month selectors, autopilot buttons, month tabs, ingestion cockpit). The lower sections (3B tables, set-off, PMT-06, export buttons) must be checked against the code before Step 3 is built.

## Global Constraints

- Existing save, lock, unlock, ingestion and calculation functions keep their behaviour. Only placement changes.
- A locked month still blocks every edit path (see earlier fixes plan).
- Never delete or truncate saved working data (CLAUDE.md Rule 2).
- Do not edit `finpulse-web/`.
- UI work follows CLAUDE.md: run `/ui-ux-pro-max` and `/ui-styling` before editing, and again to review.
- No browser preview unless the user asks. Verify by type-check, lint and tests.

## Review Focus

1. User goes back to step 1 after ingesting: ingested data stays, no reset.
2. Month changed in step 1 while step 2 is open: step 2 shows the new month's status, not the old one.
3. Lock pressed in step 4 on a month with pending ingestion: lock still works and shows the same confirm dialog as today.
4. Narrow screen (375px): stepper scrolls sideways, cards stack.
5. Excel upload in step 2 on a locked month: opens the unlock modal, does not replace data.

---

### Task 1: Stepper bar component

**Files:**
- Create: `src/components/returns/ReturnsStepperBar.tsx`
- Test: `src/test/returnsStepperBar.test.tsx`

**Interfaces:**
- Produces: `ReturnsStepperBar({ steps: { id: string; label: string; hint: string; status: 'done' | 'current' | 'todo' }[]; onSelect(id: string): void })`

- [ ] **Step 1: Write failing test** — renders five steps, marks the current one with `aria-current="step"`, and calls `onSelect` only for done or current steps.
- [ ] **Step 2: Run** `npx vitest run src/test/returnsStepperBar.test.tsx` → FAIL.
- [ ] **Step 3: Implement** the component with the preview's layout (numbered circle, label, hint).
- [ ] **Step 4: Run** tests → PASS.

### Task 2: Step state in ReturnsDashboard

**Files:**
- Modify: `src/pages/ReturnsDashboard.tsx`
- Test: `src/test/returnsStepState.test.ts`

**Interfaces:**
- Consumes: `ReturnsStepperBar` from Task 1.
- Produces: `deriveStepStatus(current: StepId, hasPeriod: boolean, hasIngested: boolean, isLocked: boolean): StepStatus[]` as a pure helper in `src/lib/returnsStepper.ts`.

- [ ] **Step 1: Write failing test** for `deriveStepStatus`: no period → step 1 current; period set and nothing ingested → step 2 current; locked → step 4 marked done.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `src/lib/returnsStepper.ts` and the `currentStep` state in `ReturnsDashboard.tsx`.
- [ ] **Step 4: Run** tests → PASS.

### Task 3: Move existing blocks into steps

**Files:**
- Modify: `src/pages/ReturnsDashboard.tsx` (wrap existing JSX blocks in step conditionals)

**Blocks mapping (from the live screen):**
- Step 1 Select period: client header card, FY selector, month selector, month filing tabs.
- Step 2 Ingest returns: autopilot ingestion cockpit, the three autopilot buttons, Upload .xlsx.
- Step 3 Review working: 3B tables and set-off block (lines to be confirmed in code).
- Step 4 Save and lock: Save Working, Revisions, Lock sheet button.
- Step 5 Export: Excel, PDF, JSON and GSTR-9 seed buttons (lines to be confirmed in code).

- [ ] **Step 1: Confirm** the line ranges for steps 3 and 5 by reading the JSX (not by guessing).
- [ ] **Step 2:** Wrap each block in its step. Do not change the handlers inside them.
- [ ] **Step 3:** Run type-check on changed files → 0 errors. Run lint on the dashboard → count not above 77.

### Task 4: Next and Back buttons

**Files:**
- Modify: `src/pages/ReturnsDashboard.tsx`

- [ ] **Step 1:** Each step gets one primary Next button and a secondary Back button. Step 2 Next is always enabled; it does not block on pending returns, it shows the pending state instead.
- [ ] **Step 2:** Run type-check → 0 errors.

### Task 5: Verification

- [ ] **Step 1:** `npx vitest run` on the GSTR-3B suites → all PASS, output shown.
- [ ] **Step 2:** Type-check on changed files → 0 errors, output shown.
- [ ] **Step 3:** Lint on `ReturnsDashboard.tsx` → count not above 77, output shown.
- [ ] **Step 4:** Invoke `/ui-ux-pro-max` once more to review the final layout against the preview.
