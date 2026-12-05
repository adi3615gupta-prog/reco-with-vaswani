# Monthly Audit: shared data folder (desktop + website) — Design

Status: DRAFT, parked by owner for later. No code until approved and scheduled.

## Scope update (parked)
Owner asked to extend the shared-folder approach beyond Monthly Audit to all desktop suites and modules, excluding Returns Preparation (it does not run on the web).
- Inventory at the time of writing: 50 distinct SQLite tables created in desktop code (`CREATE TABLE IF NOT EXISTS`), across `server.js`, `server.cjs`, `audit_storage_routes.js`, `gemini_routes.js` and the GST, IMS, notices, TDS, CMA, audit and Tally modules.
- Returns Preparation tables (e.g. `returns_tracking_records`) are excluded from this plan.
- Auth/session tables (`sessions`, `network_users`) and `app_config`, `cache` need a separate decision before moving.
- Phasing for the full scope: one module per phase, each with its own tests and a website cross-check. To be planned in detail when scheduled.

## Intent
The desktop app and the website must open the **same Monthly Audit files** in the **same folder**. Option A chosen by owner: desktop moves Monthly Audit storage from SQLite to the shared folder. Scope: Monthly Audit only (8 tables). Statutory Audit and Income Tax are checked separately later.

## Goals
- One data folder holds `FinPulse Data/<table>.json` for the 8 Monthly Audit tables.
- Desktop and website read and write the same files; no export/import needed for normal use.
- Same table names, same natural keys (`BUNDLE_KEYS` in `finpulse-web/src/lib/webApi/bundle.ts`, mirrored in `monthly_audit_routes.js`).
- Existing bundle export/import stays, for backup and hand-over.

## Non-goals
- Other desktop suites (GST reco, IMS, GSTR, TDS, notices, etc.) stay on SQLite.
- Returns & Filing stays desktop-only.
- Cloud sync endpoints stay desktop-only (website answers 403).

## Approaches considered
1. **JSON files in shared folder (chosen).** Website already does this. Browser needs no server or WASM. Cost: whole-file rewrite per save; no cross-file transactions; needs a lock.
2. SQLite file in shared folder. Rejected: browser cannot open it without WASM; two apps on one SQLite file risk corruption.
3. Keep SQLite + manual bundle sync. Rejected by owner (must open same files).

## Design

### Storage adapter (desktop)
- New module `monthlyAuditStore.js`: `readTable(name)`, `writeTable(name, rows)`, same contract as website `Tables`.
- Writes go to `<name>.json.tmp`, then rename to `<name>.json` (atomic on the same drive).
- `monthly_audit_routes.js` routes use the adapter in place of `db.run/get/all`. Keys and upsert rules follow `BUNDLE_KEYS` (already fixed in the review pass).

### Shared folder location
- Desktop Settings gets one field: "Monthly Audit data folder". Points to the same folder the website uses (`<folder>/FinPulse Data/`).
- Default: current desktop data path until the user sets it.

### Lock (one writer at a time)
- File `FinPulse Data/.lock` holds `{ app, pid/session, since }`.
- Writer takes the lock before a write batch and releases after. If a fresh lock exists from the other app, show "Open in another FinPulse app — close it first" and do not write.
- Stale lock (older than 10 minutes, no heartbeat) can be taken over after a confirm prompt.
- Website: same rule, using a lock file via File System Access API.

### Migration (one time)
- On first run with the shared folder set: copy existing SQLite Monthly Audit rows into the JSON tables.
- SQLite file is left untouched as a backup. Migration is idempotent (keys upsert).

### Behaviour kept
- All 30 Monthly Audit routes keep their paths and responses; only storage changes.
- Excel and PDF exports unchanged.

## Risks
- Whole-table rewrite is slower for large tables (cash scans, voucher samples). Measure on a realistic file before accepting.
- A crash during a write batch can leave tables out of step. Mitigation: atomic rename per table; batch writes are ordered parent-first; re-import is idempotent.
- Lock bugs can block both apps. Mitigation: stale-lock takeover with confirm.

## Testing plan
- Adapter unit tests: atomic write, read after crash-simulated tmp file, key upsert.
- Route tests: each of the 30 routes runs against a temp folder (not SQLite).
- Cross-app test: a fixture written by the desktop adapter is read by the website `handleWebApi` and vice versa, same results.
- Lock tests: second writer refused; stale lock taken over only after confirm.
- Full suites: desktop and website, compared with the recorded baseline.

## Phases
1. Adapter + lock + tests (desktop, no route changes yet).
2. Port Monthly Audit routes to the adapter, test-first.
3. Settings field + one-time migration.
4. Cross-app verification with the same folder.

## Open questions for owner
- Confirm the lock rule (refuse while the other app holds it, with confirm to take over stale locks).
- Confirm the folder is chosen once in desktop Settings and the website uses the same folder via its existing picker.
