import { describe, it, expect } from 'vitest';
import { summarizeQueryLedgers, buildQueryObservation, buildQueryPendingPoint, sameObservation, queryObservationId, queryPendingPointId } from '@/lib/queryFollowUps';
import { expenseQueryKey, type ExpenseAnalysis } from '@/lib/expenseAnalysis';

const analysis: ExpenseAnalysis = {
  directTotal: 0, indirectTotal: 0, directSharePct: 0, ledgers: [], months: [],
  issues: [
    { kind: 'duplicate', severity: 'High', ledger: 'Site Labour', group: 'Direct', date: '2026-04-11', voucherType: 'Purchase', voucherNumber: 'PU2', amount: 30000, reason: 'Same amount twice.' },
    { kind: 'large-entry', severity: 'Medium', ledger: 'Site Labour', group: 'Direct', date: '2026-04-12', voucherType: 'Purchase', voucherNumber: 'PU9', amount: 5000, reason: 'Large entry.' },
    { kind: 'classification', severity: 'Medium', ledger: 'Office Rent', group: 'Indirect', date: '', voucherType: '', voucherNumber: '', amount: 10000, reason: 'Name looks direct.' }
  ]
};

describe('query follow-ups: observations and pending points', () => {
  it('counts only uncleared queries per ledger', () => {
    const key = expenseQueryKey(analysis.issues[0], 'expense');
    const rows = summarizeQueryLedgers(analysis, 'expense', { [key]: true }, 'expenses', '3.12 Expenses');
    const labour = rows.find(r => r.ledger === 'Site Labour');
    expect(labour?.openCount).toBe(1);
    expect(labour?.openAmount).toBe(5000);
    expect(rows.find(r => r.ledger === 'Office Rent')?.openCount).toBe(1);
  });

  it('keeps a ledger with all queries cleared, so its observation can resolve', () => {
    const cleared = Object.fromEntries(analysis.issues.map(i => [expenseQueryKey(i, 'expense'), true]));
    const rows = summarizeQueryLedgers(analysis, 'expense', cleared, 'expenses', '3.12 Expenses');
    expect(rows.every(r => r.openCount === 0)).toBe(true);
    expect(rows).toHaveLength(2);
  });

  it('uses one stable observation id per ledger per audit, and one pending point per client and FY', () => {
    const [labour] = summarizeQueryLedgers(analysis, 'expense', {}, 'expenses', '3.12 Expenses').filter(r => r.ledger === 'Site Labour');
    expect(queryObservationId('AUD-1', labour)).toBe(queryObservationId('AUD-1', labour));
    expect(queryObservationId('AUD-1', labour)).not.toBe(queryObservationId('AUD-2', labour));
    expect(queryPendingPointId('27ABC', '2025-26', labour)).toBe(queryPendingPointId('27ABC', '2025-26', labour));
    expect(queryPendingPointId('27ABC', '2025-26', labour)).not.toBe(queryPendingPointId('27ABC', '2026-27', labour));
  });

  it('makes an open observation with the count, the amount, and the lines', () => {
    const [labour] = summarizeQueryLedgers(analysis, 'expense', {}, 'expenses', '3.12 Expenses').filter(r => r.ledger === 'Site Labour');
    const obs = buildQueryObservation(labour, { auditId: 'AUD-1', clientGstin: '27ABC' });
    expect(obs.status).toBe('Open');
    expect(obs.title).toBe('3.12 Expenses: Site Labour has 2 uncleared query(ies)');
    expect(obs.financialExposure).toBe(35000);
    expect(obs.severity).toBe('High');
    expect(obs.description.split('\n')[0]).toContain('2 open');
    expect(obs.description).toContain('• 11-04-2026 · Purchase #PU2 · ₹30,000 · Possible duplicate');
  });

  it('resolves the observation once every query is cleared, and keeps the management response', () => {
    const cleared = Object.fromEntries(analysis.issues.map(i => [expenseQueryKey(i, 'expense'), true]));
    const [labour] = summarizeQueryLedgers(analysis, 'expense', cleared, 'expenses', '3.12 Expenses').filter(r => r.ledger === 'Site Labour');
    const open = buildQueryObservation(labour, { auditId: 'AUD-1', clientGstin: '27ABC' });
    const existing = { ...open, status: 'Open' as const, managementResponse: 'Bills produced' };
    const resolved = buildQueryObservation(labour, { auditId: 'AUD-1', clientGstin: '27ABC' }, existing);
    expect(resolved.status).toBe('Resolved');
    expect(resolved.managementResponse).toBe('Bills produced');
    expect(sameObservation(existing, resolved)).toBe(false);
  });

  it('builds a pending point with status Pending for a ledger with open queries', () => {
    const [labour] = summarizeQueryLedgers(analysis, 'expense', {}, 'expenses', '3.12 Expenses').filter(r => r.ledger === 'Site Labour');
    const pp = buildQueryPendingPoint(labour, { clientGstin: '27ABC', clientName: 'Acme', auditId: 'AUD-1', fy: '2025-26', month: 'April' });
    expect(pp.status).toBe('Pending');
    expect(pp.id).toBe(queryPendingPointId('27ABC', '2025-26', labour));
    expect(pp.originMonth).toBe('April');
  });
});
