import { describe, it, expect } from 'vitest';
import { partyLedgersFromTally, attachPartyQueries, dayAfter, ledgersAsOf, netMovementByParty } from '@/lib/partyLedgerScan';

const groups = new Map<string, string>([
  ['SUNDRY DEBTORS', 'PRIMARY'],
  ['SUNDRY CREDITORS', 'PRIMARY'],
  ['RETAIL DEBTORS', 'SUNDRY DEBTORS'],
  ['CURRENT ASSETS', 'PRIMARY'],
  ['BANK ACCOUNTS', 'CURRENT ASSETS']
]);
const gstins = new Map<string, string>([['ACME TRADERS', '27ABCDE1234F1Z5']]);

describe('3.11 debtors and creditors', () => {
  it('takes debtors and creditors, including sub-groups, and skips other ledgers', () => {
    const rows = partyLedgersFromTally([
      { name: 'Acme Traders', parent: 'Sundry Debtors', closingBalance: 5000, signedClosingBalance: 5000 },
      { name: 'Retail Shop', parent: 'Retail Debtors', closingBalance: 300, signedClosingBalance: 300 },
      { name: 'Supplier Co', parent: 'Sundry Creditors', closingBalance: 800, signedClosingBalance: -800 },
      { name: 'HDFC Current', parent: 'Bank Accounts', closingBalance: 100, signedClosingBalance: 100 }
    ], groups, gstins);
    expect(rows.map(r => r.name)).toEqual(['Acme Traders', 'Retail Shop', 'Supplier Co']);
    expect(rows[0]).toMatchObject({ group: 'Sundry Debtors', gstin: '27ABCDE1234F1Z5', abnormal: false });
    expect(rows[1].group).toBe('Sundry Debtors');
  });

  it('leaves out parties whose balance is zero', () => {
    const rows = partyLedgersFromTally([
      { name: 'Settled Party', parent: 'Sundry Debtors', closingBalance: 0, signedClosingBalance: 0 },
      { name: 'Open Party', parent: 'Sundry Debtors', closingBalance: 10, signedClosingBalance: 10 }
    ], groups, gstins);
    expect(rows.map(r => r.name)).toEqual(['Open Party']);
  });

  it('rolls balances back to the as-on date using movements after it', () => {
    expect(dayAfter('2027-03-31')).toBe('2027-04-01');
    const after = new Map([
      ['Acme Traders', { partyName: 'Acme Traders', vouchers: [{ isDebit: true, amount: 2000 }] }],
      ['Supplier Co', { partyName: 'Supplier Co', vouchers: [{ isDebit: false, amount: 300 }] }]
    ]);
    const net = netMovementByParty(after as any);
    const asOf = ledgersAsOf([
      { name: 'Acme Traders', parent: 'Sundry Debtors', closingBalance: 5000, signedClosingBalance: 5000 },
      { name: 'Supplier Co', parent: 'Sundry Creditors', closingBalance: 800, signedClosingBalance: -800 }
    ], net);
    const rows = partyLedgersFromTally(asOf, groups, gstins);
    expect(rows.find(r => r.name === 'Acme Traders')?.closingBalance).toBe(3000);
    expect(rows.find(r => r.name === 'Supplier Co')?.closingBalance).toBe(-500);
  });

  it('drops a party that was settled on the as-on date', () => {
    const net = netMovementByParty(new Map([['Settled', { partyName: 'Settled', vouchers: [{ isDebit: true, amount: 400 }] }]]) as any);
    const rows = partyLedgersFromTally(ledgersAsOf([
      { name: 'Settled', parent: 'Sundry Debtors', closingBalance: 400, signedClosingBalance: 400 }
    ], net), groups, gstins);
    expect(rows).toEqual([]);
  });

  it('attaches finalisation queries to the matching party, case-insensitive, and leaves others empty', () => {
    const rows = partyLedgersFromTally([
      { name: 'Acme Traders', parent: 'Sundry Debtors', closingBalance: 5000, signedClosingBalance: 5000 },
      { name: 'Supplier Co', parent: 'Sundry Creditors', closingBalance: 800, signedClosingBalance: -800 }
    ], groups, gstins);
    const out = attachPartyQueries(rows, [
      { partyName: 'ACME TRADERS', category: 'Duplicate Invoice Risk', severity: 'High', queryDescription: 'Same bill twice' },
      { partyName: 'Acme Traders', category: 'Small Balance Write-Off (< ₹500)', severity: 'Low', queryDescription: 'Residual' }
    ]);
    expect(out.find(r => r.name === 'Acme Traders')?.queries?.map(q => q.category)).toEqual(['Duplicate Invoice Risk', 'Small Balance Write-Off (< ₹500)']);
    expect(out.find(r => r.name === 'Supplier Co')?.queries).toEqual([]);
  });

  it('flags a debtor with a credit balance and a creditor with a debit balance', () => {
    const rows = partyLedgersFromTally([
      { name: 'Advance Customer', parent: 'Sundry Debtors', closingBalance: -2000, signedClosingBalance: -2000 },
      { name: 'Overpaid Vendor', parent: 'Sundry Creditors', closingBalance: 1500, signedClosingBalance: 1500 }
    ], groups, gstins);
    expect(rows.find(r => r.name === 'Advance Customer')).toMatchObject({ abnormal: true, abnormalReason: 'Credit balance (advance received)' });
    expect(rows.find(r => r.name === 'Overpaid Vendor')).toMatchObject({ abnormal: true, abnormalReason: 'Debit balance (excess paid)' });
  });
});
