/**
 * Sign rule for GSTR-2B portal adjustments (CDNR).
 * The sheet lists both Credit and Debit notes with positive amounts.
 * Default (flip ON): a sheet Credit note is treated as a Debit note (minus),
 * and a sheet Debit note is treated as a Credit note (plus).
 * With flip OFF the sheet's own type is used: Debit = minus, Credit = plus.
 */

/** Returns -1 (minus) or 1 (plus) for a CDNR row. Unknown or blank note types count as Debit in the sheet. */
export function noteSign(sheetNoteType: string | null | undefined, flipCreditDebit: boolean): 1 | -1 {
  const sheetIsCredit = String(sheetNoteType ?? '').trim().toLowerCase().startsWith('cred');
  const treatedAsDebit = flipCreditDebit ? sheetIsCredit : !sheetIsCredit;
  return treatedAsDebit ? -1 : 1;
}

/**
 * True when a GSTR-1 outward CDNR row is a Debit note (adds to Table 3.1 sales).
 * A blank or unknown type counts as a Credit note (reduces sales), so legacy rows keep their old treatment.
 */
export function isOutwardDebitNote(invType: string | null | undefined): boolean {
  return /debit/i.test(String(invType ?? ''));
}

/** Applies the sign to every amount column of a note record. */
export function applyNoteSign<T extends { taxableValue?: number; igst?: number; cgst?: number; sgst?: number; invoiceValue?: number }>(
  record: T,
  sign: 1 | -1
): T {
  const s = (v: number | undefined) => {
    const x = (v ?? 0) * sign;
    return x === 0 ? 0 : x; // avoid -0
  };
  return {
    ...record,
    taxableValue: s(record.taxableValue),
    igst: s(record.igst),
    cgst: s(record.cgst),
    sgst: s(record.sgst),
    invoiceValue: s(record.invoiceValue),
  };
}
