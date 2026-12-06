---
gsd_state_version: "1.0"
milestone: v2.9
milestone_name: "Architectural Decoupling, Inter-Module Isolation & Scoped Tally Session Management"
status: "Milestone v2.9 SHIPPED (2026-11-15): Phase 40 and Phase 41 complete, milestone closed. Next: define v2.10 via /gsd-new-milestone"
last_updated: "2026-12-03T12:00:00+05:30"
last_activity: 2026-11-15
last_activity_desc: "Completed /gsd-ui-review and resolved all 3 priority fixes on Phase 41 (Gstr2bDirectEntryTab.tsx): Added sticky table headers (sticky top-0 z-10) with 640px scroll container, responsive mobile selector stacking grid, and touch-friendly mobile pagination layout. Re-captured Playwright screenshots (desktop, mobile, tablet). 41-UI-REVIEW.md updated to 24/24. 0 TS errors, clean Vite production build."
progress:
  total_phases: 2
  completed_phases: 2
  total_plans: 4
  completed_plans: 4
  percent: 100
current_phase: 41
current_phase_name: "Suite 09 — GSTR-2B Direct Inward Entry to TallyPrime & Database Audit Ledger"
stopped_at: "Phase 41 Execution & Verification Complete"
---

# Project State

## Project Reference

See: `.planning/PROJECT.md`

**Core value:** Audit-grade, high-precision reconciliation, statutory tax computation, and native Excel-to-Tally XML automation that eliminates manual voucher punching, strictly guarantees zero external telemetry, and runs completely locally and securely.  
**Current focus:** None. Milestone v2.9 is closed (SHIPPED 2026-11-15). Next step: define Milestone v2.10.

## Current Position

Phase: Phase 41 (GSTR-2B Direct Inward Entry to TallyPrime & Database Audit Ledger) — COMPLETED
Plans: 41-01-PLAN.md (Wave 1) — EXECUTED & VERIFIED
Status: 100% Verified (Vitest 34/34 tests green, 0 TS errors, clean Vite production bundle generated).
Last activity: 2026-11-15 — Executed all 3 plans and passed ponytail quality review

## Accumulated Context

### Roadmap Evolution

- Milestone v2.2 completed: 28 phases covering GST 2B/PR reco, 1-login 12M autopilot, GSTR-3B auto-save, GST Notices, Schedule III, and Suite 08 Monthly Audit.
- Milestone v2.3 completed: Executive White Landing Page transformation, Maker-Checker Firebase review, unified SQLite persistence, and security/SSRF remediation.
- Milestone v2.4 completed: Suite 09 — Excel to Tally XML Enterprise Suite (361/361 tests green).
- Milestone v2.5 completed: Phase 36 — Bulletproof GSTR-2B Inward ITC Autopilot (1-login 12M loop, async job streaming, strict period cancel isolation, zero data loss golden rule, 0 TS errors, clean build).
- Milestone v2.6 completed: Phase 37 — Enterprise Deep Audit Remediation & Full-Stack Hardening.
- Milestone v2.8 completed: Phase 39 — A-to-Z GST & VAT Notices & Orders Enterprise Suite.
- Milestone v2.9 SHIPPED 2026-11-15: Phase 40 — Comprehensive Inter-Module Decoupling, Standalone Self-Sufficiency & Scoped Tally Session Management; Phase 41 — Suite 09 GSTR-2B Direct Inward Entry to TallyPrime & Database Audit Ledger.

## Quick Tasks Completed

