import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ExpenseAnalysisPanel from '@/components/monthly-audit/ExpenseAnalysisPanel';
import SalaryPaymentsPanel from '@/components/monthly-audit/SalaryPaymentsPanel';
import type { ExpenseAnalysis } from '@/lib/expenseAnalysis';
import type { SalaryScan } from '@/lib/salaryScan';

const analysis: ExpenseAnalysis = {
  directTotal: 30000,
  indirectTotal: 0,
  directSharePct: 100,
  ledgers: [],
  months: [],
  issues: [
    { kind: 'duplicate', severity: 'High', ledger: 'Site Labour', group: 'Direct', date: '2026-04-11', voucherType: 'Purchase', voucherNumber: 'PU2', amount: 30000, reason: 'Same amount twice.' }
  ]
};

const scan: SalaryScan = {
  employeeCount: 1,
  paymentCount: 2,
  totalPaid: 30000,
  issues: [
    {
      employee: 'Aarya Patil - Salary',
      month: '2026-06',
      amount: 15000,
      first: { date: '2026-06-01', voucherNumber: '11', amount: 15000, paidFrom: 'ICICI Bank Ltd' },
      second: { date: '2026-06-18', voucherNumber: '19', amount: 15000, paidFrom: 'ICICI Bank Ltd' },
      reason: 'Same amount twice.'
    }
  ]
};

