/**
 * 3.11 party activity: FY vouchers per debtor/creditor, FIFO open bills, the vouchers
 * kept for bill matching, and creditor balances written off to P&L (with the GST to reverse).
 * Same FIFO rule as the Statutory workbench (computeFifoAgeing).
 */
import type { LedgerVoucherEntry } from './tallyApi';
import { computeFifoAgeing, type TallyVoucherEntry } from './auditEngine';
import type { PartyLedgerRow, PartyBill, PartyVoucher, PartyLedgerContext, WriteOff } from './partyLedgerScan';

const up = (s: string) => String(s || '').trim().toUpperCase();
const keyOf = (e: LedgerVoucherEntry) => `${e.date}|${e.voucherType}|${e.voucherNumber}`;
const NON_SALES_TYPES = new Set(['payment', 'receipt', 'contra']);

/**
 * GST share of this creditor's FY purchases: GST ledgers (debit side) over the gross credited to the creditor,
 * counting only purchase vouchers that carry GST. null when no GST split is in the vouchers.
 */
export function gstShareOfPurchases(own: LedgerVoucherEntry[], ctx: PartyLedgerContext): number | null {
  const vouchers = new Map<string, { gross: number; gst: number }>();
  own.forEach(e => {
    const credit = Number(e.credit) || 0;
    if (credit <= 0 || !e.voucherLedgers?.length) return;
    const k = keyOf(e);
    if (vouchers.has(k)) return;
    const gst = e.voucherLedgers
      .filter(l => ctx.taxLedgers.has(up(l.ledgerName)) && l.signedAmount > 0)
      .reduce((s, l) => s + l.signedAmount, 0);
    vouchers.set(k, { gross: credit, gst });
  });
  let gross = 0;
  let gst = 0;
  vouchers.forEach(v => {
    if (v.gst > 0) {
      gross += v.gross;
      gst += v.gst;
    }
  });
  return gross > 0 && gst > 0 ? gst / gross : null;
}

/**
 * Creditor debited against an income ledger with no bank or cash line in the voucher: a write-off.
 * Payments with a discount are excluded because they carry a bank line.
 */
export function writeOffsOf(own: LedgerVoucherEntry[], gstShare: number | null, ctx: PartyLedgerContext): WriteOff[] {
  const found = new Map<string, WriteOff>();
  own.forEach(e => {
    const debit = Number(e.debit) || 0;
    if (debit <= 0 || !e.voucherLedgers?.length) return;
    if (NON_SALES_TYPES.has(String(e.voucherType || '').trim().toLowerCase())) return;
    const lines = e.voucherLedgers;
    if (lines.some(l => ctx.cashBankLedgers.has(up(l.ledgerName)))) return;
    const income = lines.find(l => ctx.incomeLedgers.has(up(l.ledgerName)) && l.signedAmount < 0);
    if (!income) return;
    const k = keyOf(e);
    if (found.has(k)) return;
    const amount = Math.round(debit);
    found.set(k, {
      date: e.date,
      voucherType: e.voucherType,
      voucherNumber: e.voucherNumber,
      amount,
      incomeLedger: income.ledgerName,
      gstToReverse: gstShare === null ? null : Math.round(amount * gstShare)
    });
  });
  return Array.from(found.values()).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * `entries` are the vouchers up to the as-on date (bills, payments). `writeOffEntries` are the whole-FY vouchers,
 * so a year-end write-off dated after the as-on date is still found. Defaults to `entries`.
 */
export function partyActivity(
  rows: PartyLedgerRow[],
  entries: LedgerVoucherEntry[],
  fromDate: string,
  ctx: PartyLedgerContext = { incomeLedgers: new Set(), cashBankLedgers: new Set(), taxLedgers: new Set() },
  writeOffEntries: LedgerVoucherEntry[] = entries
): PartyLedgerRow[] {
  const byName = new Map<string, PartyVoucher[]>();
  entries.forEach(e => {
    const key = up(e.ledgerName);
    const dr = Number(e.debit) || 0;
    const cr = Number(e.credit) || 0;
    const amount = dr > 0 ? dr : cr;
    if (!key || !amount) return;
    const list = byName.get(key) || [];
    list.push({ date: e.date, voucherType: e.voucherType, voucherNumber: e.voucherNumber, amount, isDebit: dr > 0 });
    byName.set(key, list);
  });
  const woByName = new Map<string, LedgerVoucherEntry[]>();
  writeOffEntries.forEach(e => {
    const key = up(e.ledgerName);
    if (!key) return;
    const own = woByName.get(key) || [];
    own.push(e);
    woByName.set(key, own);
  });

  return rows.map(row => {
    const vouchers = (byName.get(up(row.name)) || []).sort((a, b) => a.date.localeCompare(b.date));
    const isDebtor = row.group === 'Sundry Debtors';
    // closingBalance is Dr-positive and already as on the as-on date; back out the FY movement to get the FY-start balance
    const netDr = vouchers.reduce((s, v) => s + (v.isDebit ? v.amount : -v.amount), 0);
    const openingDr = row.closingBalance - netDr;

    const all: TallyVoucherEntry[] = [];
    if (Math.abs(openingDr) > 0.01) {
      all.push({ date: fromDate, voucherType: 'Opening Balance', voucherNumber: 'Opening Bal', amount: Math.abs(openingDr), isDebit: openingDr > 0 });
    }
    vouchers.forEach(v => all.push({ date: v.date, voucherType: v.voucherType, voucherNumber: v.voucherNumber, amount: v.amount, isDebit: v.isDebit }));

    const fifo = computeFifoAgeing(all, isDebtor);
    const bills: PartyBill[] = fifo.openInvoices.map(b => ({
      refNo: b.voucherNumber,
      date: b.date,
      amount: Math.round(b.remaining)
    }));
    // Advance left after every bill is cleared: the latest payments (receipts for debtors) are the ones with no bill
    const advance = fifo.isAdvancePending ? -fifo.netBalance : 0;
    const payments = vouchers.filter(v => v.isDebit !== isDebtor);
    const unbookedPayments: PartyVoucher[] = [];
    let left = advance;
    for (let i = payments.length - 1; i >= 0 && left > 0.5; i--) {
      const take = Math.min(payments[i].amount, left);
      unbookedPayments.push({ ...payments[i], amount: Math.round(take) });
      left -= take;
    }

    const own = woByName.get(up(row.name)) || [];
    const writeOffs = isDebtor ? [] : writeOffsOf(own, gstShareOfPurchases(own, ctx), ctx);

    return {
      ...row,
      bills,
      periodTxCount: vouchers.length,
      vouchers,
      unbookedAdvance: Math.round(advance),
      unbookedPayments,
      writeOffs
    };
  });
}
