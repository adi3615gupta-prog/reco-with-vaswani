/**
 * 3.12 Direct & indirect expenses: FY split by Tally group, ledger and month, with audit queries.
 * Input is the FY voucher scan (one entry per ledger line). Purchase Accounts is not part of this check.
 */
import { isUnder } from './partyLedgerScan.ts';

export type ExpenseGroup = 'Direct' | 'Indirect';
export type ExpenseIssueKind =
  | 'classification'
  | 'credit-balance'
  | 'duplicate'
  | 'large-entry'
  | 'year-end'
  | 'bank-charges'
  | 'insurance-prepaid'
  | 'depreciation-missing'
  | 'possible-capex'
  | 'rcm-check'
  | 'debit-balance';
export type ExpenseSeverity = 'High' | 'Medium' | 'Low';

export interface ExpenseIssue {
  kind: ExpenseIssueKind;
  severity: ExpenseSeverity;
  ledger: string;
  group: ExpenseGroup;
  /** YYYY-MM-DD, blank for ledger-level queries */
  date: string;
  voucherType: string;
  voucherNumber: string;
  amount: number;
  reason: string;
  /** Party the expense was booked against (the other side of the voucher). Blank for ledger-level queries. */
  party?: string;
  /** True when the other side is a bank or cash ledger, i.e. the expense was paid directly */
  paidDirect?: boolean;
  /** Supplier invoice no. (Tally REFERENCE), when entered */
  billRef?: string;
  /** Large-entry and year-end: the percentage quoted in the reason */
  sharePct?: number;
  /** Large-entry: the group total the share is taken from */
  groupTotal?: number;
  /** Duplicate: the earlier entry, e.g. "Journal #1470" */
  earlierVoucher?: string;
  /** Year-end: share of the ledger booked in the last 15 days, in % */
  latePct?: number;
}

export interface ExpenseLedgerRow {
  name: string;
  group: ExpenseGroup;
  debit: number;
  credit: number;
  /** Debit minus credit */
  net: number;
  voucherCount: number;
  monthsActive: number;
  /** Share of total Direct + Indirect expenses, in % */
  sharePct: number;
  issueCount: number;
}

export interface ExpenseMonthRow {
  /** YYYY-MM */
  month: string;
  direct: number;
  indirect: number;
}

export interface ExpenseAnalysis {
  directTotal: number;
  indirectTotal: number;
  /** Direct share of (Direct + Indirect), in % */
  directSharePct: number;
  ledgers: ExpenseLedgerRow[];
  months: ExpenseMonthRow[];
  issues: ExpenseIssue[];
}

export interface ExpenseVoucherInput {
  date: string;
  voucherType: string;
  voucherNumber: string;
  reference?: string;
  narration?: string;
  entries: { ledgerName: string; amount: number; isDebit: boolean }[];
}

const up = (s: string) => String(s || '').trim().toUpperCase();

/** Stable key for a query, so a remark survives a re-sync */
export const expenseQueryKey = (i: ExpenseIssue, prefix = 'expense'): string =>
  [prefix, i.kind, up(i.ledger), i.date, i.voucherType, i.voucherNumber, Math.round(i.amount)].join('|');
const normRef = (r?: string) => String(r || '').trim().toUpperCase().replace(/^0+(?=.)/, '');

// Name hints for the group check. A ledger name that matches only the other group's hints is queried.
const DIRECT_HINT = /FREIGHT|CARRIAGE|LABOU?R|WAGES|MATERIAL|CONSUMABLE|SITE|PLANT HIRE|MACHINERY|HIRE CHARGE|POWER|FUEL|DIESEL|SUB ?CONTRACT|CONTRACT|STONE|SAND|CEMENT|STEEL|TRANSPORT/;
const INDIRECT_HINT = /SALAR|RENT|INTEREST|DEPRECIATION|BANK CHARGE|AUDIT|LEGAL|PROFESSIONAL|TELEPHONE|INTERNET|PRINTING|STATIONERY|INSURANCE|OFFICE|ROUND OFF|CONVEYANCE|TRAVEL|FEES|COMMISSION|LICEN[CS]E|SUBSCRIPTION/;

