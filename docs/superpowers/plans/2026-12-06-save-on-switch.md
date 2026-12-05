# Save-on-Switch Prompt Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When the user leaves a suite or module that has unsaved work, show a "Save changes?" prompt. Nothing is saved on its own anymore, except by the user's confirmation.

**Architecture:** A small shared store (`src/lib/unsavedChanges.ts`) keeps a list of screens that have unsaved work, each with an `isDirty` check and a `save` function. Every navigation point that leaves a suite calls `requestLeave()` first. If something is dirty, one dialog (mounted once in `App.tsx`) asks Save and switch, Don't save, or Stay. The working sheet, monthly audit, TDS reconciliation and GST reconciliation register as sources. TDS and GST reco stop saving automatically after a run and get an explicit Save button.

**Tech Stack:** React 18, TypeScript, Vitest, shadcn `AlertDialog` (`src/components/ui/alert-dialog.tsx`), sonner toasts.

**Spec:** No separate spec file. The approved plan is the conversation of 2026-12-06: popup on suite or module switch, buttons Save and switch / Don't save / Stay, TDS and GST reco stop auto-saving after the run, desktop only (website not touched).

## Global Constraints

- Desktop project only (`E:\Software\reco-with-vaswani`). Do not edit anything under `finpulse-web/`.
- Do not commit unless the user asks.
- Keep UI text in English to match the existing screens. Button labels are exactly: `Save and switch`, `Don't save`, `Stay`.
- Dirty means "changed since the last successful save or load". Saving must never silently discard data.
- The prompt only fires on navigation. Closing the window is out of scope (see Review Focus).
- UI work follows CLAUDE.md: use `/ui-ux-pro-max` and `/ui-styling` before and after editing components.

## Review Focus

1. **Stay keeps the screen.** Choosing Stay must not run the follow-up state resets (`setMode(null)`, `setStep('upload')`, and similar). Test: `requestLeave` resolves `stay` and the `afterLeave` callback is not called.
2. **Failed save keeps the user in place.** If a save returns false, the route must not change and nothing is lost. Test: a source whose `save` resolves false makes `requestLeave` resolve `stay`.
3. **Two dirty screens at once.** Save and switch saves every dirty source, not just the first. Test: two dirty sources both get `save` called.
4. **Prompt is not stacked.** A second navigation while the prompt is open reuses the same pending decision and does not open a second dialog. Test: two `requestLeave` calls resolve together.
5. **Hash routes are not guarded.** `/monthly-audit` in `App.tsx` changes via `window.location.hash`, which cannot be cancelled after the fact. Only its `onBack` goes through the guard. Stated limit, no test. Note in the final report.

---

### Task 1: Unsaved-changes store

**Files:**
- Create: `src/lib/unsavedChanges.ts`
- Test: `src/test/unsavedChanges.test.ts`

**Interfaces:**
- Produces:
  - `export interface UnsavedSource { label: string; isDirty(): boolean; save(): Promise<boolean> }`
  - `export function registerUnsavedSource(id: string, source: UnsavedSource): () => void` (returns unregister)
  - `export function hasUnsavedChanges(): boolean`
  - `export function requestLeave(): Promise<'proceed' | 'stay'>`
  - `export function subscribeUnsavedPrompt(listener: (labels: string[]) => void): () => void` (listener gets dirty labels when a prompt opens, `[]` when it closes)
  - `export function resolveUnsavedPrompt(choice: 'save' | 'discard' | 'stay'): Promise<void>`
- Consumes: nothing.

- [ ] **Step 1: Write the failing tests**

Cover these cases in `src/test/unsavedChanges.test.ts`:
- no dirty source: `requestLeave()` resolves `'proceed'` and no prompt is emitted.
- one dirty source, `resolveUnsavedPrompt('discard')`: resolves `'proceed'`, `save` not called.
- one dirty source, `resolveUnsavedPrompt('stay')`: resolves `'stay'`.
- one dirty source, `resolveUnsavedPrompt('save')`, `save` resolves `true`: resolves `'proceed'`.
- one dirty source, `resolveUnsavedPrompt('save')`, `save` resolves `false`: resolves `'stay'`.
- two dirty sources, `resolveUnsavedPrompt('save')`: both `save` called.
- two `requestLeave()` calls before resolving: both resolve with the same decision, listener emitted once.
- a source that is not dirty is ignored by `hasUnsavedChanges()`.

Reset the module-level registry between tests (export a `__resetUnsavedChangesForTests()` helper, used only by tests).

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run src/test/unsavedChanges.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the store**

