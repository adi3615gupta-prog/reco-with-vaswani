/**
 * Debtors and creditors from Tally for 3.11: every ledger under "Sundry Debtors" or
 * "Sundry Creditors", sub-groups included. Balances are Tally signed closing balances
 * (Dr positive, Cr negative).
 */

import type { LedgerVoucherEntry } from './tallyApi';

export type PartyGroup = 'Sundry Debtors' | 'Sundry Creditors';

export interface PartyQuery {
  category: string;
  severity: string;
  text: string;
}

export interface PartyLedgerRow {
  name: string;
  group: PartyGroup;
  parent: string;
  gstin: string;
  closingBalance: number; // Dr positive, Cr negative
  abnormal: boolean;
  abnormalReason: string;
  remarks?: string;
  queries?: PartyQuery[]; // from the Statutory finalisation scrutiny over the full FY
  bills?: PartyBill[]; // open bills, FIFO-aged over the FY
  periodTxCount?: number; // vouchers posted this FY up to the as-on date
  vouchers?: PartyVoucher[]; // FY vouchers, used for matching payments to bills
  unbookedAdvance?: number; // amount paid/received with no bill booked against it
  unbookedPayments?: PartyVoucher[]; // latest payments making up unbookedAdvance
  tdsIssues?: TdsIssue[]; // TDS problems from the saved TDS reco for this party
  writeOffs?: WriteOff[]; // creditor balances written off to a P&L income ledger this FY
}

/** A creditor balance written off to income (Dr creditor, Cr income ledger, no bank in the voucher). */
export interface WriteOff {
  date: string;
  voucherType: string;
  voucherNumber: string;
  amount: number;
  incomeLedger: string;
  gstToReverse: number | null; // ESTIMATE: amount x GST share of this creditor's FY purchases; null when no GST split found
}

/** Ledger sets (UPPER-case names) that the write-off check needs from the Tally metadata. */
export interface PartyLedgerContext {
  incomeLedgers: Set<string>; // under Direct Incomes / Indirect Incomes
  cashBankLedgers: Set<string>; // under Bank Accounts / Cash-in-Hand
  taxLedgers: Set<string>; // GST ledgers
}

export const WRITE_OFF_REASON = 'Creditor written off to P&L';

export interface TdsIssue {
  kind: 'Missing in Books' | 'Short Deducted';
  section: string;
  amount: number; // Missing in Books: TDS per 26Q/TRACES; Short Deducted: shortfall
}

export interface PartyBill {
  refNo: string;
  date: string;
  amount: number;
}

export interface PartyVoucher {
  date: string;
  voucherType: string;
  voucherNumber: string;
  amount: number;
  isDebit: boolean;
}

/** Non-zero balances below this are listed under "Small balances". */
export const SMALL_BALANCE_LIMIT = 10000;

export function isSmallBalance(row: PartyLedgerRow): boolean {
  return row.closingBalance !== 0 && Math.abs(row.closingBalance) < SMALL_BALANCE_LIMIT;
}

export const OPENING_ONLY_REASON = 'Opening balance only, no transaction this FY';

/** A non-zero balance carried from the opening, with no voucher posted this FY: a red flag. */
export function isOpeningOnly(row: PartyLedgerRow): boolean {
  return row.periodTxCount === 0 && row.closingBalance !== 0;
}

/** Flags shown in the Flag column: wrong-side balance and opening-only balance. */
export function flagReasons(row: PartyLedgerRow): string[] {
  const out: string[] = [];
  if (row.abnormal) out.push(row.abnormalReason);
  if ((row.writeOffs || []).length > 0) out.push(WRITE_OFF_REASON);
  if (isOpeningOnly(row)) out.push(OPENING_ONLY_REASON);
  return out;
}

/** Why a party needs booking or a decision: wrong-side balance, TDS problems, or opening balance with no activity. */
export function bookingReasons(row: PartyLedgerRow): string[] {
  const out: string[] = [];
  if (row.abnormal) {
    out.push(row.group === 'Sundry Debtors' ? 'Advance received, sale bill not booked' : 'Advance paid, purchase bill not booked');
  }
  if (row.group === 'Sundry Creditors') {
    (row.tdsIssues || []).forEach(t => {
      out.push(t.kind === 'Missing in Books' ? 'TDS deducted, not booked in books' : 'TDS short deducted');
    });
  }
  if ((row.writeOffs || []).length > 0) out.push(WRITE_OFF_REASON);
  if (isOpeningOnly(row)) out.push(OPENING_ONLY_REASON);
  return out;
}

