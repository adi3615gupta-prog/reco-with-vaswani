import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx-js-style';
import { buildSnapshotFiles, makeSnapshotStamp, snapshotFileName } from '@/lib/tallySnapshot';
import {
  sanitizeCompanyName,
  isValidStamp,
  isValidFileName,
  uniqueFolder,
} from '../../tally_snapshot_routes.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

const voucher = (voucherType: string, voucherNumber: string) => ({
  voucherType,
  originalVoucherType: voucherType,
  voucherNumber,
  date: '2026-06-11',
  partyName: 'NS ENTERPRISES',
  gstin: '27CBKPC5204K1ZQ',
  invoiceNo: 'NE/SL/11',
  igst: 0,
  cgst: 66906,
  sgst: 66906,
  taxableValue: 743400,
  totalAmount: 877212,
  igstLedger: '',
  cgstLedger: 'CGST',
  sgstLedger: 'SGST',
}) as any;

describe('snapshot file names', () => {
  it('names files by voucher type and strips unsafe characters', () => {
    expect(snapshotFileName('Debit Note')).toBe('Debit Note.xlsx');
    expect(snapshotFileName('Purchase/Bill')).toBe('PurchaseBill.xlsx');
    expect(snapshotFileName('')).toBe('Other.xlsx');
  });

  it('makes a YYYY-MM-DD_HH-mm stamp', () => {
    expect(makeSnapshotStamp(new Date(2026, 11, 2, 9, 5))).toBe('2026-12-02_09-05');
  });
});

describe('buildSnapshotFiles', () => {
  it('creates one workbook per voucher type with the right rows', () => {
    const files = buildSnapshotFiles([
      voucher('Purchase', 'P-1'),
      voucher('Journal', 'NE/SL/11'),
      voucher('Purchase', 'P-2'),
      voucher('Payment', 'PAY-1'),
    ]);
    expect(files.map(f => f.name).sort()).toEqual(['Journal.xlsx', 'Payment.xlsx', 'Purchase.xlsx']);

    const purchase = files.find(f => f.name === 'Purchase.xlsx')!;
    const wb = XLSX.read(purchase.base64, { type: 'base64' });
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]]);
    expect(rows).toHaveLength(2);
    expect(rows[0]['Voucher No']).toBe('P-1');
    expect(rows[0]['Month']).toBe('June');
    expect(rows[0]['Invoice No']).toBe('NE/SL/11');
  });
});

describe('snapshot folder rules (server helpers)', () => {
  it('cleans company names for folder use', () => {
    expect(sanitizeCompanyName('DYP INFRAPROJECTS PVT.LTD.')).toBe('DYP INFRAPROJECTS PVT.LTD');
    expect(sanitizeCompanyName('A/B:C*?')).toBe('A_B_C__');
    expect(sanitizeCompanyName('   ')).toBe('');
    expect(sanitizeCompanyName('../../etc')).not.toContain('/');
  });

  it('accepts only the stamp format', () => {
    expect(isValidStamp('2026-12-02_09-05')).toBe(true);
    expect(isValidStamp('2026-12-02 09:05')).toBe(false);
    expect(isValidStamp('../x')).toBe(false);
  });

  it('accepts only plain xlsx file names', () => {
    expect(isValidFileName('Purchase.xlsx')).toBe(true);
    expect(isValidFileName('Debit Note.xlsx')).toBe(true);
    expect(isValidFileName('../evil.xlsx')).toBe(false);
    expect(isValidFileName('Purchase.exe')).toBe(false);
  });

  it('never reuses an existing folder (adds _2, _3)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snap-'));
    const first = uniqueFolder(dir, '2026-12-02_09-05');
    fs.mkdirSync(first);
    const second = uniqueFolder(dir, '2026-12-02_09-05');
    expect(path.basename(second)).toBe('2026-12-02_09-05_2');
    fs.mkdirSync(second);
    expect(path.basename(uniqueFolder(dir, '2026-12-02_09-05'))).toBe('2026-12-02_09-05_3');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('snapshot workbook formatting', () => {
  it('styles the header row and sets column widths like the Tally export', () => {
    const [file] = buildSnapshotFiles([voucher('Purchase', 'P-1')]);
    const wb = XLSX.read(file.base64, { type: 'base64', cellStyles: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    expect(ws['A1'].s.fgColor.rgb).toBe('0F172A');
    expect(ws['!cols'][5].wch).toBe(30);
  });
});

import { booksRoleFor } from '@/lib/tallySnapshot';

describe('snapshot files to reco Books roles', () => {
  it('maps purchase side for input and sales side for output', () => {
    expect(booksRoleFor('Purchase.xlsx', 'input')).toBe('primary');
    expect(booksRoleFor('Debit Note.xlsx', 'input')).toBe('debit_note');
    expect(booksRoleFor('Sales.xlsx', 'output')).toBe('primary');
    expect(booksRoleFor('Credit Note.xlsx', 'output')).toBe('credit_note');
  });

  it('loads Journal only in Input mode (journals are never output-side)', () => {
    expect(booksRoleFor('Journal.xlsx', 'input')).toBe('journal');
    expect(booksRoleFor('Journal.xlsx', 'output')).toBeNull();
  });

  it('skips files that do not belong to the mode', () => {
    expect(booksRoleFor('Sales.xlsx', 'input')).toBeNull();
    expect(booksRoleFor('Purchase.xlsx', 'output')).toBeNull();
    expect(booksRoleFor('Payment.xlsx', 'input')).toBeNull();
  });
});
