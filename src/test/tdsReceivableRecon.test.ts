import { describe, it, expect } from 'vitest';
import { buildTdsBooks, parse26AS, compareTds, suggestTdsLedgers, tdsPartyKey } from '../lib/tdsReceivableRecon';

const LEDGER = 'TDS Receivable';
const ledgerParents = new Map([['HDFC BANK', 'Bank Accounts']]);
const groupParents = new Map<string, string>([['BANK ACCOUNTS', '']]);

const receipt = (party: string, gross: number, tds: number, bank = gross - tds) => ({
  date: '2026-06-10',
  voucherType: 'Receipt',
  voucherNumber: '1',
  entries: [
    { ledgerName: 'HDFC Bank', amount: bank, isDebit: true },
    { ledgerName: LEDGER, amount: tds, isDebit: true },
    { ledgerName: party, amount: gross, isDebit: false },
  ],
});

describe('TDS receivable: books side', () => {
  it('assigns each receipt TDS to the party it was deducted from', () => {
    const books = buildTdsBooks([receipt('Acme Traders', 100000, 10000), receipt('Acme Traders', 50000, 5000)], LEDGER, ledgerParents, groupParents, 1);
    expect(books.ledgerName).toBe(LEDGER);
    expect(books.total).toBe(15000);
    expect(books.byParty[tdsPartyKey('Acme Traders')].amount).toBe(15000);
    expect(books.byParty[tdsPartyKey('Acme Traders')].name).toBe('Acme Traders');
  });

  it('nets a TDS reversal off the party', () => {
    const reversal = {
      date: '2026-07-01',
      voucherType: 'Journal',
      voucherNumber: '2',
      entries: [
        { ledgerName: LEDGER, amount: 2000, isDebit: false },
        { ledgerName: 'Acme Traders', amount: 2000, isDebit: true },
      ],
    };
    const books = buildTdsBooks([receipt('Acme Traders', 100000, 10000), reversal], LEDGER, ledgerParents, groupParents, 1);
    expect(books.total).toBe(8000);
  });

  it('reads only the ledger picked, not other TDS-looking ledgers', () => {
    const other = { ...receipt('Acme Traders', 100000, 10000), entries: [
      { ledgerName: 'HDFC Bank', amount: 90000, isDebit: true },
      { ledgerName: 'TDS Recoverable FY25', amount: 10000, isDebit: true },
      { ledgerName: 'Acme Traders', amount: 100000, isDebit: false },
    ] };
    expect(buildTdsBooks([other], LEDGER, ledgerParents, groupParents, 1).total).toBe(0);
    expect(buildTdsBooks([other], 'TDS Recoverable FY25', ledgerParents, groupParents, 1).total).toBe(10000);
  });

  it('still finds the party when the scan puts both sides on the same side', () => {
    const sameSide = {
      date: '2026-06-12',
      voucherType: 'Journal',
      voucherNumber: '5',
      entries: [
        { ledgerName: LEDGER, amount: 3000, isDebit: true },
        { ledgerName: 'Acme Traders', amount: 3000, isDebit: true },
        { ledgerName: 'HDFC Bank', amount: 3000, isDebit: false },
      ],
    };
    const books = buildTdsBooks([sameSide], LEDGER, ledgerParents, groupParents, 1);
    expect(books.byParty[tdsPartyKey('Acme Traders')]?.amount).toBe(3000);
  });

  it('ignores vouchers without the picked ledger', () => {
    const sale = { date: '2026-06-01', voucherType: 'Sales', voucherNumber: '3', entries: [{ ledgerName: 'Acme Traders', amount: 500, isDebit: true }, { ledgerName: 'Sales', amount: 500, isDebit: false }] };
    expect(buildTdsBooks([sale], LEDGER, ledgerParents, groupParents, 1).total).toBe(0);
  });
});

describe('TDS receivable: ledger dropdown order', () => {
  it('puts TDS receivable-looking ledgers first, then A to Z', () => {
    expect(suggestTdsLedgers(['Sales', 'TDS Receivable', 'Rent', 'TDS Recoverable', 'Rent'])).toEqual(['TDS Receivable', 'TDS Recoverable', 'Rent', 'Sales']);
  });
});

describe('TDS receivable: Form 26AS side', () => {
  it('finds the header below title lines and sums tax per deductor', () => {
    const rows: unknown[][] = [
      ['Form 26AS - Part A'],
      ['PAN', 'ABCDE1234F'],
      ['Sr', 'Name of Deductor', 'TAN of Deductor', 'Amount Paid', 'Tax Deducted'],
      [1, 'ACME TRADERS PVT LTD', 'DELA12345B', '1,00,000', '10,000'],
      [2, 'Acme Traders Pvt Ltd', 'DELA12345B', '50,000', '5,000'],
      [3, 'Beta Corp', 'MUMB12345C', '20,000', '2,000'],
      ['', 'Total', '', '1,70,000', '17,000'],
    ];
    const { total, byParty } = parse26AS(rows);
    expect(total).toBe(17000);
    expect(byParty[tdsPartyKey('ACME TRADERS PVT LTD')].amount).toBe(15000);
    expect(byParty[tdsPartyKey('Beta Corp')].amount).toBe(2000);
  });

  it('throws when the sheet has no name and tax columns', () => {
    expect(() => parse26AS([['Random', 'Table'], [1, 2]])).toThrow(/Name and Tax Deducted/);
  });
});

describe('TDS receivable: comparison', () => {
  it('shows the difference per party and keeps parties present on one side only', () => {
    const books = buildTdsBooks([receipt('Acme Traders', 100000, 10000), receipt('Gamma LLP', 20000, 2000)], LEDGER, ledgerParents, groupParents, 1).byParty;
    const { byParty: as26 } = parse26AS([
      ['Name of Deductor', 'Tax Deducted'],
      ['Acme Traders', '8,000'],
      ['Beta Corp', '2,000'],
    ]);
    const rows = compareTds(books, as26);
    const acme = rows.find(r => r.key === tdsPartyKey('Acme Traders'));
    expect(acme?.diff).toBe(2000);
    expect(rows.find(r => r.key === tdsPartyKey('Gamma LLP'))?.as26).toBe(0);
    expect(rows.find(r => r.key === tdsPartyKey('Beta Corp'))?.books).toBe(0);
    expect(rows[0].key).toBe(tdsPartyKey('Acme Traders'));
  });
});