describe('remarks on expense and salary queries', () => {
  it('adds a remark on an expense query and saves it with its key', () => {
    const onSaveRemark = vi.fn();
    render(<ExpenseAnalysisPanel analysis={analysis} onSync={() => {}} isSyncing={false} isTallyOnline locked={false} remarks={{}} onSaveRemark={onSaveRemark} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Queries (1)' }));
    // First "Add remark" is the ledger group row, second is the query row.
    fireEvent.click(screen.getAllByRole('button', { name: 'Add remark' })[1]);
    fireEvent.change(screen.getByLabelText('Remark'), { target: { value: 'Checked against bill, genuine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSaveRemark).toHaveBeenCalledWith('expense|duplicate|SITE LABOUR|2026-04-11|Purchase|PU2|30000', 'Checked against bill, genuine');
  });

  it('shows a saved expense remark and offers to edit it', () => {
    render(<ExpenseAnalysisPanel analysis={analysis} onSync={() => {}} isSyncing={false} isTallyOnline locked={false}
      remarks={{ 'expense|duplicate|SITE LABOUR|2026-04-11|Purchase|PU2|30000': 'Genuine second bill' }} onSaveRemark={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Queries (1)' }));
    expect(screen.getByText('Genuine second bill')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit remark' })).toBeTruthy();
  });

  it('saves a group remark on the ledger row, and every query under it shows it', () => {
    const onSaveRemark = vi.fn();
    const { unmount } = render(<ExpenseAnalysisPanel analysis={analysis} onSync={() => {}} isSyncing={false} isTallyOnline locked={false} remarks={{}} onSaveRemark={onSaveRemark} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Queries (1)' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Add remark' })[0]);
    fireEvent.change(screen.getByLabelText('Remark'), { target: { value: 'Owner confirmed labour bills' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSaveRemark).toHaveBeenCalledWith('expense-group|Direct|SITE LABOUR', 'Owner confirmed labour bills');
    unmount();

    render(<ExpenseAnalysisPanel analysis={analysis} onSync={() => {}} isSyncing={false} isTallyOnline locked={false}
      remarks={{ 'expense-group|Direct|SITE LABOUR': 'Owner confirmed labour bills' }} onSaveRemark={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Queries (1)' }));
    // Group row shows it, and the query row shows it as inherited.
    expect(screen.getAllByText('Owner confirmed labour bills')).toHaveLength(2);
  });

  it('needs a remark before a query can be ticked as cleared', () => {
    const onToggleCleared = vi.fn();
    render(<ExpenseAnalysisPanel analysis={analysis} onSync={() => {}} isSyncing={false} isTallyOnline locked={false} remarks={{}} onToggleCleared={onToggleCleared} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Queries (1)' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Query cleared' }));
    expect(onToggleCleared).not.toHaveBeenCalled();
    expect(screen.getByText('Add a remark before ticking')).toBeTruthy();
  });

  it('ticks and unticks a query that has its own remark', () => {
    const onToggleCleared = vi.fn();
    const key = 'expense|duplicate|SITE LABOUR|2026-04-11|Purchase|PU2|30000';
    render(<ExpenseAnalysisPanel analysis={analysis} onSync={() => {}} isSyncing={false} isTallyOnline locked={false}
      remarks={{ [key]: 'Genuine bill' }} cleared={{}} onToggleCleared={onToggleCleared} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Queries (1)' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Query cleared' }));
    expect(onToggleCleared).toHaveBeenLastCalledWith(key, true);
  });

  it('accepts the ledger group remark as the remark for its queries', () => {
    const onToggleCleared = vi.fn();
    render(<ExpenseAnalysisPanel analysis={analysis} onSync={() => {}} isSyncing={false} isTallyOnline locked={false}
      remarks={{ 'expense-group|Direct|SITE LABOUR': 'Owner ok' }} onToggleCleared={onToggleCleared} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Queries (1)' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Query cleared' }));
    expect(onToggleCleared).toHaveBeenCalledWith('expense|duplicate|SITE LABOUR|2026-04-11|Purchase|PU2|30000', true);
  });

  it('shows a cleared query as ticked, with a cleared count', () => {
    const key = 'expense|duplicate|SITE LABOUR|2026-04-11|Purchase|PU2|30000';
    render(<ExpenseAnalysisPanel analysis={analysis} onSync={() => {}} isSyncing={false} isTallyOnline locked={false}
      remarks={{ [key]: 'Genuine bill' }} cleared={{ [key]: true }} onToggleCleared={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Queries (1)' }));
    expect((screen.getByRole('checkbox', { name: 'Query cleared' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText('1 cleared')).toBeTruthy();
  });

  it('disables the tick box when the audit is locked', () => {
    render(<ExpenseAnalysisPanel analysis={analysis} onSync={() => {}} isSyncing={false} isTallyOnline locked remarks={{}} onToggleCleared={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Queries (1)' }));
    expect((screen.getByRole('checkbox', { name: 'Query cleared' }) as HTMLInputElement).disabled).toBe(true);
  });

  it('ledger tick box needs a remark on the ledger or on each query', () => {
    const onToggleCleared = vi.fn();
    render(<ExpenseAnalysisPanel analysis={analysis} onSync={() => {}} isSyncing={false} isTallyOnline locked={false} remarks={{}} onToggleCleared={onToggleCleared} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Queries (1)' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ledger cleared' }));
    expect(onToggleCleared).not.toHaveBeenCalled();
    expect(screen.getByText('Add a remark on the ledger or on each query')).toBeTruthy();
  });

  it('ledger tick box clears every query under the ledger when the ledger has a remark', () => {
    const onToggleCleared = vi.fn();
    render(<ExpenseAnalysisPanel analysis={analysis} onSync={() => {}} isSyncing={false} isTallyOnline locked={false}
      remarks={{ 'expense-group|Direct|SITE LABOUR': 'Owner ok' }} onToggleCleared={onToggleCleared} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Queries (1)' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ledger cleared' }));
    expect(onToggleCleared).toHaveBeenCalledWith('expense|duplicate|SITE LABOUR|2026-04-11|Purchase|PU2|30000', true);
  });

  it('ledger tick box shows checked when all its queries are cleared', () => {
    const key = 'expense|duplicate|SITE LABOUR|2026-04-11|Purchase|PU2|30000';
    render(<ExpenseAnalysisPanel analysis={analysis} onSync={() => {}} isSyncing={false} isTallyOnline locked={false}
      remarks={{ [key]: 'Genuine bill' }} cleared={{ [key]: true }} onToggleCleared={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Queries (1)' }));
    expect((screen.getByRole('checkbox', { name: 'Ledger cleared' }) as HTMLInputElement).checked).toBe(true);
  });

  it('hides remark editing when the audit is locked', () => {
    render(<ExpenseAnalysisPanel analysis={analysis} onSync={() => {}} isSyncing={false} isTallyOnline locked remarks={{}} onSaveRemark={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Queries (1)' }));
    expect(screen.queryByRole('button', { name: 'Add remark' })).toBeNull();
  });

  it('adds a remark on a salary query and saves it with its key', () => {
    const onSaveRemark = vi.fn();
    render(<SalaryPaymentsPanel scan={scan} remarks={{}} onSaveRemark={onSaveRemark} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add remark' }));
    fireEvent.change(screen.getByLabelText('Remark'), { target: { value: 'Two instalments, approved by owner' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSaveRemark).toHaveBeenCalledWith('salary|AARYA PATIL - SALARY|2026-06|15000|11|19', 'Two instalments, approved by owner');
  });
});
