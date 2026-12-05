import { describe, it, expect } from 'vitest';
import { partyActivity } from '@/lib/partyBills';
import { OPENING_ONLY_REASON, buildPartyLedgerContext, entriesFromVoucherScan, partyLedgersFromTally, attachTdsNotBooked, bookingPendingOf, bookingReasons, flagReasons, isSmallBalance, recommendationFor, splitTdsRunsByClient, tdsIssueRows, type PartyLedgerRow } from '@/lib/partyLedgerScan';
import type { LedgerVoucherEntry } from '@/lib/tallyApi';

const row = (over: Partial<PartyLedgerRow>): PartyLedgerRow => ({
  name: 'Acme Traders',
  group: 'Sundry Debtors',
  parent: 'Sundry Debtors',
  gstin: '',
  closingBalance: 0,
  abnormal: false,
  abnormalReason: '',
  ...over
});

const entry = (over: Partial<LedgerVoucherEntry>): LedgerVoucherEntry => ({
  date: '2026-05-01',
  voucherNumber: 'V1',
  voucherType: 'Sales',
  partyName: 'Acme Traders',
  debit: 0,
  credit: 0,
  narration: '',
  ledgerName: 'Acme Traders',
  ...over
});

describe('3.11 party activity and bills', () => {
  it('ages debtor bills FIFO: sale 1500 less receipt 500 leaves a 1000 open bill', () => {
    const rows = partyActivity(
      [row({ closingBalance: 1000 })],
      [
        entry({ voucherNumber: 'S1', date: '2026-05-01', debit: 1500 }),
        entry({ voucherNumber: 'R1', date: '2026-06-01', voucherType: 'Receipt', credit: 500 })
      ],
      '2026-04-01'
    );
    expect(rows[0].bills).toEqual([{ refNo: 'S1', date: '2026-05-01', amount: 1000 }]);
    expect(rows[0].periodTxCount).toBe(2);
  });

  it('treats a creditor with no activity as an opening balance only', () => {
    const rows = partyActivity([row({ name: 'Supplier Co', group: 'Sundry Creditors', closingBalance: -800 })], [], '2026-04-01');
    expect(rows[0].bills).toEqual([{ refNo: 'Opening Bal', date: '2026-04-01', amount: 800 }]);
    expect(rows[0].periodTxCount).toBe(0);
    expect(bookingReasons(rows[0])).toContain('Opening balance only, no transaction this FY');
  });

  it('pays creditor bills from debit entries', () => {
    const rows = partyActivity(
      [row({ name: 'Supplier Co', group: 'Sundry Creditors', closingBalance: -1000 })],
      [
        entry({ ledgerName: 'Supplier Co', voucherNumber: 'P1', voucherType: 'Purchase', credit: 1500, date: '2026-05-01' }),
        entry({ ledgerName: 'Supplier Co', voucherNumber: 'PAY1', voucherType: 'Payment', debit: 500, date: '2026-06-01' })
      ],
      '2026-04-01'
    );
    expect(rows[0].bills?.[0]).toMatchObject({ refNo: 'P1', amount: 1000 });
  });

  it('flags a debtor advance as a booking item with sale-bill wording', () => {
    const rows = partyActivity(
      [row({ closingBalance: -300 })],
      [entry({ voucherNumber: 'R9', voucherType: 'Receipt', credit: 300 })],
      '2026-04-01'
    );
    const reasons = bookingReasons({ ...rows[0], abnormal: true, abnormalReason: 'Credit balance (advance received)' });
    expect(reasons).toContain('Advance received, sale bill not booked');
  });
});

describe('3.11 opening-only flag', () => {
  it('flags a non-zero balance with no FY vouchers in the Flag column, and not when there was activity', () => {
    expect(flagReasons(row({ closingBalance: 500, periodTxCount: 0 }))).toEqual([OPENING_ONLY_REASON]);
    expect(flagReasons(row({ closingBalance: 500, periodTxCount: 2 }))).toEqual([]);
    expect(flagReasons(row({ closingBalance: 0, periodTxCount: 0 }))).toEqual([]);
  });

  it('keeps the wrong-side flag and the opening-only flag together', () => {
    expect(flagReasons(row({ closingBalance: -300, abnormal: true, abnormalReason: 'Credit balance (advance received)', periodTxCount: 0 })))
      .toEqual(['Credit balance (advance received)', OPENING_ONLY_REASON]);
  });
});

