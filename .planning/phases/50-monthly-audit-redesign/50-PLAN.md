# Phase 50 — Monthly Audit: simple, step-by-step redesign

Status: STOPPED 2026-12-03 by the user. Superseded by docs/superpowers/specs/2026-12-03-monthly-audit-redesign-design.md. Uncommitted work is left in place (rollback tag: before-phase-50).
- 50.0 done: tag `before-phase-50` on fe78286.
- 50.1 done (uncommitted): section split. Four step components in `src/components/monthly-audit/`: StartStep, ProfitStep, VerificationStep, ObservationsStep. Parent keeps header, pop-ups, and state. tsc clean (only the 1 pre-existing error), vitest green except the known "SUITE 08" test, vite build OK. Test helper reads the parent and step files together.
- Decided by you: checks in 3 groups; one screen for all roles with the next-step button changing by role; file split first.
- 50.2 done (uncommitted): one next-step button in the top bar, chosen by role and status; role switcher removed (role comes from the token); Excel/PDF in Export menu.
- 50.3 done (uncommitted): 9 checks in 3 groups with status dots (started / check issues / not started), step bar shows "x/9 started". Status is data-based; bank and ROC defaults do not count.
- Shell redesign done (uncommitted, phase 51 work): slim top bar (client, FY, month select, Tally, Auto-Populate, Save, Export);
  left step list with status counts on desktop, scroll row on phone; next-step card under the list; one status pill and the
  Firebase badge in the step title row; Maker-Checker bar and period bar removed; Checks step stepper removed (grouped list only).
- Checked in the preview: desktop layout OK; 375 px: the page does not scroll sideways (document width 375), step card fits.
  The app-level top bar still overflows at 375 px (outside this page).
- Still open from 50.4 to 50.7: per-check "What to do" box and "Mark as done"; observation and pending forms inline;
  pop-ups to side panels; mobile cards for wide tables; 1024 px check.
- Follow-up (not in this phase): bank facility and ROC defaults still pre-fill "verified" values (same problem as the TDS template fixed earlier).

## Goal
A junior article who opens Monthly Audit for the first time should know, without training, what to do next,
where they are, and what is left. Same features and same save/approve/release logic. Only the layout, labels and
order of screens change.

## What we found (evidence, `src/pages/MonthlyAuditSuite.tsx`)
- One screen holds **161 buttons, 26 dropdowns, 114 inputs and 7 pop-up dialogs**, in one file of about 12,000 lines.
- Header shows at once: client switch, FY, Tally status, Auto-Populate, Save, Export (Excel and PDF), and the Submit / Approve /
  Release buttons. Which of these work depends on role and status, and the screen does not explain why a button is off.
- Five sections (1 Scope, 2 Profitability, 3 Verification, 4 Observations, 5 Pending points). Section 3 holds **9 checks**
  (3.0 vouching, GST, 3.3 TDS, 3.4.1-3.4.3 bank, 3.5 ROC, 3.6 cash, 3.7 labour), each with its own table and its own
  Previous / Next and dropdown.
- Save, sign-off and release rules are real and must stay (server-enforced, see phases 3045dfd and 2f26921).
- Every check has its own "load" source (saved reco, Tally, TDS reco). The page does not say which one to use first.
- Phase 1 (commit fe78286) only made the five sections a visible step bar and grouped Excel and PDF under "Export".
  It is a start, not the redesign.

## Principles (from ui-ux-pro-max: minimalism, clear hierarchy, accessible)
1. **One next action per screen.** A single primary button says what to do next ("Load from saved reco report").
2. **Say where you are.** A progress list shows each check as Not started / In progress / Done / Has issues.
3. **Plain labels.** "Overwrite existing values" becomes "Replace values I already typed". No codes as the only label.
4. **Hide the rest.** Advanced items (manual rows, Tally sync, reset, raw tables) go under "More" or "Advanced".
5. **Accessible.** Contrast 4.5:1, visible focus ring, keyboard works, `prefers-reduced-motion` respected, pop-ups
   have `role="dialog"`, Escape closes, focus stays inside.
6. **Phone first.** Works at 375 px, 768 px, 1024 px and 1440 px. Wide tables become cards on phones.

## Target layout
- **Top bar (sticky):** client name, FY and month, one status pill (Draft / Waiting for senior / Approved / Released),
  and one button for the next step for this user's role. Save and Export sit in a "More" menu.
- **Left list on desktop, top step bar on phone:**
  1. Start (client, period, team, Tally connection, load last saved data)
  2. Checks (the 9 checks, grouped into 3 groups, each with a status)
  3. Profit and P&L
  4. Observations
  5. Pending points from last month
  6. Review and release (summary, senior comments, approve or send back, release)
- **Inside each check:** a short "What to do" box (1-2 sentences, plain words), the primary load button,
  a table or form, a "Mark as done" checkbox, and Save. Previous / Next become "Back to checks" and "Next check".
- **Pop-ups become side panels** or inline sections, with keyboard support.

## Phases of the redesign (each one ends green: tsc, vitest, and a short check)

### 50.0 — Preparation (no visible change)
- Tag the current state: `git tag before-phase-50` on `fe78286`.
- Write the acceptance checklist (below) and the list of props and handlers each screen uses.

