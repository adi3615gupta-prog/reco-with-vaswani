import { describe, it, expect } from 'vitest';
import { resolveInvoiceNumbers } from '@/lib/tallyInvoiceNo';

const row = (voucherNumber: string, invoiceNo: string, partyName = 'NS ENTERPRISES') => ({
  partyName,
  voucherNumber,
  invoiceNo,
});

describe('resolveInvoiceNumbers', () => {
  it('replaces a reference shared by several vouchers of one party with the voucher number', () => {
    // NS Enterprises case: Reference 120 is on the JV/GST/EXP and its Journal pair.
    const rows = [
      row('NE/SL/11', '120'),
      row('764', '120'),
      row('NE/SL/13', '120'),
      row('765', '120'),
      row('NE/SL/16', '120'),
      row('963', '120'),
    ];
    const out = resolveInvoiceNumbers(rows);
    expect(out.map(r => r.invoiceNo)).toEqual(['NE/SL/11', '764', 'NE/SL/13', '765', 'NE/SL/16', '963']);
  });

  it('keeps a reference that is unique to one voucher', () => {
    const rows = [row('PUR-1', 'SUP/2026/045'), row('PUR-2', 'SUP/2026/046')];
    expect(resolveInvoiceNumbers(rows).map(r => r.invoiceNo)).toEqual(['SUP/2026/045', 'SUP/2026/046']);
  });

  it('only looks inside one party, so the same reference for two parties is kept', () => {
    const rows = [row('PUR-1', '77', 'ABC TRADERS'), row('PUR-2', '77', 'XYZ SUPPLY')];
    expect(resolveInvoiceNumbers(rows).map(r => r.invoiceNo)).toEqual(['77', '77']);
  });

  it('leaves rows where the reference already equals the voucher number', () => {
    const rows = [row('NE/SL/11', 'NE/SL/11')];
    expect(resolveInvoiceNumbers(rows)).toEqual(rows);
  });
});
