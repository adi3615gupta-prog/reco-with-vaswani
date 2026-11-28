---
type: quick
slug: audit-linkage-fixes
date: 2026-11-29
---

# Statutory Audit data-linkage fixes (web first, then desktop)

Findings from the 2026-11-29 audit of the 7 Statutory Audit modules, all fixed with the smallest change (ponytail):

1. Ledger closing ignores the selected FY: send SVFROMDATE + SVTODATE so Tally returns the balance on the FY end.
2. Fixed assets: additions never parsed (walked collection returns LEDGERENTRY, code looked for VOUCHER); FA balances not tied to FY; accumulated depreciation counted as an asset.
3. SA 520: hardcoded GP and prior-year ratios; "Direct" group text match also pulls "Indirect" groups.
4. Debtors: fake DSO/DPO (85/45/22 by risk) and placeholder email/phone.
5. SA 530: population counts ledger lines, not vouchers; both sides sampled; "random" is a fixed formula.
6. Forensic: exact voucher type match misses custom types (Purchase GST, JV/GST/EXP); Tally errors shown as "complete" with 0 rows.
7. FY change after sync keeps the old FY's data; SA 520 chart does not recompute.
8. Direct expenses: vouchers without number merged under one key.

Verify: tsc, vitest (compare with HEAD), live Tally queries via curl. No browser preview unless the user asks.
