/**
 * 3.13 Direct & indirect incomes: FY split by Tally group, ledger and month, with audit queries.
 * Same shape as the 3.12 expense analysis, so the same panel shows both.
 * Input is the FY voucher scan (one entry per ledger line).
 */
import { isUnder } from './partyLedgerScan';
import type { ExpenseAnalysis, ExpenseGroup, ExpenseIssue, ExpenseLedgerRow, ExpenseMonthRow, ExpenseSeverity, ExpenseVoucherInput } from './expenseAnalysis';

const up = (s: string) => String(s || '').trim().toUpperCase();

// Name hints for the group check. A name that matches only the other group's hints is queried.
const DIRECT_INCOME_HINT = /\bSALES?\b|CONTRACT|JOB|WORK|SERVICE|TURNOVER|BILLING|REVENUE/;
const INDIRECT_INCOME_HINT = /INTEREST|DISCOUNT|RENT|COMMISSION|MISC|ROUND OFF|FORFEIT|DIVIDEND|PROFIT ON|SCRAP|ASSET/;

const MIN_LARGE_INCOME = 100000;
const LARGE_INCOME_SHARE = 0.2;
const MIN_YEAR_END_INCOME = 50000;
const YEAR_END_SHARE = 0.3;
const SEVERITY_RANK: Record<ExpenseSeverity, number> = { High: 0, Medium: 1, Low: 2 };

interface Line {
  key: string;
  name: string;
  group: ExpenseGroup;
  date: string;
  voucherType: string;
  voucherNumber: string;
  billRef: string;
  party: string;
  /** True when the other side is a bank or cash ledger, i.e. the income was received directly */
  paidDirect: boolean;
  amount: number;
  isCredit: boolean;
}

const lineContext = (l: Line): Pick<ExpenseIssue, 'party' | 'paidDirect' | 'billRef'> => ({ party: l.party, paidDirect: l.paidDirect, billRef: l.billRef });

