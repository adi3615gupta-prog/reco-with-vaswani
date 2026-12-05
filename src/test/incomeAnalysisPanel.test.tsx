import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ExpenseAnalysisPanel from '@/components/monthly-audit/ExpenseAnalysisPanel';
import type { ExpenseAnalysis } from '@/lib/expenseAnalysis';

const analysis: ExpenseAnalysis = {
  directTotal: 80000,
  indirectTotal: 0,
  directSharePct: 100,
  ledgers: [{ name: 'Sales', group: 'Direct', debit: 0, credit: 80000, net: 80000, voucherCount: 1, monthsActive: 1, sharePct: 100, issueCount: 1 }],
  months: [{ month: '2026-04', direct: 80000, indirect: 0 }],
  issues: [
    { kind: 'debit-balance', severity: 'High', ledger: 'Sales', group: 'Direct', date: '', voucherType: '', voucherNumber: '', amount: 5000, reason: 'Income ledger has a net debit.' }
  ]
};

describe('3.13 income panel', () => {
  it('uses income wording in the title and tiles', () => {
    render(<ExpenseAnalysisPanel variant="income" analysis={analysis} onSync={() => {}} isSyncing={false} isTallyOnline locked={false} />);
    expect(screen.getByText('3.13 Direct & Indirect Incomes')).toBeTruthy();
    expect(screen.getByText('Direct incomes')).toBeTruthy();
  });

  it('shows the debit balance query with the income label', () => {
    render(<ExpenseAnalysisPanel variant="income" analysis={analysis} onSync={() => {}} isSyncing={false} isTallyOnline locked={false} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Queries (1)' }));
    expect(screen.getByText('Debit balance')).toBeTruthy();
  });
});
