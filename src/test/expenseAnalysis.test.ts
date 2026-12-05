import { describe, it, expect } from 'vitest';
import { buildExpenseAnalysis, type ExpenseVoucherInput } from '@/lib/expenseAnalysis';

const parents = new Map<string, string>([
  ['OFFICE RENT', 'INDIRECT EXPENSES'],
  ['SALARY', 'INDIRECT EXPENSES'],
  ['BANK CHARGES', 'INDIRECT EXPENSES'],
  ['DEPRECIATION', 'INDIRECT EXPENSES'],
  ['FREIGHT INWARD', 'DIRECT EXPENSES'],
  ['SITE LABOUR', 'LABOUR CHARGES'],
  ['OFFICE RENT - DIRECT', 'DIRECT EXPENSES'],
  ['PURCHASE - RMC', 'PURCHASE ACCOUNTS'],
  ['ICICI BANK LTD', 'BANK ACCOUNTS'],
  ['ACME TRADERS', 'SUNDRY CREDITORS']
]);
const groups = new Map<string, string>([
  ['LABOUR CHARGES', 'DIRECT EXPENSES'],
  ['DIRECT EXPENSES', 'PRIMARY'],
  ['INDIRECT EXPENSES', 'PRIMARY'],
  ['PURCHASE ACCOUNTS', 'PRIMARY'],
  ['BANK ACCOUNTS', 'PRIMARY'],
  ['SUNDRY CREDITORS', 'PRIMARY']
]);

const v = (date: string, voucherType: string, voucherNumber: string, entries: ExpenseVoucherInput['entries'], reference?: string): ExpenseVoucherInput =>
  ({ date, voucherType, voucherNumber, entries, reference });

