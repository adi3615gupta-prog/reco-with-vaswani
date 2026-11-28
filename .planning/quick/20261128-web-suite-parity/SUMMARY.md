---
status: complete
date: 2026-11-28
type: read-only audit
---
# Web suite parity audit (finpulse-web vs desktop software)

## Suites on the web build (WEB_ALLOWED_ROUTES = hub, reco, income-tax)
- Online: GST & TDS Reco (2B vs Books), Income Tax & Regime Engine.
- Desktop-only notice (checked in browser): tds-reco, returns, audit, monthly-audit, tally-xml, tally-direct, dashboard, notices, gst-notices, clause44, depreciation, bank-cma.

## Income Tax
- Web runs src/lib/incomeTaxEngine.ts in the browser; desktop runs src/server_lib/incomeTaxEngine.js via tax_routes.js.
- 4 sample cases (salary, senior + other income, business + capital gains, 12.75L salary): identical output apart from computedAt timestamps.
- Web hides 26AS PDF / AIS JSON import and saving (server-only). Desktop passes customSlabs from DB, but the compiled JS engine ignores the 4th argument, so no result difference.

## GST Reco
- Matching engine identical (reconciliation.ts, partyWise.ts, fileParser.ts: no diff).
- DIFFERENT file reading (website is older than software's 2026-11-26 change):
  - parseFile.ts / fileParser.worker.ts / asyncWorkerService.ts: website guesses the sheet by docType and skips Read-me sheets; software reads the 1st sheet (or the exact sheetName, strictSheet).
  - Index.tsx: website auto-reads purchase file "Sheet2" and 2B file "CDNR" as debit notes when no separate debit-note file is uploaded; software does not.
  - debitNoteDedupe.ts: website accepts optional invoiceNo (type-only).
- Web hides save-run / reco history (server-only).

## Follow-up (2026-11-28)
Synced: website file reading now matches the software. Remaining Index.tsx differences are web guards only.
