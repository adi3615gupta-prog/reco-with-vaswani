# Monthly Audit Report Redesign: Design

Status: APPROVED by the user on 2026-12-04. Next step: implementation plan.
Scope: Monthly Audit (Suite 08) PDF and Excel report

## Intent

A junior prepares the monthly audit. A senior reviews it. A partner releases it. The report is the document that moves through those three steps, so it has to show, at a glance, what is clear, what is open, and who signed off. Today the PDF is a long list of sections with dense tables and no summary. This redesign adds a clear front page, a one-glance check summary, a short plain-English line for every open query, and a sign-off trail.

## Goals

- Cover page with client, period, status, and the sign-off trail (Prepared by junior, Reviewed by senior, Released by partner, with dates).
- "Checks at a glance" page: one card per check (all 15 checks), with status, the key figure, and one crux line.
- Every open query appears in the detail section with a crux line of 1 to 2 lines: what the query is, the amount, and what to do.
- Light, corporate look: white and very light grey surfaces, navy text, status colours (green clear, amber open, red high risk).
- An attractive embedded font for headings and body, with numbers in tabular figures.
- Excel gets the same crux text, so the PDF and the Excel never disagree.

## Non-goals

- No change to any calculation, Tally scan, or reconciliation engine.
- No new checks or new data. Only the presentation changes.
- No web report page. The release document is the PDF.
- No AI-written text. Every crux line comes from fixed rules.

## Anti-goals

- No long paragraphs. A crux line that needs more than 2 lines is a bug.
- No hidden open High-risk queries. They always appear on the glance page.
- A released report must not show a check as Clear while it still has an open query.

## Constraints

- The PDF is built in the browser with jsPDF. Its built-in fonts are Helvetica, Times and Courier only. Any other font must be embedded as a TTF file.
- The font skill the user linked (sliday/google-fonts-skill) generates web CSS and Tailwind configs. It does not produce TTF files for jsPDF. So the TTF comes from the Google Fonts repository, and its licence is checked before embedding.
- Excel is built with SheetJS (existing code in `src/lib/monthlyAuditExcel.ts`).
- Existing data sources stay as they are: `expenseAnalysis`, `incomeAnalysis`, `salaryScan`, `queryRemarks`, `queryCleared`, the observations and pending points, and the TDS receivable recon.

## Approach (chosen: A)

A. Redesign both PDF and Excel from one shared content model. A single rules module builds the card list, the crux lines, and the sign-off block. The PDF and Excel builders only draw them.

Rejected:
- B. Excel summary sheet only. Too small; the partner would not get the document they asked for.
- C. Web report page printed to PDF. Two outputs to keep in sync, and the release file is still a PDF.

## Parts

### 1. Cover page
- Client name, GSTIN, period (month and FY), prepared date.
- Status badge from the audit status: Draft, Under Review, Released.
- Sign-off block: Prepared by (junior name, date), Reviewed by (senior name, date), Released by (partner name, date). Empty until each step is done.
- Summary counts: checks clear, checks open, open queries, open High-risk queries.

### 2. Checks at a glance
- One card per check, in the 3-column grid on A4 portrait (5 rows for 15 checks).
- Card contents: check number and name, status pill, key figure (for example open amount), and the crux line of its most important open item (or "All clear" when none).
- Status rule: Clear when no open query. Needs attention when only Medium or Low queries are open. Open High when any High query is open.
- Cards are the 15 Verification-tab checks (CHECK_DEFS). The 16 standard checklist items appear in the Section 10 detail. (My call)
- Status labels: DRAFT shows as Draft, SUBMITTED_FOR_REVIEW as Under Review, REVISION_REQUESTED as Sent back, APPROVED as Senior approved, RELEASED as Released. (My call)

### 3. Detail sections
- One section per check, in the same order as the glance page.
- Query table columns: No., What (crux line), Amount, Status, Reviewer remark.
- Rows keep the existing order of the query list (High first, then by amount).

### 4. Review trail
- Junior's notes per section, senior's review comments, and the partner's release note.
- Lists any open items that were not cleared before release.

### 5. Excel
- A new first sheet "Checks at a glance" with the same card data.
- Each existing sheet gets a crux column with the same text as the PDF.

## Crux line rules

One line, plain English, under about 120 characters. Built from a fixed template per query kind, using the data already in the query.

| Kind | Template |
|---|---|
| duplicate | Same ₹{amount} booked twice on {date} ({voucher A}, {voucher B}). Check and reverse one. |
| large-entry | Single receipt ₹{amount} is {share}% of {group}. Verify the bill. |
| year-end | ₹{amount} booked in the last 15 days of the year. Check the cut-off. |
| classification | {ledger} is under {group} but the name points elsewhere. Move the ledger. |
| debit-balance | {ledger} has a net debit of ₹{amount}. Check for a reversal. |
| credit-balance | {ledger} has a credit balance of ₹{amount}. Check the entries. |
| rcm-check | Rent bill {date} has no GST. Check RCM. |
| bank-charges | Bank charge ₹{amount} is high. Check the statement. |
| insurance-prepaid | ₹{amount} insurance may cover next year. Check prepaid. |
| depreciation-missing | Fixed asset ₹{amount} has no depreciation. Check the register. |
| possible-capex | ₹{amount} looks like a fixed asset expensed. Check the capital entry. |

The crux line always ends with the action to take. Long reasons stay in the Excel detail columns, not in the PDF line.

Length: target 90 characters. A card shows up to 2 lines; the detail table row may use up to 2 lines. (My call)

Template inputs (share %, group total, earlier voucher, late-period share) come from structured fields that the engines already compute for the reason text. The engine output gets these fields exposed. No new source data. (My call)

## Fonts and look (my calls, change if you prefer)

- Font: Inter (OFL licence, expected to allow embedding; to be verified) for headings and body. Helvetica is the fallback if the font file fails to load.
- Colours: navy #0F172A for headings, slate for body, green #059669 clear, amber #D97706 open, red #DC2626 open High.
- Page: A4 portrait, 14 mm margins, header with client name, footer with "Page x of y" and "Internal review: confidential".

## Verification

- Unit tests for the crux rules: each kind produces one line under 120 characters and ends with an action.
- Unit tests for the status rule: a check with an open High query shows Open High, never Clear.
- Generate a sample PDF and Excel from test data and check the cover, glance page, one detail page, and the Excel first sheet.

## Open questions for the user

Only these need your answer. The rest are marked "My call" above.

1. Release with open queries: DECIDED. Release is blocked while any High query is open. Medium and Low open queries do not block; they are labelled on the report. (Decision: block release. Scope of "High only" is my reading, to confirm.)
2. Statutory sections: DECIDED. Today's full sections (Schedule III P&L, ROC, TDS matrix, etc.) stay in the released PDF as an appendix after the review trail.
3. Review notes: DECIDED. The junior's note per section is stored, and the partner has a release note field. Both appear in the review trail, next to the senior's notes.
4. Font: DECIDED. Inter for headings and body.
5. Glance page: DECIDED. All 15 checks always, including clear ones.
