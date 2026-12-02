import { describe, it, expect } from 'vitest';
import {
  fyScanWindow,
  monthWindows,
  observationsForMonth,
  summarizeCashObservations,
  buildCashObservations,
  isCashLedger
} from '../lib/cashScan';
import { runCashComplianceAudit, type CashAuditObservation } from '../lib/auditEngine';

const obs = (over: Partial<CashAuditObservation>): CashAuditObservation => ({
  date: '2026-11-05',
  partyName: 'Party',
  voucherType: 'Payment',
  voucherNumber: '1',
  amount: 15000,
  type: 'Disallowed Payment (40A(3))',
  severity: 'High',
  description: '',
  recommendation: '',
  ...over
});

describe('shared cash scan helpers', () => {
  it('scans the full FY, stopping at today while the FY is still running', () => {
    expect(fyScanWindow('2026-27', '2026-12-02')).toEqual({
      fromDate: '2026-04-01',
      fyEnd: '2027-03-31',
      evaluationDate: '2026-12-02'
    });
    expect(fyScanWindow('2025-26', '2026-12-02').evaluationDate).toBe('2026-03-31');
  });

  it('splits a range into calendar months, clipped at both ends', () => {
    expect(monthWindows('2026-04-01', '2026-06-15')).toEqual([
      { from: '2026-04-01', to: '2026-04-30' },
      { from: '2026-05-01', to: '2026-05-31' },
      { from: '2026-06-01', to: '2026-06-15' }
    ]);
    // Leap-year February ends on the 29th
    expect(monthWindows('2028-02-01', '2028-02-29')).toEqual([{ from: '2028-02-01', to: '2028-02-29' }]);
  });

  it('shows only the selected month and never the CLOSING summary row', () => {
    const list = [
      obs({ date: '2026-11-05', voucherNumber: '1' }),
      obs({ date: '2026-12-01', voucherNumber: '2' }),
      obs({ date: '2026-11-30', voucherNumber: 'CLOSING' })
    ];
    expect(observationsForMonth(list, 'November').map(o => o.voucherNumber)).toEqual(['1']);
  });

  it('summarises counts, amounts and the deepest negative balance', () => {
    const list = [
      obs({ amount: 15000 }),
      obs({ type: 'Loan Violation (269SS/T)', amount: 25000 }),
      obs({ type: 'Negative Cash Balance', amount: 300 }),
      obs({ type: 'Negative Cash Balance', amount: 900 }),
      obs({ type: 'Negative Cash Balance', amount: 999, voucherNumber: 'CLOSING' })
    ];
    expect(summarizeCashObservations(list)).toEqual({
      sec40aCount: 1,
      sec40aAmt: 15000,
      sec269Count: 1,
      sec269Amt: 25000,
      negCashCount: 2,
      maxNegCash: 900
    });
  });

  it('classifies cash ledgers from the group tree and treats CASH as cash', () => {
    const maps = {
      ledgerParentMap: new Map([['MAIN CASH', 'CASH-IN-HAND']]),
      groupParentMap: new Map([['CASH-IN-HAND', 'CURRENT ASSETS']])
    };
    expect(isCashLedger('Main Cash', maps)).toBe(true);
    expect(isCashLedger('CASH')).toBe(true);
    expect(isCashLedger('Bank HDFC', maps)).toBe(false);
  });

  it('builds the scan without a Tally call: opening balance and counterparty', () => {
    const maps = {
      ledgerParentMap: new Map([['MAIN CASH', 'CASH-IN-HAND'], ['ACME SUPPLIES', 'SUNDRY CREDITORS']]),
      groupParentMap: new Map([['CASH-IN-HAND', 'CURRENT ASSETS']])
    };
    const accounts = [{
      partyName: 'Main Cash', gstin: '', totalOutstanding: 5000, parentGroup: 'Cash Account' as any,
      email: '', phone: '', invoiceCount: 1, bills: [], netBalance: -15000, isAdvancePending: false, periodTxCount: 1
    }];
    const cashMap = new Map([['MAIN CASH', [{ date: '2026-04-10', voucherType: 'Payment', voucherNumber: 'P1', amount: 15000, isDebit: false }]]]);
    const entries = [
      { ledgerName: 'Main Cash', date: '2026-04-10', voucherType: 'Payment', voucherNumber: 'P1', amount: 15000, isDebit: false },
      { ledgerName: 'Acme Supplies', date: '2026-04-10', voucherType: 'Payment', voucherNumber: 'P1', amount: 15000, isDebit: true }
    ];
    const out = buildCashObservations({ accounts, cashMap, entries, maps, fromDate: '2026-04-01', evaluationDate: '2026-04-30' });
    // closing 5000 - net(-15000) = opening 20000
    expect(out.openingBalance).toBe(20000);
    expect(out.cashVoucherCount).toBe(1);
    const sec40a = out.observations.find(o => o.type === 'Disallowed Payment (40A(3))');
    expect(sec40a?.partyName).toBe('Acme Supplies');
  });

  it('shows a count for grouped vouchers and keeps each voucher type with its number', () => {
    const cashVouchers = [
      { date: '2026-04-01', voucherType: 'Payment', voucherNumber: '1', amount: 6000, isDebit: false, partyName: 'Satish' },
      { date: '2026-04-01', voucherType: 'Receipt', voucherNumber: '1', amount: 6000, isDebit: false, partyName: 'Satish' }
    ];
    const out = buildCashObservations({
      accounts: [], cashMap: new Map(), entries: [], maps: {},
      fromDate: '2026-04-01', evaluationDate: '2026-04-30'
    });
    expect(out.observations).toEqual([]); // empty input: nothing to group
    const grouped = runCashComplianceAudit(cashVouchers, [], 100000, '2026-04-30');
    const row = grouped.find((o: CashAuditObservation) => o.type === 'Disallowed Payment (40A(3))');
    expect(row?.voucherNumber).toBe('2 vouchers');
    expect(row?.voucherRefs).toEqual(['Payment #1', 'Receipt #1']);
  });
});
