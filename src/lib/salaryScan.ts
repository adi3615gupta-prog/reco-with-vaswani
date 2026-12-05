/**
 * Salary payments check: per-employee salary ledgers (Salary Payable Employee group).
 * Flags the same employee paid the same amount twice in one calendar month. The same amount in
 * different months is normal, so it is not flagged. Only Payment vouchers are read; accrual journals are not.
 */
import { isUnder } from './partyLedgerScan';
import type { ExpenseVoucherInput } from './expenseAnalysis';

export interface SalaryPayment {
  date: string;
  voucherNumber: string;
  amount: number;
  /** Bank or cash ledger the salary was paid from */
  paidFrom: string;
}

export interface SalaryIssue {
  employee: string;
  /** YYYY-MM */
  month: string;
  amount: number;
  first: SalaryPayment;
  second: SalaryPayment;
  reason: string;
}

export interface SalaryScan {
  employeeCount: number;
  paymentCount: number;
  totalPaid: number;
  issues: SalaryIssue[];
}

const up = (s: string) => String(s || '').trim().toUpperCase();

/** Stable key for a salary query, so a remark survives a re-sync */
export const salaryQueryKey = (i: SalaryIssue): string =>
  ['salary', up(i.employee), i.month, i.amount, i.first.voucherNumber, i.second.voucherNumber].join('|');
const MIN_SALARY_AMOUNT = 1000;

/** Builds the salary check. `ledgerParentMap` and `groupParentMap` come from fetchTallyMetadata. */
export function buildSalaryScan(
  vouchers: ExpenseVoucherInput[],
  ledgerParentMap: Map<string, string>,
  groupParentMap: Map<string, string>
): SalaryScan {
  const salaryLedgers = new Map<string, string>();
  ledgerParentMap.forEach((parent, name) => {
    if (isUnder(parent, 'SALARY PAYABLE EMPLOYEE', groupParentMap)) salaryLedgers.set(up(name), name.trim());
  });

  // Employee payments: the employee ledger is debited, the bank or cash ledger is credited
  const payments = new Map<string, { employee: string; payment: SalaryPayment; month: string }[]>();
  vouchers.forEach(v => {
    if (String(v.voucherType || '').trim().toLowerCase() !== 'payment') return;
    v.entries.forEach(e => {
      const key = up(e.ledgerName);
      const isSalary = salaryLedgers.has(key);
      const amount = Math.round(Math.abs(Number(e.amount) || 0));
      if (!isSalary || !e.isDebit || amount < MIN_SALARY_AMOUNT) return;
      const employee = e.ledgerName.trim();
      const paidFrom = Array.from(new Set(v.entries.filter(o => o.isDebit !== e.isDebit).map(o => o.ledgerName.trim()))).join(', ');
      const list = payments.get(key) || [];
      list.push({ employee, payment: { date: v.date, voucherNumber: v.voucherNumber, amount, paidFrom }, month: v.date.slice(0, 7) });
      payments.set(key, list);
    });
  });

  const issues: SalaryIssue[] = [];
  let paymentCount = 0;
  let totalPaid = 0;
  payments.forEach(list => {
    paymentCount += list.length;
    totalPaid += list.reduce((s, p) => s + p.payment.amount, 0);
    const sorted = [...list].sort((a, b) => a.payment.date.localeCompare(b.payment.date));
    for (let i = 1; i < sorted.length; i++) {
      const later = sorted[i];
      const earlier = sorted.find((x, idx) => idx < i && x.month === later.month && x.payment.amount === later.payment.amount);
      if (!earlier) continue;
      const amount = later.payment.amount;
      issues.push({
        employee: later.employee,
        month: later.month,
        amount,
        first: earlier.payment,
        second: later.payment,
        reason: `Same ₹${amount.toLocaleString('en-IN')} paid twice in ${later.month}: on ${earlier.payment.date} (#${earlier.payment.voucherNumber}) and ${later.payment.date} (#${later.payment.voucherNumber}). Check for a duplicate salary payment.`
      });
    }
  });

  issues.sort((a, b) => a.employee.localeCompare(b.employee) || a.month.localeCompare(b.month));
  return { employeeCount: payments.size, paymentCount, totalPaid, issues };
}
