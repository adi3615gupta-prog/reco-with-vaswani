import { describe, it, expect } from 'vitest';
import { buildExpenseAnalysis, type ExpenseVoucherInput } from '@/lib/expenseAnalysis';

const parents = new Map<string, string>([
  ['OFFICE RENT', 'INDIRECT EXPENSES'],
  ['SITE LABOUR', 'DIRECT EXPENSES'],
  ['ICICI BANK LTD', 'BANK ACCOUNTS'],
  ['ACME TRADERS', 'SUNDRY CREDITORS']
]);
const groups = new Map<string, string>([
  ['DIRECT EXPENSES', 'PRIMARY'],
  ['INDIRECT EXPENSES', 'PRIMARY'],
  ['BANK ACCOUNTS', 'PRIMARY'],
  ['SUNDRY CREDITORS', 'PRIMARY']
]);

const v = (date: string, voucherType: string, voucherNumber: string, entries: ExpenseVoucherInput['entries']): ExpenseVoucherInput =>
  ({ date, voucherType, voucherNumber, entries });

describe('3.12 rent without GST: check RCM', () => {
  it('queries a rent bill that has no GST ledger, with a one-line reason', () => {
    const out = buildExpenseAnalysis([
      v('2026-05-05', 'Payment', 'P21', [{ ledgerName: 'Office Rent', amount: 25000, isDebit: true }, { ledgerName: 'ICICI Bank Ltd', amount: 25000, isDebit: false }])
    ], parents, groups);
    const q = out.issues.find(i => i.kind === 'rcm-check');
    expect(q?.amount).toBe(25000);
    expect(q?.reason).toBe('No GST on this rent bill. Check RCM.');
    expect(q?.voucherNumber).toBe('P21');
  });

  it('does not query rent when the same voucher carries a GST ledger', () => {
    const out = buildExpenseAnalysis([
      v('2026-05-05', 'Purchase', 'PU30', [
        { ledgerName: 'Office Rent', amount: 25000, isDebit: true },
        { ledgerName: 'Input CGST', amount: 2250, isDebit: true },
        { ledgerName: 'Input SGST', amount: 2250, isDebit: true },
        { ledgerName: 'Acme Traders', amount: 29500, isDebit: false }
      ])
    ], parents, groups);
    expect(out.issues.find(i => i.kind === 'rcm-check')).toBeUndefined();
  });

  it('does not query a non-rent expense with no GST', () => {
    const out = buildExpenseAnalysis([
      v('2026-05-06', 'Purchase', 'PU31', [{ ledgerName: 'Site Labour', amount: 30000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 30000, isDebit: false }])
    ], parents, groups);
    expect(out.issues.find(i => i.kind === 'rcm-check')).toBeUndefined();
  });
});
