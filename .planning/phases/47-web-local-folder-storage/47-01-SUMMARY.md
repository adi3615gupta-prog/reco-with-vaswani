---
phase: 47
plan: 01
status: complete
date: 2026-11-28
---
# 47-01: Folder storage + Monthly Audit on the website (wave 1)

## Built
- `src/lib/webFolderStore.ts`: pick folder (File System Access API), remember it in IndexedDB, silent restore when Chrome still allows it, re-ask on the next Save click; read/write JSON and binary files.
- `src/lib/webApi/` (`index.ts`, `types.ts`, `monthlyAudit.ts`): browser copy of all monthly_audit_routes.js endpoints with the same request/response shapes; each table is `FinPulse Data/<table>.json`; one request at a time. Also `/api/tally/test-connection` through the Tally bridge extension.
- `safeApiFetch` (web build): tries the web router first, else the 503 "desktop app only" reply.
- `DataFolderButton` in the header (web build only). `monthly-audit` opened on the web, including inside Statutory Audit.
- Release-to-client and save-directory write the Excel/PDF into `Monthly Audits/<client> - <gstin>/<fy>/<month>/...` in the chosen folder.

## Verified
- `src/test/webApiMonthlyAudit.test.ts`: 5 tests (clients CRUD, audit upsert + bundle, review/release flow with file write, pending points, unknown path).
- Browser (local web build, folder picker stubbed with the browser's private folder, same API): add client → saved to `monthly_audit_clients.json`; Save → audit + verification JSON + Excel working paper written; reload → client list read back.
- Full Vitest: failing files are the same pre-existing set (notices backend tests, landingPage, bankStatementParser, debtorsSnapshotStorage, workbenchPortalPanel); none touch these files.

## Not done / differences
- Real Windows folder picker not clicked (automation cannot drive the OS dialog).
- Senior-review role check is skipped on the web (no login), like a server without auth.
- `firm-info` returns empty (no office id on the web); `profitability/from-file` stays desktop-only.
- Toast text "saved to SQLite" comes from the shared Monthly Audit screen.
- Wave 2 (audit-storage save/load for SA 530, Clause 44, Depreciation, Fin Statements, Reco history, Income Tax) not started.
