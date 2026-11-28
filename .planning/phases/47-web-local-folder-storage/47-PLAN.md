---
phase: 47
name: Web Local Folder Storage
status: in-progress (waves 1-2 done, see 47-01/47-02 SUMMARY; Income Tax save left)
requirement: WEB-15
---
# Phase 47: Web Local Folder Storage

## Goal
On finpulse.co.in, the user picks a folder once (e.g. `D:\FinPulse Data`). Modules that today save to the local server's SQLite save JSON files in that folder instead. No data leaves the computer.

## Why this shape (ponytail)
- Every server save/load already goes through `safeApiFetch` (`src/lib/api.ts`). Since 2026-11-28 the web build answers those calls with a 503 "desktop app only" message.
- So the smallest change is one place: in the web build, `safeApiFetch` routes the storage endpoints a module needs to a small local-folder handler, instead of rewriting each module.
- No new dependency: File System Access API (`showDirectoryPicker`) plus IndexedDB to remember the folder handle.

## Tasks
1. `src/lib/webFolderStore.ts`: pick folder, remember handle (IndexedDB), re-ask permission on a new visit, `readJson(path)` / `writeJson(path, data)` / `list(dir)` / `remove(path)`.
2. `src/lib/webApiRoutes.ts`: map method + path to folder operations, returning a `Response` shaped like the server's JSON. Start with Monthly Audit endpoints:
   - `/api/monthly-audit-clients` (list, create, update, delete)
   - `/api/monthly-audits` and `/api/monthly-audits/:id/...` (create, load, save sections)
   - `/api/audit-pending-points`
   - `/api/monthly-audits/firm-info`
   Read `monthly_audit_routes.js` for each endpoint's exact request/response shape.
3. `safeApiFetch` (web build): call the router first; fall back to the 503 message for unmapped paths.
4. A "Data folder" button in the web app header: shows chosen folder, lets the user change it.
5. Open `monthly-audit` on the web (`WEB_ALLOWED_ROUTES`, AuditModule's monthly-audit notice).
6. Wave 2 (same router, small mappings): `/api/audit-storage/{sa530,debtors,clause44,depreciation,fin-statements,reco-runs}`, Income Tax profile save.

## Out of scope
- `/api/monthly-audit-clients/sync-tally` and `/api/monthly-audits/profitability/from-file` (server-side parsing): keep the 503 message in wave 1.
- TDS Reco (Phase 45: logic must move to the browser, not just storage).
- GST portal autopilot (cannot run in a browser).
- Firefox/Safari (no File System Access API): show "Chrome ya Edge use karein".
- Two people writing the same file on a shared drive: last write wins; desktop LAN mode remains the multi-user option.

## Verification
- Vitest for `webApiRoutes.ts` with an in-memory folder fake: same JSON shapes as the server routes.
- Web build in browser: create client, create monthly audit, save, reload page, re-grant folder, audit is back.
- Desktop build unchanged (flag off): existing Monthly Audit tests still pass.