### 50.1 — Split the file (no visible change)
- Move each section into its own component under `src/components/monthly-audit/`:
  `StartStep.tsx`, `ChecksStep.tsx`, `ProfitStep.tsx`, `ObservationsStep.tsx`, `PendingStep.tsx`, `ReviewStep.tsx`,
  and one component per check (`SalesCheck.tsx`, `TdsCheck.tsx`, `BankCheck.tsx`, `RocCheck.tsx`, `CashCheck.tsx`,
  `LaborCheck.tsx`, `VouchingCheck.tsx`).
- Move save, approve, release and load logic into hooks: `useMonthlyAuditState.ts`, `useWorkingPaperSave.ts`,
  `useSignOff.ts`. Behaviour and API calls stay the same.
- Why: a 12,000-line file cannot be redesigned safely. Each step can then be changed alone.

### 50.2 — Top bar and status (visible)
- One status pill and one "next step" button, chosen by role and status (`isSeniorUser` from the token, `auditStatus`).
- Save, Export and Tally actions move into one "More" menu.
- Remove the duplicate header buttons. Keep Ctrl+S.

### 50.3 — Steps and checks list (visible)
- Replace the top tabs and the dropdown with the six-step list (desktop: left column; phone: top scroll bar).
- Checks step shows the 9 checks in 3 groups with status. Clicking a check opens it.
- Each check gets its "What to do" box.

### 50.4 — Check pages (visible)
- Apply the same layout to all 9 checks: What to do, primary load button, table, "Mark as done", Save.
- Mobile: tables become cards. Manual rows go under "Advanced".

### 50.5 — Profit, Observations, Pending points, Review and release (visible)
- Observations and pending points: a short list, "Add" opens an inline form.
- Review and release: one summary (checks done, open observations, pending points) and the approve / send back /
  release actions with the reason field. Labels say who will see what.

### 50.6 — Pop-ups and accessibility (visible)
- Replace the 7 pop-ups with side panels or inline sections.
- Focus, Escape, labels, contrast, focus rings, reduced motion.

### 50.7 — Responsive pass and clean-up
- Check layout at 375, 768, 1024 and 1440 px.
- Remove unused state (for example `isNavDropdownOpen`, now gone), dead handlers and duplicate copy.

## Acceptance checklist (a new junior user, without help, in 5 minutes)
- [ ] Says where they are in the audit (step name and status) without reading any text.
- [ ] Finds the next thing to do from the screen alone.
- [ ] Loads data from the saved reco or the TDS reco in one click, and understands what changed.
- [ ] Knows why a button is disabled (a short line next to it).
- [ ] Marks a check done, saves, and sees "Saved" with the time.
- [ ] Senior can find the review step and see what is still open before approving.
- [ ] Works at 375 px with no sideways scrolling of the page.
- [ ] Every existing feature still works (checked by the test list below).

## Tests
- All monthly tests stay green (about 95 passing at last run; `monthlyAuditUi.test.ts` already fails on "SUITE 08" text in
  `Index.tsx` — fix or update that test as part of 50.2).
- New unit tests: status pill logic, next-step choice by role and status, check status calculation, "replace only
  empty values" fill rule (the sales and TDS helpers already have tests).
- Save, sign-off and release tests stay as they are (backend tests in `src/test/monthlyAudit*.test.ts`).

## Verification that needs your OK
- A visual check at four widths needs the browser preview. Per your earlier preference, I will open it only if you say so.
- Without it, each step is checked by tsc and tests only.

## Rules that apply
- GSD: one phase at a time, one commit per sub-phase (50.0 to 50.7), with the test result in the message.
- ponytail: no new state library, no new UI kit; reuse existing components (`@/components/ui/*`) and Tailwind classes.
- ui-ux-pro-max: apply the checklist above on every visible step. Use the design system already in the app.
- Golden rules: no change to save and sign-off rules, no change to data shapes, no deletion of saved data.
- Restart the backend (`node server.js`) after server-side changes.

## Decisions (answered 2026-12-03)
1. Checks grouping: 3 groups.
2. Role: one screen for all roles, next-step button changes by role.
3. File split first: yes (done as 50.1).

## Decisions still open
4 and 5 below (visual preview, phasing).

## Decisions to confirm
1. **Checks grouping:** 3 groups (GST: vouching + GST + TDS; Bank and ROC; Cash and labour), or one flat list of 9?
   **Recommended:** 3 groups.
2. **Role views:** one screen for everyone, with the next-step button changing by role? **Recommended:** yes.
3. **Split the file first (50.1)?** It is a big step with no visible change, but without it the redesign is risky.
   **Recommended:** yes.
4. **Visual check:** may I open the browser preview at each visible step? **Recommended:** yes, at 375 px and 1440 px.
5. **Phasing:** do all visible steps (50.2 to 50.6) in this round, or stop after 50.3 for your review?
   **Recommended:** stop after 50.3 for review.

## Related open items (not this phase)
- Statutory Audit (AuditModule) has the same clutter and is not covered here.
- Release and sign-off logic is already server-checked (phases 3045dfd, 2f26921); this phase does not change it.