/** Builds the 3.13 analysis. `ledgerParentMap` and `groupParentMap` come from fetchTallyMetadata. */
export function buildIncomeAnalysis(
  vouchers: ExpenseVoucherInput[],
  ledgerParentMap: Map<string, string>,
  groupParentMap: Map<string, string>
): ExpenseAnalysis {
  const groupOf = new Map<string, ExpenseGroup>();
  ledgerParentMap.forEach((parent, name) => {
    if (isUnder(parent, 'DIRECT INCOMES', groupParentMap)) groupOf.set(up(name), 'Direct');
    else if (isUnder(parent, 'INDIRECT INCOMES', groupParentMap)) groupOf.set(up(name), 'Indirect');
  });

  // Bank and cash ledgers: a counter-entry on one of these means the income was received directly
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
      // Counter-entries: the other side of this voucher (debtor, bank, etc.)
      const others = Array.from(new Set(v.entries.filter(o => up(o.ledgerName) !== key && o.isDebit !== e.isDebit).map(o => o.ledgerName.trim())));
      const banks = others.filter(n => cashBank.has(up(n)));
      const parties = others.filter(n => !cashBank.has(up(n)));
      lines.push({
        key,
        name: e.ledgerName.trim(),
        group,
        date: v.date,
        voucherType: v.voucherType,
        voucherNumber: v.voucherNumber,
        billRef: String(v.reference || '').trim(),
        party: [...parties, ...banks].join(', '),
        paidDirect: banks.length > 0,
        amount,
        isCredit: !e.isDebit
      });
    });
  });

  // Per ledger totals. For income the normal side is credit, so net = credit minus debit.
  const byLedger = new Map<string, { name: string; group: ExpenseGroup; debit: number; credit: number; vouchers: Set<string>; months: Set<string> }>();
  const monthMap = new Map<string, { direct: number; indirect: number }>();
  lines.forEach(l => {
    const row = byLedger.get(l.key) || { name: l.name, group: l.group, debit: 0, credit: 0, vouchers: new Set<string>(), months: new Set<string>() };
    if (l.isCredit) row.credit += l.amount;
    else row.debit += l.amount;
    row.vouchers.add(`${l.date}|${l.voucherType}|${l.voucherNumber}`);
    row.months.add(l.date.slice(0, 7));
    byLedger.set(l.key, row);

    const m = monthMap.get(l.date.slice(0, 7)) || { direct: 0, indirect: 0 };
    const signed = l.isCredit ? l.amount : -l.amount;
    if (l.group === 'Direct') m.direct += signed;
    else m.indirect += signed;
    monthMap.set(l.date.slice(0, 7), m);
  });

  const netOf = (group: ExpenseGroup) => Array.from(byLedger.values()).filter(r => r.group === group).reduce((s, r) => s + (r.credit - r.debit), 0);
  const directTotal = netOf('Direct');
  const indirectTotal = netOf('Indirect');
  const grand = directTotal + indirectTotal;
  const groupCredit: Record<ExpenseGroup, number> = {
    Direct: lines.filter(l => l.group === 'Direct' && l.isCredit).reduce((s, l) => s + l.amount, 0),
    Indirect: lines.filter(l => l.group === 'Indirect' && l.isCredit).reduce((s, l) => s + l.amount, 0)
  };

  const issues: ExpenseIssue[] = [];
  const addIssue = (i: ExpenseIssue) => issues.push(i);

  byLedger.forEach((row, key) => {
    const net = row.credit - row.debit;
    // 1. Group check: the name points to the other group
    if (row.group === 'Direct' && INDIRECT_INCOME_HINT.test(key) && !DIRECT_INCOME_HINT.test(key)) {
      addIssue({ kind: 'classification', severity: 'Medium', ledger: row.name, group: 'Direct', date: '', voucherType: '', voucherNumber: '', amount: net, reason: 'Ledger is under Direct Incomes but the name looks like an indirect income.' });
    }
    if (row.group === 'Indirect' && DIRECT_INCOME_HINT.test(key) && !INDIRECT_INCOME_HINT.test(key)) {
      addIssue({ kind: 'classification', severity: 'Medium', ledger: row.name, group: 'Indirect', date: '', voucherType: '', voucherNumber: '', amount: net, reason: 'Ledger is under Indirect Incomes but the name looks like a direct income.' });
    }
    // 2. Net debit in an income ledger: a reversal, refund, or a wrong-side entry
    if (net < 0) {
      addIssue({ kind: 'debit-balance', severity: 'High', ledger: row.name, group: row.group, date: '', voucherType: '', voucherNumber: '', amount: -net, reason: 'Income ledger has a net debit. Check for a reversal, a refund or a wrong-side entry.' });
    }
  });

  // 3. One receipt that is a large share of its group
  lines.forEach(l => {
    if (!l.isCredit || l.amount < MIN_LARGE_INCOME || groupCredit[l.group] === 0) return;
    if (l.amount < LARGE_INCOME_SHARE * groupCredit[l.group]) return;
    addIssue({ kind: 'large-entry', severity: 'Medium', ledger: l.name, group: l.group, date: l.date, voucherType: l.voucherType, voucherNumber: l.voucherNumber, amount: l.amount, ...lineContext(l), sharePct: Math.round((l.amount / groupCredit[l.group]) * 100), groupTotal: groupCredit[l.group], reason: `Single receipt is ${Math.round((l.amount / groupCredit[l.group]) * 100)}% of ${l.group} incomes. Verify the bill and that it is a genuine income.` });
  });

  // 4. Income booked in the last 15 days of the FY (17–31 March): revenue cut-off
  byLedger.forEach((row, key) => {
    const late = lines.filter(l => l.key === key && l.isCredit && l.date.slice(5, 7) === '03' && Number(l.date.slice(8, 10)) >= 17).reduce((s, l) => s + l.amount, 0);
    if (late >= MIN_YEAR_END_INCOME && late >= YEAR_END_SHARE * row.credit) {
      addIssue({ kind: 'year-end', severity: 'Medium', ledger: row.name, group: row.group, date: '', voucherType: '', voucherNumber: '', amount: late, sharePct: Math.round((late / row.credit) * 100), latePct: Math.round((late / row.credit) * 100), reason: `${Math.round((late / row.credit) * 100)}% of this income is booked in the last 15 days of the FY. Check the cut-off: was it earned this year?` });
    }
  });

  const ledgers: ExpenseLedgerRow[] = Array.from(byLedger.entries()).map(([key, row]) => ({
    name: row.name,
    group: row.group,
    debit: row.debit,
    credit: row.credit,
    net: row.credit - row.debit,
    voucherCount: row.vouchers.size,
    monthsActive: row.months.size,
    sharePct: grand !== 0 ? Math.round(((row.credit - row.debit) / grand) * 10000) / 100 : 0,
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