/** PAN sits in characters 3–12 of a 15-character GSTIN; empty when there is no usable GSTIN. */
export function panFromGstin(gstin: string): string {
  const g = String(gstin || '').trim().toUpperCase();
  return g.length === 15 ? g.substring(2, 12) : '';
}

export interface TdsResultLike {
  partyName?: string;
  partyPan?: string;
  nameIn26Q?: string;
  nameInBooks?: string;
  section?: string;
  status?: string;
  tracesTds?: number;
  booksActualTds?: number;
  booksRequiredTds?: number;
  tdsVariance?: number;
}

/**
 * Marks creditors that have a TDS problem in the saved TDS reco: 'Missing in Books'
 * (deducted, not booked) or 'Short Deducted'. Matched by PAN first, then by party name.
 * Debtors are not matched.
 */
export function attachTdsNotBooked(
  rows: PartyLedgerRow[],
  results: TdsResultLike[]
): { rows: PartyLedgerRow[]; matched: number; unmatched: string[] } {
  const relevant = results.filter(r => r.status === 'Missing in Books' || r.status === 'Short Deducted');
  const matchedSet = new Set<TdsResultLike>();
  const out = rows.map(row => {
    if (row.group !== 'Sundry Creditors') return { ...row, tdsIssues: undefined };
    const pan = panFromGstin(row.gstin);
    let hits = pan ? relevant.filter(r => String(r.partyPan || '').trim().toUpperCase() === pan) : [];
    if (hits.length === 0) {
      const nm = row.name.trim().toUpperCase();
      hits = relevant.filter(r => [r.partyName, r.nameIn26Q, r.nameInBooks].some(n => String(n || '').trim().toUpperCase() === nm));
    }
    hits.forEach(h => matchedSet.add(h));
    const issues: TdsIssue[] = hits.map(h => ({
      kind: h.status === 'Missing in Books' ? 'Missing in Books' : 'Short Deducted',
      section: String(h.section || ''),
      amount: h.status === 'Missing in Books' ? Number(h.tracesTds) || 0 : Math.abs(Number(h.tdsVariance) || 0)
    }));
    return { ...row, tdsIssues: issues.length > 0 ? issues : undefined };
  });
  const unmatched = Array.from(new Set(
    relevant
      .filter(r => !matchedSet.has(r))
      .map(r => r.partyName || r.nameIn26Q || r.nameInBooks || r.partyPan || 'Unnamed')
  ));
  return { rows: out, matched: matchedSet.size, unmatched };
}

export interface TdsIssueRow {
  partyName: string;
  nameIn26Q: string;
  nameInBooks: string;
  partyPan: string;
  section: string;
  status: 'Missing in Books' | 'Short Deducted';
  tracesTds: number;
  booksActualTds: number;
  requiredTds: number; // correct TDS on the books (required)
  tdsVariance: number;
}

/** The TDS problems in a saved reco ('Missing in Books' and 'Short Deducted'), as listed in 3.11. */
export function tdsIssueRows(results: TdsResultLike[]): TdsIssueRow[] {
  return results
    .filter(r => r.status === 'Missing in Books' || r.status === 'Short Deducted')
    .map(r => ({
      partyName: String(r.partyName || ''),
      nameIn26Q: String(r.nameIn26Q || ''),
      nameInBooks: String(r.nameInBooks || ''),
      partyPan: String(r.partyPan || ''),
      section: String(r.section || ''),
      status: r.status === 'Missing in Books' ? 'Missing in Books' : 'Short Deducted',
      tracesTds: Number(r.tracesTds) || 0,
      booksActualTds: Number(r.booksActualTds) || 0,
      requiredTds: Number(r.booksRequiredTds) || 0,
      tdsVariance: Number(r.tdsVariance) || 0
    }));
}

/**
 * TDS still to book in Tally. For 'Missing in Books' nothing is booked yet, so the whole 26Q TDS is pending;
 * for 'Short Deducted' it is Required − Books TDS.
 */
