import { describe, it, expect } from 'vitest';
import { runAuditSampling, detectVoucherNumberGaps } from '@/lib/auditEngine';
import { fyRange } from '@/components/FySelect';

const line = (voucherNumber: string, ledgerName: string, amount: number, isDebit: boolean) =>
  ({ date: '2026-05-01', voucherType: 'Sales', voucherNumber, ledgerName, amount, isDebit });

describe('Statutory audit linkage fixes', () => {
  it('SA 530 population is vouchers, valued at their debit total', () => {
    const items = runAuditSampling([
      line('S1', 'PARTY A', 118000, true), line('S1', 'SALES', 100000, false), line('S1', 'GST', 18000, false),
      line('S2', 'PARTY B', 5000, true), line('S2', 'SALES', 5000, false),
    ], { method: 'high-value', highValueThreshold: 0 });
    expect(items).toHaveLength(2);
    expect(items.find(i => i.voucherNumber === 'S1')).toMatchObject({ amount: 118000, ledgerName: 'PARTY A' });
  });

  it('SA 530 random draw is reproducible and has no duplicates', () => {
    const pool = Array.from({ length: 50 }, (_, i) => line(`V${i}`, 'X', 100 + i, true));
    const a = runAuditSampling(pool, { method: 'random', randomCount: 10 });
    expect(a).toHaveLength(10);
    expect(new Set(a.map(i => i.id)).size).toBe(10);
    expect(runAuditSampling(pool, { method: 'random', randomCount: 10 }).map(i => i.id)).toEqual(a.map(i => i.id));
  });

  it('numbering gaps are checked per voucher type, not across types', () => {
    const v = (voucherNumber: string, voucherType: string) => ({ voucherNumber, voucherType });
    const gaps = detectVoucherNumberGaps([v('1', 'Journal'), v('2', 'Journal'), v('10', 'JV/GST/EXP'), v('11', 'JV/GST/EXP')]);
    expect(gaps).toHaveLength(0);
  });

  it('a past FY runs to 31 March, the running FY stops today unless fullYear', () => {
    expect(fyRange(2020)).toEqual({ from: '2020-04-01', to: '2021-03-31' });
    const running = fyRange();
    expect(running.to <= fyRange(undefined, true).to).toBe(true);
  });
});
