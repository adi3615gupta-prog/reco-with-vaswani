# Phase 48 — Tally snapshots in folders, linked to GST Reco (desktop)

Status: IN PROGRESS (Phase 1). Requested 2026-12-02. Decisions confirmed by the user.

## Confirmed decisions
- Root folder: the existing "Reco history" storage folder in Settings (`app_config.reco_history_path`, default `<userData>/reco_history`). No new setting.
- Layout: `<root>/<Company name>/<YYYY-MM-DD_HH-mm>/` with one Excel file per voucher type: `Purchase.xlsx`, `Journal.xlsx`, `Sales.xlsx`, `Payment.xlsx`, `Debit Note.xlsx`, `Credit Note.xlsx` (and any other type fetched, as `<Type>.xlsx`).
- Format: Excel only (the reco engine and Tally export already use Excel).
- Never overwrite: if a folder with the same minute exists, add `_2`, `_3` (golden rule: never delete or truncate data).
- Journal is loaded for both Input and Output; each engine uses only the GST rows of its side (confirmed by user).
- Reco selection: user picks the company folder, then one date-time folder (newest first). No automatic "latest".
- Desktop only for now; website later.

## Phase 1 — Save snapshot (this phase)
1a. `tally_snapshot_routes.js` (new): `POST /api/tally-snapshots/save`, behind `authenticateToken`.
    - Validates company name (sanitised), stamp format, file names (`*.xlsx`, safe characters, max 12 files).
    - Writes into the reco history root. Returns the folder path.
1b. `src/lib/tallySnapshot.ts` (new): builds one `.xlsx` per voucher type from fetched vouchers (same columns as the existing per-type export) and returns base64.
    - Fetch page (step 5): **Save snapshot** button after a successful fetch. Desktop only (hidden in the web build).
1c. Tests: path sanitising, stamp validation, collision suffix, workbook file names and contents.

## Phase 2 — Load a snapshot into reco (later)
- Books queue gets **Load from folder**: company → date-time folder → files added to the Books queue, type set from the file name.
- Input reco uses Purchase + Journal (GST side); Output reco uses Sales + Journal (GST side).

## Phase 3 — Journal rows by side (later)
- Journal rows are split by GST side inside the engine. Needs a rule confirmed with real Tally data before coding.

## Rules that apply
- GSD: small phases, atomic commits, verify with tsc and tests.
- ponytail: smallest complete change; reuse existing helpers.
- ui-ux-pro-max: for the Load-from-folder selector UI (phase 2).
- Restart Ollama and the dev/backend servers after each change.
