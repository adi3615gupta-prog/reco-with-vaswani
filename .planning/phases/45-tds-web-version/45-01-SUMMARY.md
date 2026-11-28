---
phase: 45
plan: 01
status: complete
date: 2026-11-28
---
# 45-01: TDS Reconciliation on the website (WEB-06)

## Approach
No rewrite. The website runs the desktop's own `tds_routes.js` in the browser:
- `src/lib/webApi/sqliteRoutes.ts`: sql.js (SQLite as WebAssembly, new dependency `sql.js` 1.17, MIT) behind a node-`sqlite3`-style adapter (run/get/all/prepare/serialize, `this.changes`/`lastID`), a recording fake Express `app`, route matching and handler calls.
- `src/lib/webApi/tds.ts`: loads `FinPulse Data/tds.sqlite` from the user's data folder, sets up `tds_routes.js`, answers `/api/tds/*`, writes the database back after each change. Before any change it gets the folder and opens its saved database, so an existing `tds.sqlite` is never replaced by an empty one.
- `src/lib/webApi/nodeShims.ts` + `vite.config.ts` alias: `fs`/`os`/`path`/`crypto` stubs (`randomUUID` via the browser). Applied to every build: the desktop renderer also bundles this code (never runs it) and no renderer code imports these modules.
- `tds-reco` added to `WEB_ALLOWED_ROUTES`. Desktop server unchanged: one TDS logic for both.

## Verified
- `src/test/webTdsParity.test.ts`: same 13-request script (rules, extract-ledgers, ledger and group mappings, group tree, PANs, parties, reconcile, remove-unmapped) on node sqlite3 and on the sql.js adapter; identical answers apart from ids/timestamps; reconcile returns real results.
- Browser (local web build): TDS page opens, wasm loads, no new console errors; Full Reset (empty test data, picker stubbed with the browser's private folder) wrote a valid `SQLite format 3` file.
- Desktop and web `vite build` both pass. Full Vitest: same 10 pre-existing failing files.

## Not done
- Full TDS flow (fetch from Tally through the extension, 26Q upload, review, reconcile) not clicked through in the browser.
- TDS local snapshots (`/api/tds/local-snapshots`) stay desktop-only (they use the PC's file system).
- sql.js wasm (~650 KB) loads only when TDS is opened.