describe('3.11 creditor written off to P&L', () => {
  const ctx = { incomeLedgers: new Set(['WRITE OFF INCOME']), cashBankLedgers: new Set(['HDFC BANK']), taxLedgers: new Set(['CGST', 'SGST']) };
  const supplier = row({ name: 'Supplier Co', group: 'Sundry Creditors', closingBalance: 0 });
  const purchase = entry({
    ledgerName: 'Supplier Co', voucherNumber: 'P1', voucherType: 'Purchase', credit: 1180, date: '2026-05-01',
    voucherLedgers: [
      { ledgerName: 'Supplier Co', signedAmount: -1180 },
      { ledgerName: 'Purchase A/c', signedAmount: 1000 },
      { ledgerName: 'CGST', signedAmount: 90 },
      { ledgerName: 'SGST', signedAmount: 90 }
    ]
  });
  const writeOff = entry({
    ledgerName: 'Supplier Co', voucherNumber: 'J1', voucherType: 'Journal', debit: 1180, date: '2026-09-30',
    voucherLedgers: [{ ledgerName: 'Supplier Co', signedAmount: 1180 }, { ledgerName: 'WRITE OFF INCOME', signedAmount: -1180 }]
  });

  it('detects a journal debit to the creditor against an income ledger, with the GST share to reverse', () => {
    const rows = partyActivity([supplier], [purchase, writeOff], '2026-04-01', ctx);
    expect(rows[0].writeOffs).toEqual([
      { date: '2026-09-30', voucherType: 'Journal', voucherNumber: 'J1', amount: 1180, incomeLedger: 'WRITE OFF INCOME', gstToReverse: 180 }
    ]);
    expect(flagReasons(rows[0])).toContain('Creditor written off to P&L');
    expect(bookingReasons(rows[0])).toContain('Creditor written off to P&L');
  });

  it('does not treat a payment with a bank line and a discount as a write-off', () => {
    const payment = entry({
      ledgerName: 'Supplier Co', voucherNumber: 'PAY9', voucherType: 'Payment', debit: 1180, date: '2026-09-30',
      voucherLedgers: [{ ledgerName: 'Supplier Co', signedAmount: 1180 }, { ledgerName: 'HDFC BANK', signedAmount: -1160 }, { ledgerName: 'WRITE OFF INCOME', signedAmount: -20 }]
    });
    expect(partyActivity([supplier], [purchase, payment], '2026-04-01', ctx)[0].writeOffs).toEqual([]);
  });

  it('leaves the GST to reverse empty when the purchase has no GST split', () => {
    const plainPurchase = entry({
      ledgerName: 'Supplier Co', voucherNumber: 'P2', voucherType: 'Purchase', credit: 1000, date: '2026-05-01',
      voucherLedgers: [{ ledgerName: 'Supplier Co', signedAmount: -1000 }, { ledgerName: 'Purchase A/c', signedAmount: 1000 }]
    });
    const rows = partyActivity([supplier], [plainPurchase, writeOff], '2026-04-01', ctx);
    expect(rows[0].writeOffs?.[0].gstToReverse).toBeNull();
  });

  it('keeps zero-balance creditors in the sync scan, so a write-off that ends at zero is still read', () => {
    const ledgers = [{ name: 'Supplier Co', parent: 'Sundry Creditors', closingBalance: 0 }];
    expect(partyLedgersFromTally(ledgers, new Map(), new Map())).toEqual([]);
    const kept = partyLedgersFromTally(ledgers, new Map(), new Map(), true);
    expect(kept.map(r => r.name)).toEqual(['Supplier Co']);
    const withWriteOff = partyActivity(kept, [purchase, writeOff], '2026-04-01', ctx);
    expect(withWriteOff[0].closingBalance).toBe(0);
    expect(withWriteOff[0].writeOffs?.[0].amount).toBe(1180);
  });

  it('builds party vouchers from the FY voucher scan, skipping vouchers after the as-on date', () => {
    const scan = [
      {
        date: '2026-09-30', voucherType: 'Journal', voucherNumber: 'J1', narration: '',
        entries: [{ ledgerName: 'Supplier Co', amount: 1180, isDebit: true }, { ledgerName: 'WRITE OFF INCOME', amount: 1180, isDebit: false }]
      },
      {
        date: '2027-01-15', voucherType: 'Payment', voucherNumber: 'P9', narration: '',
        entries: [{ ledgerName: 'Supplier Co', amount: 50, isDebit: true }, { ledgerName: 'HDFC BANK', amount: 50, isDebit: false }]
      }
    ];
    const entries = entriesFromVoucherScan(scan, new Set(['SUPPLIER CO']), '2026-12-31');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ voucherNumber: 'J1', ledgerName: 'Supplier Co', debit: 1180, credit: 0, partyName: 'WRITE OFF INCOME' });
    const rows = partyActivity([supplier], entries, '2026-04-01', ctx);
    expect(rows[0].writeOffs?.[0]).toMatchObject({ voucherNumber: 'J1', amount: 1180 });
  });

  it('finds a write-off dated after the as-on date when it is read from the whole-FY vouchers', () => {
    const fullFy = entriesFromVoucherScan([
      {
        date: '2026-12-31', voucherType: 'Journal', voucherNumber: 'J1844', narration: '',
        entries: [{ ledgerName: 'Supplier Co', amount: 1180, isDebit: true }, { ledgerName: 'WRITE OFF INCOME', amount: 1180, isDebit: false }]
      }
    ], new Set(['SUPPLIER CO']), '2027-03-31');
    const asOn = entriesFromVoucherScan([], new Set(['SUPPLIER CO']), '2026-12-03');
    const rows = partyActivity([row({ name: 'Supplier Co', group: 'Sundry Creditors', closingBalance: -1180 })], asOn, '2026-04-01', ctx, fullFy);
    expect(rows[0].writeOffs).toEqual([expect.objectContaining({ voucherNumber: 'J1844', amount: 1180, date: '2026-12-31' })]);
  });

  it('builds the ledger sets from the Tally parent maps', () => {
    const c = buildPartyLedgerContext(
      new Map([['WRITE OFF INCOME', 'Indirect Incomes'], ['HDFC BANK', 'Bank Accounts'], ['SUPPLIER CO', 'Sundry Creditors']]),
      new Map(),
      new Map([['CGST', { taxCategory: 'CGST' as const }], ['PURCHASE A/C', { taxCategory: null }]])
    );
    expect(c.incomeLedgers.has('WRITE OFF INCOME')).toBe(true);
    expect(c.cashBankLedgers.has('HDFC BANK')).toBe(true);
    expect(c.incomeLedgers.has('SUPPLIER CO')).toBe(false);
    expect(c.taxLedgers.has('CGST')).toBe(true);
    expect(c.taxLedgers.has('PURCHASE A/C')).toBe(false);
  });
});

