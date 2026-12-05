import { describe, it, expect } from 'vitest';
import { buildIncomeAnalysis } from '@/lib/incomeAnalysis';
import type { ExpenseVoucherInput } from '@/lib/expenseAnalysis';

const parents = new Map<string, string>([
  ['SALES', 'DIRECT INCOMES'],
  ['INTEREST RECEIVED', 'INDIRECT INCOMES'],
  ['DISCOUNT RECEIVED', 'INDIRECT INCOMES'],
  ['ICICI BANK LTD', 'BANK ACCOUNTS'],
  ['ACME CLIENT', 'SUNDRY DEBTORS']
]);
const groups = new Map<string, string>([
  ['DIRECT INCOMES', 'PRIMARY'],
  ['INDIRECT INCOMES', 'PRIMARY'],
  ['BANK ACCOUNTS', 'PRIMARY'],
  ['SUNDRY DEBTORS', 'PRIMARY']
]);

const v = (date: string, voucherType: string, voucherNumber: string, entries: ExpenseVoucherInput['entries']): ExpenseVoucherInput =>
  ({ date, voucherType, voucherNumber, entries });

describe('3.13 direct & indirect income analysis', () => {
  it('splits incomes by group and counts them as credits', () => {
    const out = buildIncomeAnalysis([
      v('2026-04-10', 'Sales', 'S1', [{ ledgerName: 'Sales', amount: 80000, isDebit: false }, { ledgerName: 'Acme Client', amount: 80000, isDebit: true }]),
      v('2026-04-11', 'Receipt', 'R1', [{ ledgerName: 'Interest Received', amount: 20000, isDebit: false }, { ledgerName: 'ICICI Bank Ltd', amount: 20000, isDebit: true }])
    ], parents, groups);
    expect(out.directTotal).toBe(80000);
    expect(out.indirectTotal).toBe(20000);
    expect(out.directSharePct).toBe(80);
    expect(out.issues).toHaveLength(0);
  });

  it('queries an income ledger under the wrong group', () => {
    const wrong = new Map([...parents, ['INTEREST ON FDR', 'DIRECT INCOMES']]);
    const out = buildIncomeAnalysis([
      v('2026-04-10', 'Receipt', 'R2', [{ ledgerName: 'Interest on FDR', amount: 5000, isDebit: false }, { ledgerName: 'ICICI Bank Ltd', amount: 5000, isDebit: true }])
    ], wrong, groups);
    const q = out.issues.find(i => i.kind === 'classification');
    expect(q?.group).toBe('Direct');
    expect(q?.ledger).toBe('Interest on FDR');
  });

  it('queries an income ledger with a net debit', () => {
    const out = buildIncomeAnalysis([
      v('2026-04-10', 'Sales', 'S2', [{ ledgerName: 'Sales', amount: 10000, isDebit: false }, { ledgerName: 'Acme Client', amount: 10000, isDebit: true }]),
      v('2026-05-10', 'Sales', 'CN1', [{ ledgerName: 'Sales', amount: 15000, isDebit: true }, { ledgerName: 'Acme Client', amount: 15000, isDebit: false }])
    ], parents, groups);
    const q = out.issues.find(i => i.kind === 'debit-balance');
    expect(q?.amount).toBe(5000);
    expect(q?.severity).toBe('High');
  });

  it('queries one receipt that is a large share of its group', () => {
    const out = buildIncomeAnalysis([
      v('2026-06-10', 'Sales', 'S9', [{ ledgerName: 'Sales', amount: 300000, isDebit: false }, { ledgerName: 'Acme Client', amount: 300000, isDebit: true }]),
      v('2026-06-12', 'Sales', 'S10', [{ ledgerName: 'Sales', amount: 50000, isDebit: false }, { ledgerName: 'Acme Client', amount: 50000, isDebit: true }])
    ], parents, groups);
    const q = out.issues.find(i => i.kind === 'large-entry');
    expect(q?.voucherNumber).toBe('S9');
    expect(q?.party).toBe('Acme Client');
  });

  it('queries income booked in the last 15 days of the year', () => {
    const out = buildIncomeAnalysis([
      v('2026-02-10', 'Sales', 'S20', [{ ledgerName: 'Sales', amount: 40000, isDebit: false }, { ledgerName: 'Acme Client', amount: 40000, isDebit: true }]),
      v('2026-03-25', 'Sales', 'S21', [{ ledgerName: 'Sales', amount: 60000, isDebit: false }, { ledgerName: 'Acme Client', amount: 60000, isDebit: true }])
    ], parents, groups);
    const q = out.issues.find(i => i.kind === 'year-end');
    expect(q?.amount).toBe(60000);
    expect(q?.sharePct).toBe(60);
    expect(q?.latePct).toBe(60);
  });

  it('exposes share and group total on a large receipt', () => {
    const out = buildIncomeAnalysis([
      v('2026-04-10', 'Sales', 'S30', [{ ledgerName: 'Sales', amount: 400000, isDebit: false }, { ledgerName: 'Acme Client', amount: 400000, isDebit: true }]),
      v('2026-04-11', 'Sales', 'S31', [{ ledgerName: 'Sales', amount: 100000, isDebit: false }, { ledgerName: 'Acme Client', amount: 100000, isDebit: true }])
    ], parents, groups);
    const q = out.issues.find(i => i.kind === 'large-entry' && i.voucherNumber === 'S30');
    expect(q?.sharePct).toBe(80);
    expect(q?.groupTotal).toBe(500000);
  });
});
