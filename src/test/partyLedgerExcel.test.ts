import { describe, it, expect } from 'vitest';
import { writeOffAoa } from '@/lib/partyLedgerExcel';
import type { PartyLedgerRow } from '@/lib/partyLedgerScan';

const creditor = (over: Partial<PartyLedgerRow>): PartyLedgerRow => ({
  name: 'RAVI RAMU RATHOD',
  group: 'Sundry Creditors',
  parent: 'Sundry Creditors',
  gstin: '27BPUPR2268K1Z1',
  closingBalance: 0,
  abnormal: false,
  abnormalReason: '',
  ...over
});

describe('3.11 write-offs sheet', () => {
  it('lists each write-off with the GST to reverse and a total', () => {
    const aoa = writeOffAoa([
      creditor({ writeOffs: [{ date: '2026-03-31', voucherType: 'Journal', voucherNumber: 'J-118', amount: 20212, incomeLedger: 'Creditors Written Off', gstToReverse: 3084 }] })
    ]);
    expect(aoa[2]).toEqual(['RAVI RAMU RATHOD', '27BPUPR2268K1Z1', 'Journal', 'J-118', '2026-03-31', 'Creditors Written Off', 20212, 3084]);
    expect(aoa).toContainEqual(['Total', '', '', '', '', '', 20212, 3084]);
  });

  it('shows "No GST split" and a partly-unknown total when a write-off has no GST split', () => {
    const aoa = writeOffAoa([
      creditor({ writeOffs: [{ date: '2026-03-31', voucherType: 'Journal', voucherNumber: 'J-1', amount: 1000, incomeLedger: 'Write Off', gstToReverse: null }] })
    ]);
    expect(aoa[2][7]).toBe('No GST split');
    expect(aoa).toContainEqual(['Total', '', '', '', '', '', 1000, 'Partly unknown']);
  });

  it('says so when there are no write-offs', () => {
    expect(writeOffAoa([creditor({})])).toEqual([
      ['Party', 'GSTIN', 'Voucher type', 'Voucher no.', 'Date', 'Income ledger', 'Written off (₹)', 'GST to reverse, est. (₹)'],
      [],
      ['No creditor written off to P&L in this FY']
    ]);
  });
});
