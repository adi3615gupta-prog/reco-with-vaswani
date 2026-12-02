# Phase 49 — Link Inward 2B Autopilot data to the reco Government Portal box (desktop)

Status: PLANNED. Requested 2026-12-02. Waiting for decisions below before build.

## Goal
In the GST & TDS Reco page (Input mode), the **Government Portal** box gets a "Load from 2B Autopilot" picker,
the same pattern as "Load from saved snapshot" in the Internal Books box:
Client → Financial year → Load → files go into the Portal queue with the right roles (B2B = primary, CDNR = Portal Adjustments).

## What we found (evidence)
- The 2B Autopilot stores its data in the database, not in a stable folder:
  - `gstr2b_batches`: 76 period batches for 5 clients. `excel_path` points to `C:\Users\PC-10\Downloads\GSTR2B_SectionWiseSummary_Amendment_*.xlsx`,
    and many batches share the same file. Downloads files can be moved or overwritten, so files are not a safe source.
  - `gstr2b_invoices`: 10,306 invoices (B2B 10,026, B2BA 3, CDNR 277) with GSTIN, period, supplier, invoice no, date, taxable value, IGST/CGST/SGST, note type.
- CDNR rows: `inv_typ` = Credit Note (38), Debit Note (9), **Regular (230)** (needs a decision, see Q3).
- No 2B Excel files were found in `gst_returns_data`.

## Decisions to confirm
1. **Source**: read from the database (`gstr2b_invoices`), not from the Downloads Excel files. (Recommended.)
2. **Scope of a load**: whole financial year for one client (recommended), or a month range.
3. **CDNR rows with inv_typ = "Regular"** (230 rows): how should the sign be decided? Options: (a) use the amount/note number pattern, (b) treat as Credit, (c) ask per row.
4. **B2BA** (3 amendment rows): include in B2B (recommended) or skip.

## Phase 49.1 — Server read route (desktop)
- `GET /api/gstr2b/clients`: GSTINs that have batches, with client name if known (clients table).
- `GET /api/gstr2b/workbook?gstin=&fy=`: builds a 2B-shaped workbook from `gstr2b_invoices`:
  - sheet `B2B` (B2B + B2BA): same headers the reco mapper already detects (Trade/Legal name, GSTIN of supplier, Invoice No, Invoice Date, Taxable Value, IGST, CGST, SGST, Period, POS, Reverse Charge).
  - sheet `CDNR` (CDNR rows): same headers plus `Note Type` (Credit / Debit, from `inv_typ`, decision Q3).
  - Returns base64 xlsx. Validates GSTIN and FY.
- Tests: GSTIN/FY validation; row counts per section; note type mapping.

## Phase 49.2 — Picker in the Government Portal box (UI)
- New `GstrBatchPicker` (same look as `SnapshotPicker`): Client → FY → **Load**.
- Load: fetch the workbook → `splitPortalWorkbook` (already built: B2B → primary, CDNR → debit_note) → Portal queue.
- Input mode only. Output mode keeps the current upload.
- Shows the client's GSTIN and the number of B2B / CDNR rows loaded.
- Use ui-ux-pro-max for the picker layout and states (empty, loading, error).

## Phase 49.3 — Checks
- If the Internal Books client GSTIN differs from the 2B client GSTIN, show a warning before processing.
- Tests + typecheck; restart backend and dev server.

## Rules that apply
- GSD: small phases, atomic commits, verify with tsc and tests.
- ponytail: reuse `splitPortalWorkbook`, the Note Type mapping and the CDNR sign rule; no new engine.
- Golden rule: read only; never change `gstr2b_*` tables from this feature.
- Restart Ollama and the backend/dev servers after each change.

## Related open items (not this phase)
- Internal Books picker shows "No saved clients yet" because `Books Data` is empty; the old snapshot is in `reco_history\DYP INFRAPROJECTS PVT.LTD\...`.
- Many 2B batches point to one Downloads file; recommend fixing autopilot save paths in a separate phase.
