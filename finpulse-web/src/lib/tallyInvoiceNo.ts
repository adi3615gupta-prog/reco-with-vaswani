/**
 * Tally's Reference (Voucher Ref. No.) is not always a supplier invoice number.
 * When the same reference is used on several vouchers of one party, it is a shared
 * or placeholder value, so the voucher number is the better invoice number.
 */

interface InvoiceFields {
  partyName: string;
  voucherNumber: string;
  invoiceNo: string;
}

const refKey = (v: InvoiceFields) =>
  `${v.partyName.replace(/\s+/g, ' ').trim().toUpperCase()}|${v.invoiceNo.trim().toUpperCase()}`;

export function resolveInvoiceNumbers<T extends InvoiceFields>(vouchers: T[]): T[] {
  const voucherNumbersByRef = new Map<string, Set<string>>();
  for (const v of vouchers) {
    const key = refKey(v);
    const set = voucherNumbersByRef.get(key) ?? new Set<string>();
    set.add(v.voucherNumber);
    voucherNumbersByRef.set(key, set);
  }

  return vouchers.map(v => {
    const sharedAcrossVouchers = (voucherNumbersByRef.get(refKey(v))?.size ?? 0) > 1;
    return sharedAcrossVouchers && v.invoiceNo !== v.voucherNumber
      ? { ...v, invoiceNo: v.voucherNumber }
      : v;
  });
}