const MIN_DUPLICATE_AMOUNT = 1000;
const MIN_LARGE_ENTRY = 100000;
const LARGE_ENTRY_SHARE = 0.2;
const MIN_YEAR_END_AMOUNT = 50000;
// Bank charges are normally small; a single debit above this is queried
const MIN_BANK_CHARGE = 10000;
const BANK_CHARGE_HINT = /BANK.*(CHARGE|COMMISSION|FEE)|(CHARGE|COMMISSION|FEE).*BANK/;
const MIN_INSURANCE_TOTAL = 10000;
// A single expense at or above this that names an asset is a candidate for capitalisation
const MIN_CAPEX_AMOUNT = 50000;
const CAPEX_HINT = /COMPUTER|LAPTOP|PRINTER|FURNITURE|MACHINERY|MACHINE|VEHICLE|\bCARS?\b|TRUCK|JCB|GENERATOR|AIR ?CONDITIONER|\bAC\b|CAMERA|MOBILE|EQUIPMENT|\bTOOLS?\b|SHUTTERING|SCAFFOLD|CRANE|FIXTURE/;
const YEAR_END_SHARE = 0.3;
// A voucher with any GST ledger has GST charged. Rent with none may be under reverse charge (RCM).
const GST_LEDGER_HINT = /\bGST\b|CGST|SGST|IGST|UTGST|\bCESS\b/;
const RENT_HINT = /\bRENT\b/;
const SEVERITY_RANK: Record<ExpenseSeverity, number> = { High: 0, Medium: 1, Low: 2 };

interface Line {
  key: string;
  name: string;
  group: ExpenseGroup;
  date: string;
  voucherType: string;
  voucherNumber: string;
  reference: string;
  billRef: string;
  narration: string;
  party: string;
  paidDirect: boolean;
  amount: number;
  isDebit: boolean;
}

const lineContext = (l: Line): Pick<ExpenseIssue, 'party' | 'paidDirect' | 'billRef'> => ({ party: l.party, paidDirect: l.paidDirect, billRef: l.billRef });
const describeLine = (l: Line): string =>
  `${l.voucherType} #${l.voucherNumber}${l.party ? ` · ${l.party}` : ''}${l.paidDirect ? ' (paid direct from bank)' : ''}`;