describe('3.12 direct & indirect expense analysis', () => {
  it('splits expenses by group, including sub-groups, and ignores other groups', () => {
    const out = buildExpenseAnalysis([
      v('2026-04-10', 'Payment', 'P1', [{ ledgerName: 'Office Rent', amount: 10000, isDebit: true }, { ledgerName: 'ICICI Bank Ltd', amount: 10000, isDebit: false }]),
      v('2026-04-11', 'Purchase', 'PU1', [{ ledgerName: 'Site Labour', amount: 30000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 30000, isDebit: false }]),
      v('2026-04-12', 'Purchase', 'PU2', [{ ledgerName: 'Purchase - RMC', amount: 50000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 50000, isDebit: false }])
    ], parents, groups);
    expect(out.indirectTotal).toBe(10000);
    expect(out.directTotal).toBe(30000);
    expect(out.directSharePct).toBe(75);
    expect(out.ledgers.map(l => l.name)).toEqual(['Site Labour', 'Office Rent']);
  });

  it('builds the month-wise split', () => {
    const out = buildExpenseAnalysis([
      v('2026-04-10', 'Payment', 'P1', [{ ledgerName: 'Salary', amount: 5000, isDebit: true }, { ledgerName: 'ICICI Bank Ltd', amount: 5000, isDebit: false }]),
      v('2026-05-10', 'Payment', 'P2', [{ ledgerName: 'Freight Inward', amount: 2000, isDebit: true }, { ledgerName: 'ICICI Bank Ltd', amount: 2000, isDebit: false }])
    ], parents, groups);
    expect(out.months).toEqual([
      { month: '2026-04', direct: 0, indirect: 5000 },
      { month: '2026-05', direct: 2000, indirect: 0 }
    ]);
  });

  it('queries a ledger whose name points to the other group', () => {
    const out = buildExpenseAnalysis([
      v('2026-04-10', 'Payment', 'P1', [{ ledgerName: 'Office Rent - Direct', amount: 1000, isDebit: true }, { ledgerName: 'ICICI Bank Ltd', amount: 1000, isDebit: false }])
    ], parents, groups);
    expect(out.issues.find(i => i.kind === 'classification')?.ledger).toBe('Office Rent - Direct');
  });

  it('queries an expense ledger with a net credit balance', () => {
    const out = buildExpenseAnalysis([
      v('2026-04-10', 'Journal', 'J1', [{ ledgerName: 'Bank Charges', amount: 500, isDebit: false }, { ledgerName: 'Round Off', amount: 500, isDebit: true }])
    ], parents, groups);
    expect(out.issues.find(i => i.kind === 'credit-balance')?.ledger).toBe('Bank Charges');
  });

  it('does not query an expense booked by journal', () => {
    const out = buildExpenseAnalysis([
      v('2026-04-10', 'Journal', 'J1', [{ ledgerName: 'Freight Inward', amount: 4000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 4000, isDebit: false }]),
      v('2026-03-31', 'Journal', 'J2', [{ ledgerName: 'Depreciation', amount: 9000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 9000, isDebit: false }])
    ], parents, groups);
    expect(out.issues).toEqual([]);
  });

  it('queries the same amount debited twice on the same date to different vouchers', () => {
    const out = buildExpenseAnalysis([
      v('2026-06-01', 'Purchase', 'PU1', [{ ledgerName: 'Freight Inward', amount: 41300, isDebit: true }, { ledgerName: 'Acme Traders', amount: 41300, isDebit: false }]),
      v('2026-06-01', 'Purchase', 'PU2', [{ ledgerName: 'Freight Inward', amount: 41300, isDebit: true }, { ledgerName: 'Acme Traders', amount: 41300, isDebit: false }])
    ], parents, groups);
    expect(out.issues.filter(i => i.kind === 'duplicate')).toHaveLength(1);
  });

  it('names the party and the direct bank payment in a duplicate query', () => {
    const out = buildExpenseAnalysis([
      v('2026-06-01', 'Purchase', 'PU1', [{ ledgerName: 'Site Labour', amount: 41300, isDebit: true }, { ledgerName: 'Acme Traders', amount: 41300, isDebit: false }], '32159'),
      v('2026-06-01', 'Payment', 'P7', [{ ledgerName: 'Site Labour', amount: 41300, isDebit: true }, { ledgerName: 'ICICI Bank Ltd', amount: 41300, isDebit: false }])
    ], parents, groups);
    const dup = out.issues.find(i => i.kind === 'duplicate');
    expect(dup?.paidDirect).toBe(true);
    expect(dup?.party).toBe('ICICI Bank Ltd');
    expect(dup?.reason).toContain('Acme Traders');
    expect(dup?.reason).toContain('paid direct from bank');
  });

  it('shows the supplier party and bill ref for a purchase-side query', () => {
    const out = buildExpenseAnalysis([
      v('2026-06-01', 'Purchase', 'PU1', [{ ledgerName: 'Freight Inward', amount: 2000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 2000, isDebit: false }], '32159'),
      v('2026-06-02', 'Purchase', 'PU2', [{ ledgerName: 'Freight Inward', amount: 2000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 2000, isDebit: false }], '32160')
    ], parents, groups);
    const dup = out.issues.find(i => i.kind === 'duplicate');
    expect(dup).toBeUndefined();
  });

  it('does not query the same amount when the supplier invoice numbers differ', () => {
    const out = buildExpenseAnalysis([
      v('2026-06-01', 'Purchase', 'PU1', [{ ledgerName: 'Freight Inward', amount: 41300, isDebit: true }], '32159'),
      v('2026-06-01', 'Purchase', 'PU2', [{ ledgerName: 'Freight Inward', amount: 41300, isDebit: true }], '32160')
    ], parents, groups);
    expect(out.issues.find(i => i.kind === 'duplicate')).toBeUndefined();
  });

  it('queries a single entry that is a large share of its group', () => {
    const out = buildExpenseAnalysis([
      v('2026-04-10', 'Purchase', 'PU1', [{ ledgerName: 'Freight Inward', amount: 400000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 400000, isDebit: false }]),
      v('2026-04-11', 'Purchase', 'PU2', [{ ledgerName: 'Site Labour', amount: 100000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 100000, isDebit: false }])
    ], parents, groups);
    expect(out.issues.find(i => i.kind === 'large-entry')?.voucherNumber).toBe('PU1');
  });

  it('queries expense booked in the last 15 days of the FY', () => {
    const out = buildExpenseAnalysis([
      v('2026-04-10', 'Purchase', 'PU1', [{ ledgerName: 'Site Labour', amount: 60000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 60000, isDebit: false }]),
      v('2027-03-25', 'Purchase', 'PU2', [{ ledgerName: 'Site Labour', amount: 90000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 90000, isDebit: false }])
    ], parents, groups);
    const ye = out.issues.find(i => i.kind === 'year-end');
    expect(ye?.amount).toBe(90000);
    expect(ye?.sharePct).toBe(60);
    expect(ye?.latePct).toBe(60);
  });

  it('ignores vouchers with no expense line', () => {
    const out = buildExpenseAnalysis([
      v('2026-04-10', 'Receipt', 'R1', [{ ledgerName: 'ICICI Bank Ltd', amount: 1000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 1000, isDebit: false }])
    ], parents, groups);
    expect(out.ledgers).toEqual([]);
    expect(out.months).toEqual([]);
    expect(out.directSharePct).toBe(0);
  });
  it('queries a large single bank charge', () => {
    const out = buildExpenseAnalysis([
      v('2026-05-10', 'Payment', 'P5', [{ ledgerName: 'Bank Charges', amount: 25000, isDebit: true }, { ledgerName: 'ICICI Bank Ltd', amount: 25000, isDebit: false }])
    ], parents, groups);
    expect(out.issues.find(i => i.kind === 'bank-charges')?.amount).toBe(25000);
  });

  it('does not query small bank charges', () => {
    const out = buildExpenseAnalysis([
      v('2026-05-10', 'Payment', 'P5', [{ ledgerName: 'Bank Charges', amount: 500, isDebit: true }, { ledgerName: 'ICICI Bank Ltd', amount: 500, isDebit: false }])
    ], parents, groups);
    expect(out.issues.find(i => i.kind === 'bank-charges')).toBeUndefined();
  });

  it('queries insurance expensed with no prepaid entry, and not when a prepaid entry exists', () => {
    const ins = new Map([...parents, ['INSURANCE', 'INDIRECT EXPENSES'], ['PREPAID INSURANCE', 'PREPAID EXPENSES']]);
    const premium = v('2026-02-10', 'Payment', 'P9', [{ ledgerName: 'Insurance', amount: 30000, isDebit: true }, { ledgerName: 'ICICI Bank Ltd', amount: 30000, isDebit: false }]);
    const noPrepaid = buildExpenseAnalysis([premium], ins, groups);
    expect(noPrepaid.issues.find(i => i.kind === 'insurance-prepaid')?.amount).toBe(30000);

    const adjustment = v('2026-03-31', 'Journal', 'J7', [{ ledgerName: 'Prepaid Insurance', amount: 12000, isDebit: true }, { ledgerName: 'Insurance', amount: 12000, isDebit: false }]);
    const withPrepaid = buildExpenseAnalysis([premium, adjustment], ins, groups);
    expect(withPrepaid.issues.find(i => i.kind === 'insurance-prepaid')).toBeUndefined();
  });

  it('queries fixed assets in the books with no depreciation booked', () => {
    const fa = new Map([...parents, ['PLANT & MACHINERY', 'FIXED ASSETS']]);
    const addition = v('2026-04-20', 'Purchase', 'PU30', [{ ledgerName: 'Plant & Machinery', amount: 200000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 200000, isDebit: false }]);
    const missing = buildExpenseAnalysis([addition], fa, groups);
    expect(missing.issues.find(i => i.kind === 'depreciation-missing')?.amount).toBe(200000);

    const dep = v('2026-03-31', 'Journal', 'J8', [{ ledgerName: 'Depreciation', amount: 20000, isDebit: true }, { ledgerName: 'Plant & Machinery', amount: 20000, isDebit: false }]);
    const booked = buildExpenseAnalysis([addition, dep], fa, groups);
    expect(booked.issues.find(i => i.kind === 'depreciation-missing')).toBeUndefined();
  });

  it('does not treat words that only contain an asset word as a fixed asset', () => {
    const cap = new Map([...parents, ['CARRIAGE INWARD', 'DIRECT EXPENSES'], ['ACCOUNTS WORK', 'DIRECT EXPENSES']]);
    const out = buildExpenseAnalysis([
      v('2026-04-05', 'Purchase', 'PU41', [{ ledgerName: 'Carriage Inward', amount: 80000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 80000, isDebit: false }]),
      v('2026-04-06', 'Purchase', 'PU42', [{ ledgerName: 'Accounts Work', amount: 90000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 90000, isDebit: false }])
    ], cap, groups);
    expect(out.issues.find(i => i.kind === 'possible-capex')).toBeUndefined();
  });

  it('queries a large expense that names an asset as a possible fixed asset', () => {
    const cap = new Map([...parents, ['GENERATOR PURCHASE', 'DIRECT EXPENSES']]);
    const out = buildExpenseAnalysis([
      v('2026-04-05', 'Purchase', 'PU40', [{ ledgerName: 'Generator Purchase', amount: 80000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 80000, isDebit: false }])
    ], cap, groups);
    const hit = out.issues.find(i => i.kind === 'possible-capex');
    expect(hit?.amount).toBe(80000);
    expect(hit?.reason).toContain('GENERATOR');
  });

  it('exposes share and earlier voucher as structured fields', () => {
    const out = buildExpenseAnalysis([
      v('2026-06-01', 'Purchase', '1470', [{ ledgerName: 'Freight Inward', amount: 41300, isDebit: true }, { ledgerName: 'Acme Traders', amount: 41300, isDebit: false }]),
      v('2026-06-01', 'Purchase', '1471', [{ ledgerName: 'Freight Inward', amount: 41300, isDebit: true }, { ledgerName: 'Acme Traders', amount: 41300, isDebit: false }])
    ], parents, groups);
    const issue = out.issues.find(i => i.kind === 'duplicate')!;
    expect(issue.earlierVoucher).toBe('Purchase #1470');

    const big = buildExpenseAnalysis([
      v('2026-04-10', 'Purchase', 'PU1', [{ ledgerName: 'Freight Inward', amount: 400000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 400000, isDebit: false }]),
      v('2026-04-11', 'Purchase', 'PU2', [{ ledgerName: 'Site Labour', amount: 100000, isDebit: true }, { ledgerName: 'Acme Traders', amount: 100000, isDebit: false }])
    ], parents, groups).issues.find(i => i.kind === 'large-entry')!;
    expect(big.sharePct).toBe(80);
    expect(big.groupTotal).toBe(500000);
    expect(big.reason).toContain('80%');
  });
});
