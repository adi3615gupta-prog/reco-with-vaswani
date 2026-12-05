# Monthly Audit (Suite 08) Redesign: Structure with a Left Step List

Status: SUPERSEDED by `2026-12-03-monthly-audit-dashboard-design-v2.md`. Kept for reference only.
Replaces: `.planning/phases/50-monthly-audit-redesign/50-PLAN.md` (stopped 2026-12-03).
Source file: `src/pages/MonthlyAuditSuite.tsx` (plus `src/components/monthly-audit/`).

---

## 1. Intent and Why

A junior article who opens Monthly Audit for the first time should know, without training, where they are, what to do next, and what is left. A senior partner should see what is waiting for them without digging through the screen.

Today one screen shows about 160 buttons, 26 dropdowns and 7 pop-ups. The header shows Save, Export, Submit, Approve and Release at once, and a button is greyed out without saying why. Nine verification checks each have their own table, Previous / Next and dropdown.

The user's decision: **restructure the layout** (not only a visual refresh). Approach A below.

## 2. Goals

1. **Left step list on desktop.** Six steps, in audit order: Start, Checks, Profit, Observations, Pending points, Review and release.
2. **Checks grouped in three.** The nine checks sit under the Checks step in three groups:
   - Core registers: 3.0 Vouching, 3.1 and 3.2 GST, 3.3 TDS
   - Banking and borrowings: 3.4.1 Bank statements, 3.4.2 Loan interest and borrowings, 3.4.3 Form 26AS / AIS, 3.5 ROC charges
   - Cash and labour: 3.6 Cash 40A(3) and fixed assets, 3.7 Labour compliances
3. **Status on every step and check.** Each shows one of: Not started, In progress, Done, Has issues. See section 5 for the rules.
4. **One next action per screen.** A single primary button in the top bar says what to do next. Its label and action depend on the user's role and the audit's status.
5. **Say why a button is off.** A disabled action always shows a one-line reason next to it.
6. **Each check has a "What to do" box** (1 to 2 plain sentences), the primary load button, the table or form, a "Mark as done" checkbox, and Save. Previous / Next become "Back to checks" and "Next check".
7. **Pop-ups become side panels or inline sections**, with keyboard support.

## 3. Non-goals

- No change to calculations (sales, purchase, TDS, bank, ROC, cash, labour).
- No change to the content of Excel or PDF exports, beyond moving the buttons.
- No change to Tally sync, Firebase sync or the data model. The data stored stays the same.
- No change to the server rules for save, sign-off and release. These are already enforced on the server (commits 3045dfd and 2f26921).
- No new features beyond the layout. The cash save button is a separate question (section 9).

## 4. Anti-goals (these would make the redesign a failure even if it works)

- A junior article cannot end up with a screen that hides why a step is blocked.
- A check must never show "Done" or "Verified" because of default values the user did not enter. Today's bank and ROC defaults say "verified" and "Zero discrepancy" without anyone checking, and must not count as done.
- Role changes must not look like permission changes. The server decides permissions. The UI only shows what the logged-in user can do.
- The look must not come at the cost of data entry speed. Tables stay dense on desktop.

## 5. Constraints

- **Stack:** React, TypeScript, Tailwind, shadcn/Radix, lucide icons. Keep the existing stack.
- **Design tokens:** from `docs/DESIGN.md`. Font Inter. Light canvas `#F8FAFC`, card `#FFFFFF`. Dark canvas `#0F1319`, card `#141920`. Primary `#2563EB`. Badges use the existing emerald, amber and rose tokens. Text contrast must be 4.5:1 or better.
- **Tests pin labels.** `src/test/monthlyAuditUi.test.ts` has about 155 string checks against the source. Any label change needs the matching test update in the same change.
- **Server owns permissions.** The role shown in the UI is display only.
- **Skills:** before and after UI work, run `ui-ux-pro-max` and `ui-styling`. Apply `ponytail`: the smallest complete change. Motion follows `emil-design-eng`: transform and opacity only, under 300 ms, ease-out, no animation on keyboard-driven actions, reduced motion respected. Review with `review` (gstack). Browser QA with `qa` (gstack).
- **Do not touch `finpulse-web/`.** Its copy of this suite is a separate project.
- **No commit without the user's ask.**
- **Rollback point:** tag `before-phase-50` on `fe78286`.

## 6. Current State (the starting point)

Uncommitted work since `fe78286`, from the stopped phase 50 and earlier requests:

