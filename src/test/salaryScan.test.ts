import { describe, it, expect } from 'vitest';
import { buildSalaryScan } from '@/lib/salaryScan';
import type { ExpenseVoucherInput } from '@/lib/expenseAnalysis';

const parents = new Map<string, string>([
  ['AARYA PATIL - SALARY', 'SALARY PAYABLE EMPLOYEE'],
  ['RAVI - SALARY', 'SALARY PAYABLE EMPLOYEE'],
  ['ICICI BANK LTD', 'BANK ACCOUNTS']
]);
const groups = new Map<string, string>([
  ['SALARY PAYABLE EMPLOYEE', 'CURRENT LIABILITIES'],
  ['BANK ACCOUNTS', 'BANK ACCOUNTS']
]);

const pay = (date: string, voucherNumber: string, ledger: string, amount: number, voucherType = 'Payment'): ExpenseVoucherInput => ({
  date,
  voucherType,
  voucherNumber,
  entries: [
    { ledgerName: ledger, amount, isDebit: true },
    { ledgerName: 'ICICI Bank Ltd', amount, isDebit: false }
  ]
});

describe('salary payments check', () => {
  it('flags the same amount paid twice to one employee in the same month', () => {
    const out = buildSalaryScan([
      pay('2026-06-01', '11', 'Aarya Patil - Salary', 15000),
      pay('2026-06-18', '19', 'Aarya Patil - Salary', 15000)
    ], parents, groups);
    expect(out.issues).toHaveLength(1);
    expect(out.issues[0].employee).toBe('Aarya Patil - Salary');
    expect(out.issues[0].month).toBe('2026-06');
    expect(out.issues[0].first.voucherNumber).toBe('11');
    expect(out.issues[0].second.voucherNumber).toBe('19');
    expect(out.issues[0].second.paidFrom).toBe('ICICI Bank Ltd');
  });

  it('does not flag the same amount in different months', () => {
    const out = buildSalaryScan([
      pay('2026-06-01', '11', 'Aarya Patil - Salary', 15000),
      pay('2026-07-01', '21', 'Aarya Patil - Salary', 15000)
    ], parents, groups);
    expect(out.issues).toEqual([]);
    expect(out.paymentCount).toBe(2);
  });

  it('does not flag different amounts in the same month', () => {
    const out = buildSalaryScan([
      pay('2026-06-01', '11', 'Ravi - Salary', 15000),
      pay('2026-06-20', '12', 'Ravi - Salary', 4000)
    ], parents, groups);
    expect(out.issues).toEqual([]);
  });

  it('reads only Payment vouchers, not accrual journals', () => {
    const out = buildSalaryScan([
      pay('2026-06-01', 'J1', 'Ravi - Salary', 15000, 'Journal'),
      pay('2026-06-30', 'J2', 'Ravi - Salary', 15000, 'Journal')
    ], parents, groups);
    expect(out.issues).toEqual([]);
    expect(out.paymentCount).toBe(0);
  });

  it('ignores salary ledgers outside the Salary Payable Employee group', () => {
    const out = buildSalaryScan([
      pay('2026-06-01', '11', 'Office Rent', 15000),
      pay('2026-06-18', '19', 'Office Rent', 15000)
    ], parents, groups);
    expect(out.issues).toEqual([]);
    expect(out.employeeCount).toBe(0);
  });
});