describe('3.11 unmatched payments', () => {
  it('lists the latest payment as unmatched when it exceeds all bills', () => {
    const rows = partyActivity(
      [row({ name: 'Supplier Co', group: 'Sundry Creditors', closingBalance: 500 })],
      [
        entry({ ledgerName: 'Supplier Co', voucherNumber: 'P1', voucherType: 'Purchase', credit: 1000, date: '2026-05-01' }),
        entry({ ledgerName: 'Supplier Co', voucherNumber: 'PAY1', voucherType: 'Payment', debit: 1500, date: '2026-06-01' })
      ],
      '2026-04-01'
    );
    expect(rows[0].unbookedAdvance).toBe(500);
    expect(rows[0].unbookedPayments).toEqual([expect.objectContaining({ voucherNumber: 'PAY1', amount: 500 })]);
  });

  it('lists nothing when every payment is matched to a bill', () => {
    const rows = partyActivity(
      [row({ closingBalance: 1000 })],
      [entry({ voucherNumber: 'S1', date: '2026-05-01', debit: 1500 }), entry({ voucherNumber: 'R1', date: '2026-06-01', voucherType: 'Receipt', credit: 500 })],
      '2026-04-01'
    );
    expect(rows[0].unbookedPayments).toEqual([]);
  });
});

describe('3.11 TDS issues on creditors', () => {
  const creditor = row({ name: 'Supplier Co', group: 'Sundry Creditors', gstin: '27ABCDE1234F1Z5', closingBalance: -800, periodTxCount: 2 });

  it('matches by PAN from the GSTIN and flags Missing in Books and Short Deducted', () => {
    const res = attachTdsNotBooked([creditor], [
      { partyName: 'SUPPLIER CO PVT', partyPan: 'ABCDE1234F', section: '194C', status: 'Missing in Books', tracesTds: 300 },
      { partyName: 'Other', partyPan: 'ABCDE1234F', section: '194J', status: 'Short Deducted', tdsVariance: -120 }
    ]);
    expect(res.matched).toBe(2);
    expect(res.unmatched).toEqual([]);
    expect(res.rows[0].tdsIssues).toEqual([
      { kind: 'Missing in Books', section: '194C', amount: 300 },
      { kind: 'Short Deducted', section: '194J', amount: 120 }
    ]);
    expect(bookingReasons(res.rows[0])).toEqual(expect.arrayContaining(['TDS deducted, not booked in books', 'TDS short deducted']));
  });

  it('falls back to party name when there is no PAN match', () => {
    const res = attachTdsNotBooked([creditor], [{ partyName: 'supplier co', partyPan: 'ZZZZZ9999Z', section: '194C', status: 'Missing in Books', tracesTds: 50 }]);
    expect(res.rows[0].tdsIssues?.[0]).toMatchObject({ kind: 'Missing in Books', amount: 50 });
  });

  it('ignores debtors and reports TDS parties that are not creditors', () => {
    const debtor = row({ name: 'Acme Traders', closingBalance: 500 });
    const res = attachTdsNotBooked([debtor], [{ partyName: 'Ghost Ltd', partyPan: 'QWERT1234Y', section: '194C', status: 'Missing in Books', tracesTds: 10 }]);
    expect(res.rows[0].tdsIssues).toBeUndefined();
    expect(res.unmatched).toEqual(['Ghost Ltd']);
  });
});

