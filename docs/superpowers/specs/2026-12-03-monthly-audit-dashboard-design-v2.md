# Monthly Audit Dashboard (v2)

Status: DRAFT v2, waiting for approval. Nothing is built until approved.
Supersedes: `2026-12-03-monthly-audit-redesign-design.md` (v1). v1 kept the old screen and only moved the layout. v2 is a fresh, simpler dashboard.

---

## 1. Intent

A simple, professional dashboard for Monthly Audit. The junior sees the audit at a glance, moves through it one step at a time, and sees the data clearly. No glitches, not bulky.

## 2. Goals

- **Overview first.** One screen with the client, period, status, progress (x of 9 checks done), open issues, and one "Next step" card.
- **Step flow.** Overview, Start, Checks (9), Profit, Observations, Pending points, Review and release.
- **Clear data.** Tables with a sticky header, numbers right-aligned in monospace, a totals row, short empty-state lines. Wide tables scroll inside their own box, never the page.
- **Not bulky.** At most three summary cards per row. One primary action per step. Secondary actions go in a "More" menu. At most six visible buttons on a screen.
- **Works on desktop (1440 px) and phone (375 px).** No page-level horizontal scroll.
- **No glitches.** Skeleton loading. Fixed card heights so nothing jumps when data arrives. Errors shown inline next to the field or action. Animations can be interrupted.

## 3. Non-goals

- **Function freeze (user instruction):** no existing function changes. That covers every handler in `MonthlyAuditSuite.tsx`, every function in `monthlyAuditEngine.ts` (including the `create*` default functions), and the save, sign-off, release, export and sync logic. Only JSX, styling and layout change.
- New code is presentational only: new components, plus calls to existing handlers. A new helper may read existing values, but it must not change any existing function's behaviour.
- Functions are not deleted, even if the new layout stops calling them.
- No change to calculations, Excel or PDF content, Tally or Firebase sync, the data model, or the server permission rules.
- Not a marketing page.

## 4. What is removed (after a backup)

Approved by the user ("purana code hata sakte ho").

- The old screen markup (JSX) in `src/pages/MonthlyAuditSuite.tsx`: the old 9-step stepper and the uncommitted section split. Functions stay (section 3).
- The uncommitted files in `src/components/monthly-audit/` and `src/lib/monthlyAuditNextStep.ts` may be replaced by the new components. If a file is removed, its functions move unchanged into the new component.

**Backup first, no commit:** `.planning/backups/2026-12-03-pre-dashboard/` gets a patch of all tracked changes (`git diff HEAD`) and copies of the untracked files. Rollback point stays at tag `before-phase-50` (commit `fe78286`).

**Kept as is:** `monthly_audit_routes.js` and the server rules, `src/lib/monthlyAuditEngine.ts` and its exports, `monthlyAuditExcel.ts`, `monthlyAuditPdf.ts`, `firebaseAuditSync.ts`, `tallySampling.ts`.

## 5. Layout

- **Top bar (sticky):** client name, FY, month, one status pill (Draft / Waiting for senior / Approved / Released), and a save state ("Saved 10:42" or "Unsaved changes"). A "More" menu holds Export Excel, Export PDF, Tally sync and reset.
- **Desktop:** a vertical step list on the left (icon, name, short count such as "4 of 9"). The content panel is on the right.
- **Phone:** the step list becomes a single row with the current step name and a "Steps" button. The content is full width.

### Steps

| # | Step | What the junior does |
|---|------|----------------------|
| 0 | Overview | Read the summary cards and follow the "Next step" card |
| 1 | Start | Confirm client, period and team; load last saved data |
| 2 | Checks | Work through the 9 checks, grouped in three |
| 3 | Profit | Review and enter the profit statement |
| 4 | Observations | Add or resolve observations |
| 5 | Pending points | Review points carried from last month |
| 6 | Review and release | Summary, senior comments, submit, approve or send back, release |

### Overview cards
- Checks done (x of 9)
- Open issues (count)
- Open observations (count)
- Pending points (count)

### Check page (same template for all 9)
1. Title and one "What to do" line in plain words.
2. The primary load button, named after its source ("Load from saved reco report").
3. The table or form (fields and logic unchanged).
4. "Mark as done" checkbox.
5. Save, with the last-saved time.
6. "Back to checks" and "Next check".

## 6. Transitions

- **Step change:** the outgoing panel fades out in 120 ms. The incoming panel fades in and moves 8 px up, over 200 ms, ease-out.
- **Status dots and pills:** colour transitions over 150 ms.
- **Side panel:** slides in from the right over 220 ms. Escape closes it and returns focus to the trigger.
- **Keyboard navigation:** no motion beyond the focus ring.
- **Reduced motion:** opacity only, no movement.
- Only transform and opacity are animated. Durations stay under 300 ms, except the side panel.

## 7. Status rules (unchanged from v1)

- **Not started:** no saved data for the step or check.
- **In progress:** some data saved, not marked done.
- **Done:** "Mark as done" ticked and no open issue.
- **Has issues:** an open discrepancy row (such as "Not Matched" or "Discrepancy Found") or an open observation linked to the check.

## 8. Data decisions (my calls, check them)

- **Defaults are not changed in this round** (function freeze). The `create*` default functions keep their values.
- **Status ignores defaults.** A new display helper compares a check's data with the output of the existing `create*` functions. If they match, the check shows "Not started". The helper changes no existing function.
- **Open item, not part of this build:** the pre-filled "verified" values in bank, ROC and TDS defaults. Changing them changes functions, so it needs a separate approval.
- **Cash save is per check.** The Cash check page has its own Save, like every other check. No separate cash button.
- **"Mark as done" is stored** in the existing checklist item status, so no new table or field.
- **Phone is in this round** (requested as "no glitches").

## 9. Build plan (each phase ends green)

- **B0** Backup (section 4), then remove the old screen body. Keep the exports and engine calls.
- **B1** Shell: top bar, step list with transitions, Overview cards, Next step card.
- **B2** Checks step: the 9 checks grouped in three, status rules, check page template. Port each existing table into the template.
- **B3** Profit, Observations, Pending points, Review and release.
- **B4** Phone layout, reduced motion, accessibility pass, tests updated for the new labels.

Verification each phase:
- `npx tsc --noEmit -p tsconfig.app.json` (only the known errors at the current lines may remain).
- `npx vitest run src/test/monthlyAudit`.
- Browser check at 1440 px and 375 px.
- Run `ui-ux-pro-max` and `ui-styling` before and after UI work (CLAUDE.md).
- Motion follows `emil-design-eng`. Review with `review` (gstack). Browser QA with `qa` (gstack).

## 10. Constraints (unchanged)

- Stack: React, TypeScript, Tailwind, shadcn/Radix, lucide icons.
- Tokens from `docs/DESIGN.md`: Inter; light canvas `#F8FAFC`, card `#FFFFFF`; dark canvas `#0F1319`, card `#141920`; primary `#2563EB`. Text contrast 4.5:1 or better.
- The server decides permissions. The UI role is display only.
- Do not touch `finpulse-web/`.
- No commit without the user's ask.