export function bookingPendingOf(i: Pick<TdsIssueRow, 'status' | 'requiredTds' | 'booksActualTds' | 'tracesTds'>): number {
  return i.status === 'Missing in Books' ? i.tracesTds : i.requiredTds - i.booksActualTds;
}

export interface TdsRunRef {
  id: string;
  companyName?: string;
  createdAt?: string;
}

/**
 * Saved TDS recos for the FY, split into this client's (latest first) and other clients'
 * (grouped by company name, latest first inside each company).
 */
export function splitTdsRunsByClient<T extends TdsRunRef>(
  runs: T[],
  legalName?: string,
  tallyName?: string
): { clientRuns: T[]; otherRuns: T[] } {
  const legal = String(legalName || '').trim().toLowerCase();
  const tally = String(tallyName || '').trim().toLowerCase();
  const company = (r: T) => String(r.companyName || '').trim().toLowerCase();
  const isClient = (r: T) => company(r) !== '' && (company(r) === legal || company(r) === tally);
  const latestFirst = (a: T, b: T) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  return {
    clientRuns: runs.filter(isClient).sort(latestFirst),
    otherRuns: runs
      .filter(r => !isClient(r))
      .sort((a, b) => company(a).localeCompare(company(b)) || latestFirst(a, b))
  };
}

/** Standard follow-up text for a wrong-side balance (wording as in the Statutory workbench). */
export function recommendationFor(row: PartyLedgerRow): string {
  if (!row.abnormal) return '';
  return row.group === 'Sundry Debtors'
    ? 'Advance received. Book the advance and check GST on it under Sec 13.'
    : 'Advance paid or excess payment. Verify against pending supplier invoices.';
}

