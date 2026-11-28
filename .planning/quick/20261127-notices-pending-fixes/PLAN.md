# Quick task: Notices & Orders pending fixes (2026-11-27)

Scope: GST Notices workbench, classifier and deadline label.

1. APL-01 amount table pre-filled from extracted tax/interest/penalty (equal CGST/SGST split).
2. DRC-07 reference = the order's own number (Order Reference No, or "Order No" for narrative orders).
3. Stale record ZD271022025452Y re-classified by re-upload of its DRC-07 PDF (no delete).
4. Inferred amounts flagged in step 1; extraction checked against the real PDF text.
5. "NaNd Left" replaced by "No valid deadline" for invalid due dates.
6. Step-2 insert chips filtered by section, form, year and notice text.
7. Client switcher shows GSTIN next to the name.
8. finpulse-web copy: NOT synced (deferred; copy would overwrite diverged files).

Commits: none made. Changes are left in the working tree for review.