- Four step components in `src/components/monthly-audit/`: StartStep, ProfitStep, VerificationStep, ObservationsStep. The parent keeps the header, pop-ups and state.
- The 3.4 split into 3.4.1 Bank statements, 3.4.2 Loans and 3.4.3 26AS / AIS, with the facility-type routing and its test.
- 26AS books and portal TDS inputs in 3.4.3, with the mismatch computed from them.
- A partial shell: slim top bar, left step list on desktop, a scroll row on phone.

This work is not thrown away. The new design starts from it, unless the user decides otherwise (section 9, question 1).

## 7. Approaches Considered

**A. Left sidebar with content (chosen).** The step list stays visible on the left. Clicking a step jumps straight to it. Each step and check shows a status. Covers the nine checks without a 9-step stepper.
- Trade-off: the bank table needs width. On smaller screens the list collapses into a scroll row.

**B. Two-pane status board.** A list of papers with a progress bar and a reviewer name on each row.
- Rejected: needs more status data than exists today, and more plumbing before anything is visible.

**C. Phase tabs (Setup, Verification, Observations, Sign-off).**
- Rejected: papers such as 3.4 Bank do not belong to one phase, and finding a paper gets harder.

## 8. The Design

### 8.1 Layout
- **Top bar (sticky):** client name, FY, month, one status pill (Draft / Waiting for senior / Approved / Released), and one primary button for the next step. A "More" menu holds Save, Export Excel, Export PDF, Tally sync and reset.
- **Left step list (desktop):** six steps, each with a status dot and a count (for Checks: "x of 9 started"). The Checks step expands into the three groups.
- **Phone (under 768 px):** the step list becomes a horizontal scroll row. Wide tables become cards. (Whether phone is in this round: question 2.)
- **Next-step card:** under the step list, one line on what is next and why.

### 8.2 Status rules (my call, check it)
- **Not started:** no saved data for this step or check.
- **In progress:** some data saved, not marked done.
- **Done:** the user ticked "Mark as done" and the check has no open issue.
- **Has issues:** any open discrepancy row (for example "Not Matched" or "Discrepancy Found"), or an open observation linked to the check.
- Default values do not count as data. Bank and ROC defaults are not saved as data until the user changes them.

### 8.3 Check page
1. "What to do" box, 1 to 2 plain sentences.
2. Primary load button. Its label names the source, for example "Load from saved reco report".
3. The table or form, unchanged in fields and logic.
4. "Mark as done" checkbox.
5. Save, with the last-saved time shown.
6. "Back to checks" and "Next check".

### 8.4 Pop-ups
- Each pop-up becomes a side panel or an inline section.
- `role="dialog"`, Escape closes, focus stays inside while open, focus returns to the trigger on close.

### 8.5 Accessibility and motion
- Contrast 4.5:1 for text, visible focus ring (`rgba(37, 99, 235, 0.2)`), keyboard works through the whole flow.
- Motion: transform and opacity only, under 300 ms, ease-out. No animation on keyboard-driven actions. Reduced motion removes movement and keeps opacity.

### 8.6 Phases of delivery (each one ends green)
- **P0** Checkpoint commit, only if the user asks.
- **P1** Shell: top bar, left step list, next-step button with reason text. Tests updated.
- **P2** Checks step: three groups, status rules, "x of 9 started".
- **P3** Check page: "What to do", "Mark as done", Save and Back / Next. Tests updated.
- **P4** Observations, Pending points and Review and release: inline forms, side panels for pop-ups.
- **P5** Phone layout, 1024 px check, accessibility pass, browser QA.

Each phase: `npx tsc --noEmit -p tsconfig.app.json` (only the known errors at the current lines of `MonthlyAuditSuite.tsx`, as of this doc, may remain), `npx vitest run src/test/monthlyAudit`, and a browser check at 1440 px and 375 px.

## 9. What Is Left to the Builder

- Exact copy for each "What to do" box, within the plain-words rule.
- Icon choices (lucide, one style per level).
- Mapping of status to the existing emerald, amber and rose tokens.
- Test updates for changed labels.
- **Where "Mark as done" is stored (my call):** in the existing checklist item status (`audit_checklists`), so there is no new table or field.
- **Which checklist item belongs to which check (my call):** match by the section key of each item. Checks with no matching item show "Not started" until data is saved.

## 10. Open Questions

Answered by this doc, or by the project:
- Layout is approach A.
- The server, not the UI, decides who can sign off and release.

My calls (listed so you can check them):
- Status rules in section 8.2.
- Phases P1 to P5 in section 8.6.
- Copy and icons, as above.

For you to decide (see the message that accompanies this doc):
1. What to do with the uncommitted work.
2. Whether phone support is in this round.
3. Whether the pre-filled "verified" defaults are removed.
4. Whether the cash save button is in this redesign or separate.