Module-level `Map<string, UnsavedSource>` for sources, a single `pending: Promise | null` for the open decision, and a `Set` of listeners. `requestLeave` reuses `pending` when a prompt is already open. `resolveUnsavedPrompt('save')` runs `save()` for every dirty source, sequentially, and resolves `'stay'` if any returns false. Clears `pending` and emits `[]` to listeners after the decision.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npx vitest run src/test/unsavedChanges.test.ts`
Expected: all 8 pass.

---

### Task 2: Prompt dialog mounted once in App

**Files:**
- Create: `src/components/UnsavedChangesDialog.tsx`
- Modify: `src/App.tsx` (render `<UnsavedChangesDialog />` once, inside the existing provider tree)

**Interfaces:**
- Consumes: `subscribeUnsavedPrompt`, `resolveUnsavedPrompt` from Task 1.
- Produces: `export default function UnsavedChangesDialog(): JSX.Element` (no props).

- [ ] **Step 1: Apply the UI skills** — run `/ui-ux-pro-max` and `/ui-styling` on this component before writing it.

- [ ] **Step 2: Write the component**

Subscribes on mount. When the listener gets non-empty labels, opens an `AlertDialog` titled `Unsaved changes` with the labels listed as `Unsaved: <label>` lines. Footer buttons in this order: `Stay` (default focus), `Don't save`, `Save and switch`. Each calls `resolveUnsavedPrompt` and closes. Escape maps to `Stay`.

- [ ] **Step 3: Mount it in `App.tsx`** next to the existing top-level overlays.

- [ ] **Step 4: Verify** — `npx tsc --noEmit` shows no new errors in the two files.

---

### Task 3: Guard the main route switch in Index

**Files:**
- Modify: `src/pages/Index.tsx` (line 254 state declaration; every call to `setAppRoute`)

**Interfaces:**
- Consumes: `requestLeave` from Task 1.
- Produces: `const navigateTo = (route: AppRoute, afterLeave?: () => void) => void`. Replaces direct calls to `setAppRoute` for route changes. `setAppRouteRaw` is the original state setter, used only inside `navigateTo`.

- [ ] **Step 1: Rename the state setter** to `setAppRouteRaw` at line 254.

- [ ] **Step 2: Add `navigateTo`**

```ts
const navigateTo = (route: AppRoute, afterLeave?: () => void) => {
  requestLeave().then((decision) => {
    if (decision !== 'proceed') return;
    setAppRouteRaw(route);
    afterLeave?.();
  });
};
```

- [ ] **Step 3: Switch every call site.** Replace `setAppRoute(x)` with `navigateTo(x)`. Where the same click also resets other state (for example the reco entry at line 2226 with `setMode(null); setStep('upload')`), move those resets into `afterLeave`.

- [ ] **Step 4: Verify** — `npx tsc --noEmit` passes. Run `grep -n "setAppRoute(" src/pages/Index.tsx`; the only remaining hit may be the `useCallback` deps or none.

---

### Task 4: Working sheet registers as an unsaved source

**Files:**
- Modify: `src/components/Gstr1WorkingSheet.tsx` (`handleSaveWorkingSheet` at line 191, toast at line 244, state near line 62)

**Interfaces:**
- Consumes: `registerUnsavedSource` from Task 1.
- Produces: `handleSaveWorkingSheet` returns `Promise<boolean>` (true on success, false on any error).

- [ ] **Step 1: Add a saved baseline.** `const [savedSignature, setSavedSignature] = useState<string | null>(null)`. Signature is `JSON.stringify(rawRecords)`. Dirty = `rawRecords.length > 0 && signature !== savedSignature`.

- [ ] **Step 2: Return success.** `handleSaveWorkingSheet` returns `true` on `json.success` (and sets `savedSignature`), `false` otherwise. The Ctrl+S handler ignores the result.

- [ ] **Step 3: Rename the toast.** `GSTR-1 Working Sheet Auto-Saved Successfully!` becomes `GSTR-1 Working Sheet saved`. Error toast `Auto-save error` becomes `Save error`. Comment at line 190 changes to "Save to <dataPath>/...".

- [ ] **Step 4: Register.** `useEffect` that calls `registerUnsavedSource('gstr1-working', { label: 'GSTR-1 working sheet', isDirty, save: handleSaveWorkingSheet })` and returns its unregister. Dependencies: the dirty check and the handler.

- [ ] **Step 5: Verify** — `npx tsc --noEmit` passes.

---

### Task 5: Returns dashboard tab and month switch

**Files:**
- Modify: `src/pages/ReturnsDashboard.tsx` (`setActiveTab` calls, around lines 1050–1165 and 5751; month `<select>` near line 5866)

**Interfaces:**
- Consumes: `requestLeave` from Task 1.

- [ ] **Step 1: Guard leaving the GSTR-1 working tab.** Wrap `setActiveTab` in a function that calls `requestLeave()` only when the current tab is `gstr1_working` and the new tab differs. Other tab changes stay synchronous.

- [ ] **Step 2: Guard the month select inside the GSTR-1 section.** Same pattern: `requestLeave()` before changing the month, state update in the resolved callback.

- [ ] **Step 3: Verify** — `npx tsc --noEmit` passes.

---

### Task 6: TDS reconciliation stops auto-saving and asks instead

**Files:**
- Modify: `src/pages/TdsReconciliation.tsx` (remove auto-save block at lines 1619–1630; add state, register, Save button)

