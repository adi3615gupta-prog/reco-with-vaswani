# Website Full Port: Monthly Audit, Statutory Audit, Income Tax

Date: 2026-12-05
Scope: `finpulse-web/` (the public website build). The desktop app in `src/` is the reference and must not change behaviour.

## Intent and why

The public site (finpulse.co.in) is meant to give the same tools as the desktop app "Audit with Vaswani". Comparison on 2026-12-05 showed that the website's copy of three suites is older than the desktop code:

- Monthly Audit: desktop has cash scan, sales and purchase reco sources, TDS panel and crux modules that the website lacks. The desktop calls server endpoints (cash scans, cloud sync, TDS local snapshots, save-working-paper) that the website's browser handlers do not provide.
- Statutory Audit: `src/lib/auditEngine.ts` differs by about 1,800 real lines; `AuditModule.tsx` differs widely.
- Income Tax: small real diff (about 60 lines). The website already has a browser calculation path.
- Tally API: `tallyApi.ts` differs by about 70 real lines.

The owner chose a full port: the website's Monthly Audit, Statutory Audit and Income Tax should work the same as desktop, with data kept in the user's own browser folder (no server).

## Goals

1. Monthly Audit on the website reaches feature parity with desktop Suite 06/08 (the number used in the hub is "Suite 06"; see Constraints).
2. Statutory Audit engine and screens on the website match the desktop code.
3. Income Tax on the website uses the same engine code as desktop, keeping the browser calculation path.
4. Every server-only step is either served by a browser handler or hidden behind a clear "available in the desktop app" message. No silent failure.
5. The desktop build output and tests keep passing.

## Non-goals

- Returns & Filing (GST portal autopilot) stays desktop-only. Owner excluded it earlier.
- GST portal login/automation on the website.
- Notices & Orders and Practice & WIP route changes (stay as they are today; see Open questions).
- Renumbering suites across the app.
- Any server, hosted backend, or account system. The site stays local-first.

## Anti-goals

- Copying desktop files over the website files without keeping the website-only adaptations (`IS_WEB_BUILD` paths, `webApi` handlers, folder store).
- A port that passes type checks but writes data in a way the desktop app cannot read back.
- Showing "Web par available" for a feature that cannot save or run.

## Constraints

- Website build is `VITE_WEB_BUILD=true`. Routes come from `WEB_ALLOWED_ROUTES` in `finpulse-web/src/lib/webBuild.ts`.
- Browser storage goes through `finpulse-web/src/lib/webFolderStore.ts` (File System Access API, Chrome or Edge, user-chosen folder). Handlers live in `finpulse-web/src/lib/webApi/`.
- API calls go through `safeApiFetch` in `finpulse-web/src/lib/api.ts`, which routes `/api` to `webApi` when `IS_WEB_BUILD`.
- Tally access on the website is only through the FinPulse Tally Bridge extension (port 9000 relay). No direct localhost calls from the website.
- Website copy is professional English (no Hinglish).
- No serial keys, activation codes, or licence checks on the website.
- Suite numbers: hub and sidebar say Monthly Audit = Suite 06; in-page labels say Suite 08. Renumbering is out of scope; the port keeps existing labels.
- Current baseline: `tsc --noEmit -p tsconfig.app.json` reports 30 errors (pre-existing, none in files this port touches). One landing test ("steps through modules") already fails.

## Approaches considered

1. **Full port (chosen by owner).** Copy desktop suite files into the website, then implement each missing server endpoint as a browser handler in `webApi/`, and keep website-only adaptations. Widest coverage, largest effort, highest risk of overwriting website code.
2. Minimal: keep website suites as they are, only fix copy and badges. Rejected by owner.
3. Hosted backend for the website. Rejected: conflicts with the local-only rule in `CLAUDE.md`.

## Design

### Phase A: Monthly Audit

- Start from the desktop file `src/pages/MonthlyAuditSuite.tsx` and its component folder `src/components/monthly-audit/`, plus the engine modules it imports (`monthlyAuditCrux`, `monthlyAuditNextStep`, `monthlyAuditRelease`, `cashScan`, `salesRecoSource`, `purchaseRecoSource`, `tdsReceivableRecon`, `expenseAnalysis`, `incomeAnalysis`, `partyLedgerScan`, `loanLedgerScan`, `salaryScan`).
- Keep the website's `IS_WEB_BUILD` branches. Where the desktop calls a server endpoint with no browser handler, add the handler to `webApi/monthlyAudit.ts`, using the same storage the other Monthly Audit handlers use.
- Endpoints missing on the website (from the desktop file): `/api/monthly-audit-cash-scans`, `/api/reco-data/clients`, `/api/tds/local-snapshots`, `/api/monthly-audits/:id/save-working-paper`, `/api/monthly-audits/:id/cloud-sync-state`, `/api/monthly-audits/cloud-sync-pending`. Cloud sync endpoints return "nothing pending" in the browser build (no cloud exists there).
- Tally-dependent steps (Tally Port 9000 connection, client sync) go through the Tally Bridge extension path only. When the extension is absent, the status shows "Offline" and the step is disabled with a message.

