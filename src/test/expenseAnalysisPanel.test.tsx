import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ExpenseAnalysisPanel from '@/components/monthly-audit/ExpenseAnalysisPanel';
import type { ExpenseAnalysis } from '@/lib/expenseAnalysis';

const analysis: ExpenseAnalysis = {
  directTotal: 30000,
  indirectTotal: 10000,
  directSharePct: 75,
  ledgers: [
    { name: 'Site Labour', group: 'Direct', debit: 30000, credit: 0, net: 30000, voucherCount: 1, monthsActive: 1, sharePct: 75, issueCount: 1 },
    { name: 'Office Rent', group: 'Indirect', debit: 10000, credit: 0, net: 10000, voucherCount: 1, monthsActive: 1, sharePct: 25, issueCount: 0 }
  ],
  months: [{ month: '2026-04', direct: 30000, indirect: 10000 }],
  issues: [
    { kind: 'duplicate', severity: 'High', ledger: 'Site Labour', group: 'Direct', date: '2026-04-11', voucherType: 'Purchase', voucherNumber: 'PU2', amount: 30000, party: 'ICICI BANK LTD', paidDirect: true, billRef: '32159', reason: 'Same amount debited twice.' }
  ]
};

describe('3.12 expense analysis panel', () => {
  it('asks for a sync when no analysis is saved', () => {
    const onSync = vi.fn();
    render(<ExpenseAnalysisPanel onSync={onSync} isSyncing={false} isTallyOnline locked={false} />);
    expect(screen.getByText('No expense data yet. Connect Tally and sync to see the Direct and Indirect split.')).toBeTruthy();
    fireEvent.click(screen.getByText('Sync from Tally'));
    expect(onSync).toHaveBeenCalledTimes(1);
  });

  it('shows the split, the ledgers and the queries', () => {
    render(<ExpenseAnalysisPanel analysis={analysis} onSync={() => {}} isSyncing={false} isTallyOnline locked={false} />);
    expect(screen.getAllByText('₹30,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('75.00%').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Site Labour').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Queries (1)' }));
    expect(screen.getByText('Possible duplicate')).toBeTruthy();
    expect(screen.getByTitle('Same amount debited twice.')).toBeTruthy();
    expect(screen.getByText('ICICI BANK LTD')).toBeTruthy();
    expect(screen.getByText('32159')).toBeTruthy();
    expect(screen.getByText(/Paid direct from/)).toBeTruthy();
  });

  it('clubs queries by ledger and filters them by Direct or Indirect', () => {
    const multi: ExpenseAnalysis = {
      ...analysis,
      issues: [
        ...analysis.issues,
        { kind: 'large-entry', severity: 'Medium', ledger: 'Site Labour', group: 'Direct', date: '2026-04-12', voucherType: 'Purchase', voucherNumber: 'PU9', amount: 5000, reason: 'Large entry.' },
        { kind: 'classification', severity: 'Medium', ledger: 'Office Rent', group: 'Indirect', date: '', voucherType: '', voucherNumber: '', amount: 10000, reason: 'Name looks direct.' }
      ]
    };
    render(<ExpenseAnalysisPanel analysis={multi} onSync={() => {}} isSyncing={false} isTallyOnline locked={false} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Queries (3)' }));
    expect(screen.getByText('2 ledger(s) · 3 query(ies)')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'Indirect' } });
    expect(screen.getByText('1 ledger(s) · 1 query(ies)')).toBeTruthy();
    expect(screen.queryByText('Site Labour')).toBeNull();
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'Direct' } });
    expect(screen.getByText('1 ledger(s) · 2 query(ies)')).toBeTruthy();
  });

  it('opens one ledger group at a time', () => {
    const two: ExpenseAnalysis = {
      ...analysis,
      issues: [
        ...analysis.issues,
        { kind: 'classification', severity: 'Medium', ledger: 'Office Rent', group: 'Indirect', date: '', voucherType: '', voucherNumber: '', amount: 10000, reason: 'Name looks direct.' }
      ]
    };
    render(<ExpenseAnalysisPanel analysis={two} onSync={() => {}} isSyncing={false} isTallyOnline locked={false} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Queries (2)' }));
    const site = screen.getByRole('button', { name: /Site Labour/ });
    const rent = screen.getByRole('button', { name: /Office Rent/ });
    expect(site.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(site);
    expect(site.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(rent);
    expect(rent.getAttribute('aria-expanded')).toBe('true');
    expect(site.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(rent);
    expect(rent.getAttribute('aria-expanded')).toBe('false');
  });

  it('disables sync when Tally is offline or the audit is locked', () => {
    render(<ExpenseAnalysisPanel onSync={() => {}} isSyncing={false} isTallyOnline={false} locked={false} />);
    expect((screen.getByText('Sync from Tally').closest('button') as HTMLButtonElement).disabled).toBe(true);
  });
});