/** The calendar day after an ISO date (YYYY-MM-DD). */
export function dayAfter(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Net Dr-positive movement per party, from a voucher scan of the window after the as-on date. */
export function netMovementByParty(
  parties: Map<string, { partyName: string; vouchers: { isDebit: boolean; amount: number }[] }>
): Map<string, number> {
  const out = new Map<string, number>();
  parties.forEach((p, key) => {
    const net = p.vouchers.reduce((s, v) => s + (v.isDebit ? v.amount : -v.amount), 0);
    const k = (p.partyName || key).trim().toUpperCase();
    out.set(k, (out.get(k) || 0) + net);
  });
  return out;
}

/** Rolls signed balances back to the as-on date: closing on that date = current closing − movement after it. */
export function ledgersAsOf<T extends { name: string; closingBalance: number; signedClosingBalance?: number }>(
  ledgers: T[],
  netAfter: Map<string, number>
): T[] {
  return ledgers.map(l => {
    const current = Number(l.signedClosingBalance ?? l.closingBalance) || 0;
    const back = netAfter.get(l.name.trim().toUpperCase()) || 0;
    return { ...l, signedClosingBalance: current - back };
  });
}

/** Attaches Statutory finalisation queries to the party they belong to (matched by name). */
export function attachPartyQueries(
  rows: PartyLedgerRow[],
  observations: { partyName: string; category: string; severity: string; queryDescription: string }[]
): PartyLedgerRow[] {
  const byName = new Map<string, PartyQuery[]>();
  observations.forEach(o => {
    const key = o.partyName.trim().toUpperCase();
    const list = byName.get(key) || [];
    list.push({ category: o.category, severity: o.severity, text: o.queryDescription });
    byName.set(key, list);
  });
  return rows.map(r => ({ ...r, queries: byName.get(r.name.trim().toUpperCase()) || [] }));
}

/**
 * Party vouchers built from the FY voucher scan the sync already runs (no extra Tally calls).
 * One entry per party ledger line, with every ledger line of the voucher, same shape as fetchLedgerVouchers.
 */
const up = (s: string) => String(s || '').trim().toUpperCase();

export function entriesFromVoucherScan(
  vouchers: { date: string; voucherType: string; voucherNumber: string; narration: string; entries: { ledgerName: string; amount: number; isDebit: boolean }[] }[],
  partyNames: Set<string>, // UPPER-case party ledger names
  upToDate: string // ISO; vouchers after the as-on date are left out
): LedgerVoucherEntry[] {
  const out: LedgerVoucherEntry[] = [];
  vouchers.forEach(v => {
    if (!v.date || v.date > upToDate) return;
    const lines = v.entries.map(e => ({ ledgerName: e.ledgerName, signedAmount: e.isDebit ? e.amount : -e.amount }));
    v.entries.forEach(e => {
      const key = up(e.ledgerName);
      if (!partyNames.has(key)) return;
      const counter = v.entries.find(x => up(x.ledgerName) !== key)?.ledgerName || '';
      out.push({
        date: v.date,
        voucherNumber: v.voucherNumber,
        voucherType: v.voucherType,
        partyName: counter,
        debit: e.isDebit ? e.amount : 0,
        credit: e.isDebit ? 0 : e.amount,
        narration: v.narration,
        ledgerName: e.ledgerName,
        voucherLedgers: lines
      });
    });
  });
  return out;
}

/** Builds the ledger sets for the write-off check from the Tally metadata (ledger and group parents, tax ledgers). */
export function buildPartyLedgerContext(
  ledgerParentMap: Map<string, string>,
  groupParentMap: Map<string, string>,
  taxMap: Map<string, { taxCategory: string | null }>
): PartyLedgerContext {
  const incomeLedgers = new Set<string>();
  const cashBankLedgers = new Set<string>();
  ledgerParentMap.forEach((parent, name) => {
    const key = name.trim().toUpperCase();
    if (isUnder(parent, 'DIRECT INCOMES', groupParentMap) || isUnder(parent, 'INDIRECT INCOMES', groupParentMap)) incomeLedgers.add(key);
    if (isUnder(parent, 'BANK ACCOUNTS', groupParentMap) || isUnder(parent, 'CASH-IN-HAND', groupParentMap)) cashBankLedgers.add(key);
  });
  const taxLedgers = new Set<string>();
  taxMap.forEach((info, name) => {
    if (info.taxCategory) taxLedgers.add(name.trim().toUpperCase());
  });
  return { incomeLedgers, cashBankLedgers, taxLedgers };
}

export const PARTY_REMARK_PRESETS: string[] = [
  'Balance confirmed by party statement',
  'Confirmation requested; not yet received',
  'Advance received; GST to be checked under Sec 13',
  'Excess payment; recover or adjust',
  'Old balance to be reviewed for write-off'
];

export const isUnder = (parent: string, root: string, groupParentMap: Map<string, string>): boolean => {
  let cur = String(parent || '').trim().toUpperCase();
  for (let depth = 0; depth < 20 && cur; depth++) {
    if (cur === root) return true;
    cur = String(groupParentMap.get(cur) || '').trim().toUpperCase();
  }
  return false;
};

/** Keeps only debtor and creditor ledgers, and flags balances on the wrong side. */
export function partyLedgersFromTally(
  ledgers: { name: string; parent: string; closingBalance: number; signedClosingBalance?: number }[],
  groupParentMap: Map<string, string>,
  gstinMap: Map<string, string>,
  includeZero = false
): PartyLedgerRow[] {
  const rows: PartyLedgerRow[] = [];
  ledgers.forEach(l => {
    let group: PartyGroup | null = null;
    if (isUnder(l.parent, 'SUNDRY DEBTORS', groupParentMap)) group = 'Sundry Debtors';
    else if (isUnder(l.parent, 'SUNDRY CREDITORS', groupParentMap)) group = 'Sundry Creditors';
    if (!group) return;

    const bal = Number(l.signedClosingBalance ?? l.closingBalance) || 0;
    // zero-balance parties are not shown, but the sync keeps them to find write-offs (includeZero)
    if (bal === 0 && !includeZero) return;
    let abnormal = false;
    let abnormalReason = '';
    if (group === 'Sundry Debtors' && bal < 0) {
      abnormal = true;
      abnormalReason = 'Credit balance (advance received)';
    } else if (group === 'Sundry Creditors' && bal > 0) {
      abnormal = true;
      abnormalReason = 'Debit balance (excess paid)';
    }

    rows.push({
      name: l.name,
      group,
      parent: l.parent,
      gstin: gstinMap.get(l.name.trim().toUpperCase()) || '',
      closingBalance: bal,
      abnormal,
      abnormalReason
    });
  });
  const rank = (g: PartyGroup) => (g === 'Sundry Debtors' ? 0 : 1);
  return rows.sort((a, b) => (a.group === b.group ? a.name.localeCompare(b.name) : rank(a.group) - rank(b.group)));
}