**Interfaces:**
- Consumes: `registerUnsavedSource` (Task 1), `saveLocalRecoSnapshot` from `src/lib/gdrive.ts:198`.
- Produces: `const saveTdsSnapshot = async (): Promise<boolean>`.

- [ ] **Step 1: Remove the auto-save call** at lines 1619–1630 (the `saveLocalRecoSnapshot` block after a successful run). Keep the toast and state updates.

- [ ] **Step 2: Add a saved baseline and Save button.** `savedSignature` based on `reconResults`. A `Save` button in the results header calls `saveTdsSnapshot`, which uses the same payload as before (`moduleType: 'tds-reco'`, `moduleName: 'TDS Audit & Reconciliation'`, `results: reconResults`, `summary: reconSummary`). Returns `true` on success.

- [ ] **Step 3: Register** the source `'tds-reco'` with `isDirty = reconResults != null && signature !== savedSignature`.

- [ ] **Step 4: Verify** — `npx tsc --noEmit` passes.

---

### Task 7: GST reconciliation stops auto-saving and asks instead

**Files:**
- Modify: `src/pages/Index.tsx` (remove auto-save block at lines 1118–1134; add baseline, Save action, register)

**Interfaces:**
- Consumes: `registerUnsavedSource` (Task 1), `saveLocalRecoSnapshot` (`src/lib/gdrive.ts:198`).
- Produces: `const saveRecoSnapshot = async (): Promise<boolean>` using the same payload as before (`moduleType: 'gst-reco'`, `moduleName: 'GST 2B Reco'`, `results: res`, `debitNotes: parsedDebitNotes`, `summary: getSummary(res)`).

- [ ] **Step 1: Remove the auto-save block** at lines 1118–1134. Keep the run result state.

- [ ] **Step 2: Add a Save button** to the reco results header, calling `saveRecoSnapshot`. Baseline `savedSignature` is set on success.

- [ ] **Step 3: Register** the source `'gst-reco'` with `isDirty = res != null && signature !== savedSignature`.

- [ ] **Step 4: Verify** — `npx tsc --noEmit` passes.

---

### Task 8: Monthly audit reports unsaved changes

**Files:**
- Modify: `src/pages/MonthlyAuditSuite.tsx` (`handleSaveAudit` at line 3985; registration near the existing `cashScanUnsaved` state at line 530)

**Interfaces:**
- Consumes: `registerUnsavedSource` (Task 1).
- Produces: `handleSaveAudit` returns `Promise<boolean>` (true on success, false on any error). Its `showNotification` argument is kept.

- [ ] **Step 1: Find the state the save writes.** Read `handleSaveAudit` and list the state variables it persists (checklists, observations, voucher samples, pending points, verification data). Those are the dirty sources.

- [ ] **Step 2: Baseline.** A `savedSignature` built from those state values with `JSON.stringify`. Set after every successful save and after every load of an audit. Dirty = current signature differs from baseline, or `cashScanUnsaved` is true.

- [ ] **Step 3: Make `handleSaveAudit` return `true`/`false`.**

- [ ] **Step 4: Register** `'monthly-audit'` with `save: () => handleSaveAudit(false)`.

- [ ] **Step 5: Guard the exits.** `onBack` in `Index.tsx` (`monthly-audit` route) already goes through `navigateTo` from Task 3. `AuditModule.tsx:1601` (`onBack={() => setSelectedSubModule('menu')}`) becomes `requestLeave().then(...)`.

- [ ] **Step 6: Verify** — `npx tsc --noEmit` passes.

---

### Task 9: Full verification

**Files:** none changed.

- [ ] **Step 1: Run the new tests**

Run: `npx vitest run src/test/unsavedChanges.test.ts`
Expected: 8 passed.

- [ ] **Step 2: Run the full suite**

Run: `npm test`
Expected: no new failures compared to before the change. Record the baseline count first (`npm test` before Task 1) so the comparison is real.

- [ ] **Step 3: Typecheck and lint the changed files**

Run: `npx tsc --noEmit` and `npx eslint src/lib/unsavedChanges.ts src/components/UnsavedChangesDialog.tsx src/components/Gstr1WorkingSheet.tsx src/pages/TdsReconciliation.tsx src/pages/Index.tsx src/pages/ReturnsDashboard.tsx src/pages/MonthlyAuditSuite.tsx src/pages/AuditModule.tsx src/App.tsx`
Expected: no new errors in changed lines.

- [ ] **Step 4: Run `/ponytail-review`** on the diff before calling the work done.

- [ ] **Step 5: Manual check (user).** The user runs the app and checks: upload in GSTR-1 working sheet, go to hub, expect the prompt; Stay keeps the data; Save and switch saves; Don't save leaves; TDS and GST reco no longer save on run.

---

## Notes for the final report

- Not covered: closing the window or the PC with unsaved work (no prompt).
- Not covered: `/monthly-audit` hash route changed from outside the app.
- Website copies in `finpulse-web/` are NOT changed. They are recorded in memory `pending-website-changes`.
