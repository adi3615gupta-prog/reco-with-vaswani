import { describe, it, expect } from 'vitest';
import { capitalExceptionsFromVouchers } from '@/lib/monthlyAuditEngine';

const entry = (over: any) => ({
  date: '2026-06-15', voucherNumber: '12', voucherType: 'Journal', partyName: '', debit: 0, credit: 0,
  narration: '', ledgerName: 'Capital A/c', ...over
});

describe('3.9 Capital account', () => {
  it('a Profit & Loss transfer is not an exception', () => {
    const e = entry({ credit: 50000, voucherLedgers: [
      { ledgerName: 'Capital A/c', signedAmount: -50000 },
      { ledgerName: 'Profit & Loss A/c', signedAmount: 50000 }
    ] });
    expect(capitalExceptionsFromVouchers([e], ['Capital A/c']).size).toBe(0);
  });

  it('any other counter ledger, such as Drawings or Bank, is an exception', () => {
    const e = entry({ debit: 20000, voucherNumber: '99', voucherLedgers: [
      { ledgerName: 'Capital A/c', signedAmount: 20000 },
      { ledgerName: 'Drawings A/c', signedAmount: -20000 }
    ] });
    const out = capitalExceptionsFromVouchers([e], ['Capital A/c']);
    const list = out.get('CAPITAL A/C') || [];
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ voucherNumber: '99', counterLedger: 'Drawings A/c', amount: 20000 });
  });

  it('ignores entries of ledgers that are not capital accounts', () => {
    const e = entry({ ledgerName: 'Sales A/c', debit: 1000, voucherLedgers: [{ ledgerName: 'Cash', signedAmount: 1000 }] });
    expect(capitalExceptionsFromVouchers([e], ['Capital A/c']).size).toBe(0);
  });
});
