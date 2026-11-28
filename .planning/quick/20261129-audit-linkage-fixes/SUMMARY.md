---
status: complete
date: 2026-11-29
commits: [23d0903, 7fbca68, f187a2d, 2e8e234]
---

# Summary

All 8 findings fixed in web (finpulse-web) and desktop (src):

1. Closing on FY end: vouchers fetched to the current FY end, movement after the selected FY taken off Tally's (today's) closing. Shared fetch, Cash fetch, SA 520 group balances.
2. Fixed assets: walked LEDGERENTRY rows parsed (no TDL filter, filtered in JS), opening = closing - FY movement, closing at FY end, accumulated depreciation skipped by name, errors thrown to the screen.
3. SA 520: GP, current, debt-equity and debtor turnover computed for CY and PY (PY balances = closing minus CY movement); exact group match up the tree.
4. Debtors: days outstanding = amount-weighted age of open bills; no placeholder email/phone.
5. SA 530: one item per voucher (value = debit total or biggest line), seeded shuffle for random.
6. Forensic: $$IsSales/$$IsPurchase... base-type match, gaps per voucher type, Tally errors surface.
7. FY change clears fetched data (web: with module switch; desktop: FY only).
8. Unnumbered vouchers keyed by MasterID.

Verified: tsc (tsconfig.app.json, no errors in touched files; total 30 = HEAD), vitest (new auditLinkage 4 tests; suites fail only where HEAD fails), live Tally earlier for the regex/cash/closing evidence.
Not verified: live Tally run of the new code (Tally hung after a SVFROMDATE+SVTODATE ledger query and was down), browser UI (user asked not to open preview).

Live Tally re-check (after restart): Shubham EPC closing on 31-Mar-26 by the new method = 15,17,751.29 = Tally opening; 30-Jun-26 = 12,97,857.29. MasterID present on all 16,900 FY26-27 entries. Forensic Purchase now returns 715 vouchers (Purchase GST 683, URD PURCHASE 32; exact match gave 0), Journal 1,960 (incl. 203 JV/GST/EXP).
