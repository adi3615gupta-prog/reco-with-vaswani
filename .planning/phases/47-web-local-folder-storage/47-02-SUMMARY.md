---
phase: 47
plan: 02
status: complete
date: 2026-11-28
---
# 47-02: Audit storage save/load on the website (wave 2)

## Built
- `src/lib/webApi/auditStorage.ts`: browser copy of every route in the root `audit_storage_routes.js` (it has the debtors routes the finpulse-web copy lacks): Clause 44, Depreciation, CMA (one row per client+FY), SA 530 and Debtors snapshots (every save kept, newest first), Financial Statements (per taxonomy), GST reco runs (save, list, detail, delete). Same response shapes; ids like SQLite AUTOINCREMENT; `updated_at` in SQLite format.
- Registered in `src/lib/webApi/index.ts`.
- Reconciliation: Save Run and History shown on the website again (Google Drive button stays desktop-only).
- `bank-cma` opened on the website (its only server calls were CMA save/load).

## Verified
- `src/test/webApiAuditStorage.test.ts`: 4 tests. With 47-01: 9 web API tests pass.
- Browser (local web build, picker stubbed with the browser's private folder): Depreciation Save wrote `FinPulse Data/audit_depreciation_assets.json`, toast and "Saved" badge shown.
- Full Vitest: same 10 pre-existing failing files, none touch these files.

## Not done
- Reco Save/History, Clause 44, SA 530, Fin Statements, Bank CMA not clicked in the browser (covered by API tests only).
- Income Tax save (`/api/tax/*`) not ported. CMA Report (`/api/cma/generate`) stays desktop-only.
- Google Drive backup stays desktop-only.