| Task | Date | Status | Notes |
|---|---|---|---|
| 20261129-audit-linkage-fixes | 2026-11-29 | complete (tests + live Tally: FY-end closing matches Tally, Purchase GST/URD and JV/GST/EXP now fetched) | Statutory Audit: FY-end closing (Tally ignores SVTODATE), Fixed assets additions/opening, SA 520 real ratios + exact groups, real days outstanding, SA 530 voucher population, Forensic custom types, FY change clears data. Web + desktop. |
| 20261127-notices-pending-fixes | 2026-11-27 | complete (tests, browser check) | APL-01 pre-fill, order-own reference, inferred-amount warning, deadline label, filtered chips, client GSTIN label, same-order guard, zero-merge Excel helper, analysis engine order markers. Commits and finpulse-web sync pending user decision. |
| 20261128-web-suite-parity | 2026-11-28 | complete (read-only audit, browser check, engine run) | Web: only GST Reco + Income Tax online. Income Tax output identical to desktop. Reco matching identical, but website file reading is older (sheet guessing, Sheet2/CDNR auto debit notes). Synced 2026-11-28: website now reads files like the software (parseFile, worker, asyncWorkerService, Index Sheet2/CDNR removed). |
| 20261128-tally-bridge-extension | 2026-11-28 | complete (prototype; real Tally via test relay) | Chrome extension finpulse-web/tally-bridge-extension; website Tally Direct Import + Ledger Import use it. Extension not yet loaded in real Chrome or published to Chrome Web Store. |
| 20261128-web-open-7-modules | 2026-11-28 | complete (browser check) | Web: audit, clause44, depreciation, fin-statements, tracker, gstin-scan, voucher-reclass opened. safeApiFetch answers 503 "desktop app only" on web. Monthly audit inside Audit shows desktop notice. Phase 47 planned (local folder storage). |
| 20261129-web-landing-services | 2026-11-29 | built, tests green (6/6), uncommitted additions: stats count-up, hero word reveal, steps highlight, blank clients/testimonials frames, GST estimate + Income Tax/Company teasers, hero product preview + soft gradient, Why FinPulse section, full layout redesign (navy hero and footer, overlapping stats, alternating section bands; tests 6/6) | Web landing rewritten: FinPulse Consulting services (14), SaaS section, pricing (Contact for price), testimonials (hidden until filled), 3 blog drafts, FAQ, Resend enquiry form (functions/api/contact.js), dark mode, mobile WhatsApp/Call bar, terms.html. Build blocked by unrelated AuditModule.tsx regex bug. |
| 47-01 web folder storage + Monthly Audit | 2026-11-28 | complete (5 tests, browser check with stubbed picker) | Website saves Monthly Audit to a user-chosen folder (FinPulse Data/*.json), same API shapes as monthly_audit_routes.js. Wave 2 (other audit save/load) pending. |
| 47-02 web audit storage (wave 2) | 2026-11-28 | complete (4 tests, browser Depreciation save) | Clause 44, Depreciation, CMA, SA 530, Debtors, Fin Statements, Reco runs save/load to the data folder. Reco Save/History back on web; bank-cma opened. Income Tax save not ported. |
| 45-01 TDS on the website | 2026-11-28 | complete (parity test sqlite3 vs sql.js, browser reset wrote tds.sqlite) | Website runs the desktop tds_routes.js unchanged over sql.js; DB in data folder. New dependency sql.js. Local snapshots desktop-only. Full UI flow not clicked through. |
| 20261129-web-gaps | 2026-11-29 | complete (tests, browser CMA run, landing check) | TDS snapshots in tds.sqlite; CMA Report via Pyodide running cma_generator.py; OPFS fallback for Firefox/Safari; extension zip + store listing + privacy page; landing text updated. Store publish and real folder dialog test left to user. |
| 20261129-stale-chunk-reload | 2026-11-29 | complete (browser: hid a chunk after load) | After a new deploy, open tabs asked for old chunk names (404) and showed "View Interrupted". main.tsx reloads once on vite:preloadError (30 s guard, no loop); "Retry Module" reloads for module-load errors. |
| 20261129-stuck-loading-toast | 2026-11-29 | complete (browser: real Tally sync via test relay) | "Processing FIFO calculations..." stayed after Debtors & creditors sync. Sync now uses one toast id (each step updates it, ends as success/error); same fix for Creditor Finalisation, Reco Drive upload, TDS save. |
| 20261129-stuck-loading-toast-desktop | 2026-11-29 | complete (typecheck + desktop build) | Same one-toast-id fix applied to the desktop software (root src): Debtors & creditors sync, Creditor Finalisation, Reco Drive upload, TDS save. Not run in the desktop app. |
| 20261129-audit-modules-independent | 2026-11-29 | complete (typecheck + web build; user tests in browser) | Website Statutory Audit: switching sub-module clears Tally connection and fetched data, so each module (Debtors, Cash, SA 520, SA 530, Direct expenses, Forensic, Fixed assets) connects and fetches on its own. All already had Connect + Fetch buttons. Desktop not changed. |
| 20261203-monthly-audit-hardening | 2026-12-03 | tests green (monthly backend, queue, transaction, ownership, sign-off, TDS, sales reco); tsc: no new errors; visual check not done | Monthly Audit: 3.1 loads the saved sales reco; 3.3 TDS: blank template, 192 out of Sec 40(a)(ia), rate and threshold warnings, loads saved TDS reco; server-side senior-only sign-off and reviewer from token; one transactional working-paper save; per-module write queue; no cross-audit row overwrite; cloud approval retry; step navigation in header (phase 1). Pushed: d2c3070, 3045dfd, 2f26921. Uncommitted: review fixes, ownership tests, phase 1 UI. |
| suite01-reco-fixes | 2026-12-06 | complete on branch fix/suite01-reco (not merged; visual check not done) | Suite 01 GST reco: journal/register duplicate bills removed (Duplicate Removed tab); name-only vendor matches kept out of Perfect Match (Review Needed tab); prefix match needs exact tax and FY-only leftover; tier-wise matching so row order does not decide; 15-day window for blank-invoice matches; strictness buttons wired (medium default no longer runs value+date); Under Review / Wrong GSTIN / Prior-FY ITC cards. Plan: docs/superpowers/plans/2026-12-06-suite01-reco-fixes.md. Tests 1099 pass, tsc 0 errors. |
| suite01-q3-prior-fy-list | 2026-12-06 | complete on branch fix/suite01-reco (tests, tsc; visual check not done) | Per-invoice prior-FY ITC list with Section 16(4) deadline (outer limit 30 Nov of next FY; filing-date rule not tracked; CA to verify). Expired rows red, claimable green. Plan answer Q3 + follow-up. |