describe('3.11 TDS issue list', () => {
  it('keeps only Missing in Books and Short Deducted results, with amounts', () => {
    const issues = tdsIssueRows([
      { partyName: 'A', partyPan: 'AAAAA1111A', section: '194C', status: 'Short Deducted', tracesTds: 500, booksActualTds: 600, tdsVariance: 100 },
      { partyName: 'B', partyPan: 'BBBBB1111B', section: '194J', status: 'Matched', tracesTds: 50, booksActualTds: 50, tdsVariance: 0 },
      { partyName: 'C', partyPan: 'CCCCC1111C', section: '194I(a)', status: 'Missing in Books', tracesTds: 1090, booksActualTds: 0, tdsVariance: -1090 }
    ]);
    expect(issues.map(i => i.partyName)).toEqual(['A', 'C']);
    expect(issues[1]).toMatchObject({ status: 'Missing in Books', tracesTds: 1090 });
    const withRequired = tdsIssueRows([{ partyName: 'JAG', status: 'Short Deducted', tracesTds: 19629, booksActualTds: 20021, booksRequiredTds: 44541, tdsVariance: 24912 }]);
    expect(withRequired[0].requiredTds - withRequired[0].booksActualTds).toBe(24520); // booking pending
    expect(withRequired[0].requiredTds - withRequired[0].tracesTds).toBe(24912); // payable
  });

  it('booking pending is the full 26Q TDS for Missing in Books, and Required − Books for Short Deducted', () => {
    const issues = tdsIssueRows([
      { partyName: 'C', section: '194I(a)', status: 'Missing in Books', tracesTds: 1090, booksActualTds: 0, booksRequiredTds: 0, tdsVariance: -1090 },
      { partyName: 'A', section: '194C', status: 'Short Deducted', tracesTds: 2600, booksActualTds: 6380, booksRequiredTds: 6380, tdsVariance: 3780 }
    ]);
    expect(bookingPendingOf(issues[0])).toBe(1090);
    expect(bookingPendingOf(issues[1])).toBe(0);
  });
});

describe('3.11 TDS reco picker order', () => {
  it('lists this client latest first, then other clients grouped by company', () => {
    const runs = [
      { id: 'o1', companyName: 'Zeta Ltd', createdAt: '2026-08-01T00:00:00Z' },
      { id: 'c1', companyName: 'Acme Traders', createdAt: '2026-05-01T00:00:00Z' },
      { id: 'c2', companyName: 'Acme Traders', createdAt: '2026-07-01T00:00:00Z' },
      { id: 'o2', companyName: 'Beta Co', createdAt: '2026-06-01T00:00:00Z' }
    ];
    const split = splitTdsRunsByClient(runs, 'Acme Traders', '');
    expect(split.clientRuns.map(r => r.id)).toEqual(['c2', 'c1']);
    expect(split.otherRuns.map(r => r.id)).toEqual(['o2', 'o1']);
  });
});

describe('3.11 small balances and booking flags', () => {
  it('lists non-zero balances under 10000 only', () => {
    expect(isSmallBalance(row({ closingBalance: 500 }))).toBe(true);
    expect(isSmallBalance(row({ closingBalance: 0 }))).toBe(false);
    expect(isSmallBalance(row({ closingBalance: 10000 }))).toBe(false);
  });

  it('gives the advance follow-up text only for wrong-side balances', () => {
    expect(recommendationFor(row({ abnormal: true, abnormalReason: 'Credit balance (advance received)' }))).toContain('Sec 13');
    expect(recommendationFor(row({ abnormal: false }))).toBe('');
  });
});