### Phase B: Statutory Audit

- Port `src/lib/auditEngine.ts` and `src/pages/AuditModule.tsx` changes into the website copy, keeping website adapters. Confirm each new call site is either browser-safe or gated by `IS_WEB_BUILD`.
- Port the `tallyApi.ts` changes with the extension path only.

### Phase C: Income Tax

- Keep the website browser path in `IncomeTaxDashboard.tsx`. Port the non-web changes from desktop. Confirm both paths call the same `incomeTaxEngine.ts`.

### Verification

- `npx tsc --noEmit -p tsconfig.app.json`: no new errors beyond the 30 baseline, and no errors in touched files.
- `npx vitest run`: no new failures. Compare with the baseline count before starting.
- `VITE_WEB_BUILD=true npm run build` in `finpulse-web` succeeds.
- Desktop build (`npm run build` at root) still succeeds.
- Each phase is tested with focused tests added to `finpulse-web/src/test/` for the new browser handlers (happy path and "no data" path).
- Browser verification: only when the owner asks for it (project rule: no preview unless asked).

### Commits

- One commit per phase, on branch `web/landing-phase-44`. Not pushed or deployed without the owner's go-ahead.

## Calls made by the author (not yet confirmed by the owner)

- Phases run in order A, B, C. A is the largest and the owner's stated priority.
- Tally Bridge extension is the only Tally path on the website.
- Cloud sync endpoints return an empty "nothing pending" result on the website.
- Suite labels are left as they are.

## Builder check: answers and calls

Answered or settled by the author after the builder check:

- **Conflicting edits in `auditEngine.ts` / `AuditModule.tsx`:** the desktop engine wins for calculations (same numbers in both apps). Website adapters win for storage, Tally and browser I/O. Where a desktop change touches only I/O, keep the website version. (Author's call, see Calls.)
- **`cloud-sync-state` POST on the website:** returns HTTP 403 with a clear message ("Cloud sync is desktop-only"), not a silent success. Matches the no-silent-failure goal.
- **`/api/reco-data/clients` (Tally snapshot linkage):** the feature design is still open in project memory, so the website returns an empty list and hides the client selector. Not built further until the feature is designed.
- **Uncommitted work in the tree:** phase commits add only the files they change, by explicit path. Data folders (`monthly_audits/`, `reports/`, `Inward 2B Autopilot/`, `.planning/backups/`) and `test_output.xlsx` are never staged. The design doc is committed on its own.

Owner decisions (2026-12-05):

- **Round-trip required.** Monthly Audit data saved on the website must open in the desktop app. Phase A adds a shared file format and import/export on both sides, and the desktop reads that format. The format must carry the same records the desktop SQLite holds for a Monthly Audit (header, checklists, observations, samples, sign-off state).
- **Sign-off:** any website user may sign off for now. The owner will add roles later. The desktop keeps its JWT role check. Imported sign-off state keeps its original reviewer name.
- **TDS snapshots:** keep what the website already does (`webApi/tds.ts`, `tds.sqlite`). `/api/tds/local-snapshots` is removed from the gap list. The earlier "stay desktop-only" decision is withdrawn for TDS snapshots only.
- **Scope expanded:** Notices & Orders and Practice & WIP are also ported to the website. These are large and are not covered by this document. They need their own design document (phase D), written and checked before any build.

## Phase D (new, separate design needed)

- Notices & Orders (`src/pages/GstNoticesDashboard.tsx`, `src/lib/noticeReconciliation.ts`) and Practice & WIP (`src/pages/ClientDashboard.tsx` and its modules). Scope, storage and gaps to be written in a separate document, `docs/superpowers/specs/2026-12-05-web-notices-practice-design.md`.
- Not started until that document is approved.

## Left to the builder

- Exact storage shape for new handlers, as long as it matches existing Monthly Audit handlers and the desktop can read it.
- Which desktop helper modules are pure (safe to copy as-is) and which need a browser adapter.

## Open questions for the owner

- Should Notices & Orders and Practice & WIP move to the website in this port, or stay desktop-only as now?
