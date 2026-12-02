import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx-js-style';
import { buildColumnarVoucherTable, buildLedgerImportWorkbook } from '@/lib/tallyLedgerExport';
import type { LedgerVoucherEntry } from '@/lib/tallyApi';

// Sales voucher 101: party Dr 1180, Sales Cr 1000, Output CGST Cr 180.
const salesLines = [
  { ledgerName: 'Asha Traders', signedAmount: 1180 },
  { ledgerName: 'Sales', signedAmount: -1000 },
  { ledgerName: 'Output CGST', signedAmount: -180 },
];
// Receipt voucher 7: party Cr 1180, HDFC Bank Dr 1180.
const receiptLines = [
  { ledgerName: 'Asha Traders', signedAmount: -1180 },
  { ledgerName: 'HDFC Bank', signedAmount: 1180 },
];

const entries: LedgerVoucherEntry[] = [
  { date: '2026-04-05', voucherNumber: '101', voucherType: 'Sales', partyName: 'Asha Traders', debit: 1180, credit: 0, narration: 'Invoice 101', ledgerName: 'Asha Traders', voucherLedgers: salesLines },
  { date: '2026-04-05', voucherNumber: '101', voucherType: 'Sales', partyName: 'Asha Traders', debit: 0, credit: 1000, narration: '', ledgerName: 'Sales', voucherLedgers: salesLines },
  { date: '2026-04-05', voucherNumber: '101', voucherType: 'Sales', partyName: 'Asha Traders', debit: 0, credit: 180, narration: '', ledgerName: 'Output CGST', voucherLedgers: salesLines },
  { date: '2026-04-09', voucherNumber: '7', voucherType: 'Receipt', partyName: 'Asha Traders', debit: 0, credit: 1180, narration: 'Part payment', ledgerName: 'Asha Traders', voucherLedgers: receiptLines },
  { date: '2026-04-09', voucherNumber: '7', voucherType: 'Receipt', partyName: 'Asha Traders', debit: 1180, credit: 0, narration: '', ledgerName: 'HDFC Bank', voucherLedgers: receiptLines },
];
const ledgers = ['Asha Traders', 'Sales', 'Output CGST', 'HDFC Bank'];

describe('columnar ledger voucher table (Tally F8 view)', () => {
  it('shows one row per voucher with the counterparty under Particulars', () => {
    const t = buildColumnarVoucherTable(entries, ledgers);
    expect(t.headers).toEqual(['Date', 'Particulars', 'Voucher Type', 'Voucher No.', 'Gross Total', 'Sales', 'Output CGST', 'HDFC Bank', 'Narration']);
    expect(t.rows).toHaveLength(2);
    expect(t.rows[0]).toEqual(['2026-04-05', 'Asha Traders', 'Sales', '101', 1180, -1000, -180, '', 'Invoice 101']);
    expect(t.rows[1]).toEqual(['2026-04-09', 'Asha Traders', 'Receipt', '7', -1180, '', '', 1180, 'Part payment']);
  });

  it('does not make the counterparty a ledger column', () => {
    const t = buildColumnarVoucherTable(entries, ledgers);
    expect(t.headers).not.toContain('Asha Traders');
  });

  it('totals Gross Total and each ledger column across vouchers', () => {
    const t = buildColumnarVoucherTable(entries, ledgers);
    expect(t.totalRow).toEqual(['', '', '', 'Grand Total', 0, -1000, -180, 1180, '']);
  });

  it('keeps every ledger of the voucher, including ones not selected', () => {
    const onlyParty = [entries[0]];
    const t = buildColumnarVoucherTable(onlyParty, ['Asha Traders']);
    expect(t.headers).toContain('Sales');
    expect(t.headers).toContain('Output CGST');
  });
});

describe('buildLedgerImportWorkbook layout option', () => {
  const balances = new Map();

  it('keeps the standard Ledger Vouchers sheet by default', () => {
    const wb = buildLedgerImportWorkbook({
      companyName: 'Test Co', fromDate: '2026-04-01', toDate: '2027-03-31',
      selectedLedgerNames: ledgers, entries, balances,
    });
    expect(wb.SheetNames[0]).toBe('Ledger Vouchers');
  });

  it('replaces the first sheet with Columnar Vouchers when columnar is picked', () => {
    const wb = buildLedgerImportWorkbook({
      companyName: 'Test Co', fromDate: '2026-04-01', toDate: '2027-03-31',
      selectedLedgerNames: ledgers, entries, balances, layout: 'columnar',
    });
    expect(wb.SheetNames[0]).toBe('Columnar Vouchers');
    expect(wb.SheetNames).not.toContain('Ledger Vouchers');
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Columnar Vouchers'], { header: 1 });
    // title, period, blank, header, 2 voucher rows, grand total
    expect(rows).toHaveLength(7);
    expect(rows[6][3]).toBe('Grand Total');
  });
});