/** Builds the 3.12 analysis. `ledgerParentMap` and `groupParentMap` come from fetchTallyMetadata. */
export function buildExpenseAnalysis(
  vouchers: ExpenseVoucherInput[],
  ledgerParentMap: Map<string, string>,
  groupParentMap: Map<string, string>
): ExpenseAnalysis {
  const groupOf = new Map<string, ExpenseGroup>();
  ledgerParentMap.forEach((parent, name) => {
    const key = up(name);
    if (isUnder(parent, 'DIRECT EXPENSES', groupParentMap)) groupOf.set(key, 'Direct');
    else if (isUnder(parent, 'INDIRECT EXPENSES', groupParentMap)) groupOf.set(key, 'Indirect');
  });

  // Bank and cash ledgers: a counter-entry on one of these means the expense was paid directly
  const cashBank = new Set<string>();
  ledgerParentMap.forEach((parent, name) => {
    if (isUnder(parent, 'BANK ACCOUNTS', groupParentMap) || isUnder(parent, 'CASH-IN-HAND', groupParentMap)) cashBank.add(up(name));
  });

  const lines: Line[] = [];
  vouchers.forEach(v => {
    v.entries.forEach(e => {
      const key = up(e.ledgerName);
      const group = groupOf.get(key);
      const amount = Math.round(Math.abs(Number(e.amount) || 0));
      if (!group || amount === 0) return;
      // Counter-entries: the other side of this voucher
      const others = v.entries.filter(o => up(o.ledgerName) !== key && o.isDebit !== e.isDebit).map(o => o.ledgerName.trim());
      const unique = Array.from(new Set(others));
      const banks = unique.filter(n => cashBank.has(up(n)));
      const parties = unique.filter(n => !cashBank.has(up(n)));
      lines.push({
        key,
        name: e.ledgerName.trim(),
        group,
        date: v.date,
        voucherType: v.voucherType,
        voucherNumber: v.voucherNumber,
        reference: normRef(v.reference),
        billRef: String(v.reference || '').trim(),
        narration: String(v.narration || '').trim(),
        party: [...parties, ...banks].join(', '),
        paidDirect: banks.length > 0,
        amount,
        isDebit: e.isDebit
      });
    });
  });

  const vouchersWithGst = new Set(
    vouchers
      .filter(v => v.entries.some(e => GST_LEDGER_HINT.test(up(e.ledgerName))))
      .map(v => `${v.date}|${v.voucherType}|${v.voucherNumber}`)
  );

  // Per ledger totals
  const byLedger = new Map<string, { name: string; group: ExpenseGroup; debit: number; credit: number; vouchers: Set<string>; months: Set<string> }>();
  const monthMap = new Map<string, { direct: number; indirect: number }>();
  lines.forEach(l => {
    const row = byLedger.get(l.key) || { name: l.name, group: l.group, debit: 0, credit: 0, vouchers: new Set<string>(), months: new Set<string>() };
    if (l.isDebit) row.debit += l.amount;
    else row.credit += l.amount;
    row.vouchers.add(`${l.date}|${l.voucherType}|${l.voucherNumber}`);
    row.months.add(l.date.slice(0, 7));
    byLedger.set(l.key, row);

    const m = monthMap.get(l.date.slice(0, 7)) || { direct: 0, indirect: 0 };
    const signed = l.isDebit ? l.amount : -l.amount;
    if (l.group === 'Direct') m.direct += signed;
    else m.indirect += signed;
    monthMap.set(l.date.slice(0, 7), m);
  });

  const directTotal = Array.from(byLedger.values()).filter(r => r.group === 'Direct').reduce((s, r) => s + (r.debit - r.credit), 0);
  const indirectTotal = Array.from(byLedger.values()).filter(r => r.group === 'Indirect').reduce((s, r) => s + (r.debit - r.credit), 0);
  const grand = directTotal + indirectTotal;
  const groupDebit: Record<ExpenseGroup, number> = {
    Direct: lines.filter(l => l.group === 'Direct' && l.isDebit).reduce((s, l) => s + l.amount, 0),
    Indirect: lines.filter(l => l.group === 'Indirect' && l.isDebit).reduce((s, l) => s + l.amount, 0)
  };

  const issues: ExpenseIssue[] = [];
  const addIssue = (i: ExpenseIssue) => issues.push(i);

  // 1. Group check: the name points to the other group
  byLedger.forEach((row, key) => {
    const hasDirectHint = DIRECT_HINT.test(key);
    const hasIndirectHint = INDIRECT_HINT.test(key);
    if (row.group === 'Direct' && hasIndirectHint && !hasDirectHint) {
      addIssue({ kind: 'classification', severity: 'Medium', ledger: row.name, group: 'Direct', date: '', voucherType: '', voucherNumber: '', amount: row.debit - row.credit, reason: 'Ledger is under Direct Expenses but the name looks like an indirect expense.' });
    }
    if (row.group === 'Indirect' && hasDirectHint && !hasIndirectHint) {
      addIssue({ kind: 'classification', severity: 'Medium', ledger: row.name, group: 'Indirect', date: '', voucherType: '', voucherNumber: '', amount: row.debit - row.credit, reason: 'Ledger is under Indirect Expenses but the name looks like a direct expense.' });
    }
    // 2. Credit balance in an expense ledger
    if (row.debit - row.credit < 0) {
      addIssue({ kind: 'credit-balance', severity: 'High', ledger: row.name, group: row.group, date: '', voucherType: '', voucherNumber: '', amount: row.credit - row.debit, reason: 'Expense ledger has a net credit. Check for a reversal or a wrong-side entry.' });
    }
  });

  // 4. Same ledger, same amount, same date, different voucher. Different supplier invoice numbers are not duplicates.
  const buckets = new Map<string, Line[]>();
  lines.forEach(l => {
    if (!l.isDebit || l.amount < MIN_DUPLICATE_AMOUNT) return;
    const k = `${l.key}|${l.date}|${l.amount}`;
    buckets.set(k, [...(buckets.get(k) || []), l]);
  });
  buckets.forEach(list => {
    if (list.length < 2) return;
    for (let i = 1; i < list.length; i++) {
      const later = list[i];
      const earlier = list.find((x, idx) => idx < i && x.voucherNumber !== later.voucherNumber && !(x.reference && later.reference && x.reference !== later.reference));
      if (!earlier) continue;
      addIssue({ kind: 'duplicate', severity: 'High', ledger: later.name, group: later.group, date: later.date, voucherType: later.voucherType, voucherNumber: later.voucherNumber, amount: later.amount, ...lineContext(later), earlierVoucher: `${earlier.voucherType} #${earlier.voucherNumber}`, reason: `Same ₹${later.amount.toLocaleString('en-IN')} booked on ${later.date} in two entries: ${describeLine(later)} and ${describeLine(earlier)}. Check for a double booking.` });
    }
  });

  // 5. One debit entry that is a large share of its group
  lines.forEach(l => {
    if (!l.isDebit || l.amount < MIN_LARGE_ENTRY || groupDebit[l.group] === 0) return;
    if (l.amount < LARGE_ENTRY_SHARE * groupDebit[l.group]) return;
    addIssue({ kind: 'large-entry', severity: 'Medium', ledger: l.name, group: l.group, date: l.date, voucherType: l.voucherType, voucherNumber: l.voucherNumber, amount: l.amount, ...lineContext(l), sharePct: Math.round((l.amount / groupDebit[l.group]) * 100), groupTotal: groupDebit[l.group], reason: `Single entry is ${Math.round((l.amount / groupDebit[l.group]) * 100)}% of ${l.group} expenses. Verify the bill and the nature of the expense.` });
  });

  // 7. Bank charges: a single large debit
  lines.forEach(l => {
    if (!l.isDebit || l.amount < MIN_BANK_CHARGE || !BANK_CHARGE_HINT.test(l.key)) return;
    addIssue({ kind: 'bank-charges', severity: 'Medium', ledger: l.name, group: l.group, date: l.date, voucherType: l.voucherType, voucherNumber: l.voucherNumber, amount: l.amount, ...lineContext(l), reason: `Bank charge of ₹${l.amount.toLocaleString('en-IN')} is large for a bank charge. Check what it is for (loan, cheque, or a payment to a party).` });
  });

  // 8. Insurance premium with no prepaid insurance entry in the FY
  const insurance = lines.filter(l => l.isDebit && /INSUR/.test(l.key));
  const insuranceTotal = insurance.reduce((s, l) => s + l.amount, 0);
  const hasPrepaidInsurance = vouchers.some(v => v.entries.some(e => {
    const k = up(e.ledgerName);
    return /PREPAID/.test(k) && /INSUR/.test(k);
  }));
  if (insurance.length > 0 && insuranceTotal >= MIN_INSURANCE_TOTAL && !hasPrepaidInsurance) {
    addIssue({ kind: 'insurance-prepaid', severity: 'Medium', ledger: insurance[0].name, group: insurance[0].group, date: '', voucherType: '', voucherNumber: '', amount: insuranceTotal, reason: `Insurance of ₹${insuranceTotal.toLocaleString('en-IN')} is expensed with no prepaid insurance entry this FY. Check whether any premium covers the period after 31 March and needs a prepaid adjustment.` });
  }

  // 9. Depreciation: fixed assets in the books but no depreciation expense
  const fixedAssetKeys = new Set<string>();
  ledgerParentMap.forEach((parent, name) => {
    if (isUnder(parent, 'FIXED ASSETS', groupParentMap)) fixedAssetKeys.add(up(name));
  });
  const fixedAssetAdded = vouchers.reduce((sum, v) => sum + v.entries
    .filter(e => e.isDebit && fixedAssetKeys.has(up(e.ledgerName)))
    .reduce((s, e) => s + Math.abs(Number(e.amount) || 0), 0), 0);
  const hasDepreciation = lines.some(l => /DEPRECIAT/.test(l.key));
  if (fixedAssetAdded > 0 && !hasDepreciation) {
    addIssue({ kind: 'depreciation-missing', severity: 'High', ledger: 'Depreciation', group: 'Indirect', date: '', voucherType: '', voucherNumber: '', amount: Math.round(fixedAssetAdded), reason: `Fixed assets of ₹${Math.round(fixedAssetAdded).toLocaleString('en-IN')} are in the books this FY but no depreciation is booked. Check the depreciation entry.` });
  }

  // 10. A large expense that names an asset: candidate for capitalisation
  lines.forEach(l => {
    if (!l.isDebit || l.amount < MIN_CAPEX_AMOUNT || /DEPRECIAT/.test(l.key)) return;
    const hit = CAPEX_HINT.exec(l.key) || CAPEX_HINT.exec(up(l.narration));
    if (!hit) return;
    addIssue({ kind: 'possible-capex', severity: 'Medium', ledger: l.name, group: l.group, date: l.date, voucherType: l.voucherType, voucherNumber: l.voucherNumber, amount: l.amount, ...lineContext(l), reason: `₹${l.amount.toLocaleString('en-IN')} is expensed but looks like an asset ("${hit[0]}"). If it gives benefit beyond this year, capitalise it under fixed assets and depreciate it.` });
  });

  // 11. Rent booked with no GST on the voucher: check whether reverse charge (RCM) applies
  lines.forEach(l => {
    if (!l.isDebit || !RENT_HINT.test(l.key)) return;
    if (vouchersWithGst.has(`${l.date}|${l.voucherType}|${l.voucherNumber}`)) return;
    addIssue({ kind: 'rcm-check', severity: 'Medium', ledger: l.name, group: l.group, date: l.date, voucherType: l.voucherType, voucherNumber: l.voucherNumber, amount: l.amount, ...lineContext(l), reason: 'No GST on this rent bill. Check RCM.' });
  });

  // 6. Expense booked in the last 15 days of the FY (17–31 March)
  byLedger.forEach((row, key) => {
    const debitTotal = row.debit;
    const late = lines.filter(l => l.key === key && l.isDebit && l.date.slice(5, 7) === '03' && Number(l.date.slice(8, 10)) >= 17).reduce((s, l) => s + l.amount, 0);
    if (late >= MIN_YEAR_END_AMOUNT && late >= YEAR_END_SHARE * debitTotal) {
      addIssue({ kind: 'year-end', severity: 'Medium', ledger: row.name, group: row.group, date: '', voucherType: '', voucherNumber: '', amount: late, sharePct: Math.round((late / debitTotal) * 100), latePct: Math.round((late / debitTotal) * 100), reason: `${Math.round((late / debitTotal) * 100)}% of this ledger is booked in the last 15 days of the FY. Check the cut-off.` });
    }
  });

  const ledgers: ExpenseLedgerRow[] = Array.from(byLedger.entries()).map(([key, row]) => ({
    name: row.name,
    group: row.group,
    debit: row.debit,
    credit: row.credit,
    net: row.debit - row.credit,
    voucherCount: row.vouchers.size,
    monthsActive: row.months.size,
    sharePct: grand !== 0 ? Math.round(((row.debit - row.credit) / grand) * 10000) / 100 : 0,
    issueCount: issues.filter(i => up(i.ledger) === key).length
  })).sort((a, b) => (a.group === b.group ? b.net - a.net : a.group === 'Direct' ? -1 : 1));

  const months: ExpenseMonthRow[] = Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, m]) => ({ month, direct: m.direct, indirect: m.indirect }));

  issues.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.amount - a.amount);

  return {
    directTotal,
    indirectTotal,
    directSharePct: grand !== 0 ? Math.round((directTotal / grand) * 10000) / 100 : 0,
    ledgers,
    months,
    issues
  };
}
