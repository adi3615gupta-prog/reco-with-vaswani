/**
 * Builds the Excel files for one Tally snapshot: one workbook per voucher type,
 * named by the type (Purchase.xlsx, Journal.xlsx, Sales.xlsx ...).
 * Same columns as the Tally Direct Import export, so the GST reco can read them.
 */
import * as XLSX from 'xlsx-js-style';
import type { TallyFlatVoucher } from '@/lib/tallyApi';

export interface SnapshotFile {
  name: string;
  base64: string;
}

const HEADERS = [
  'Voucher Type', 'Voucher Alias', 'Voucher No', 'Date', 'Month', 'Party Name', 'GSTIN',
  'Invoice No', 'IGST', 'CGST', 'SGST',
  'Taxable Value', 'Total Amount',
  'IGST Ledger', 'CGST Ledger', 'SGST Ledger',
];

// Same widths and header look as the Tally Direct Import Excel export.
const COLUMN_WIDTHS = [15, 15, 14, 12, 12, 30, 18, 18, 12, 12, 12, 14, 14, 20, 20, 20];

const styleHeader = (ws: XLSX.WorkSheet, count: number) => {
  for (let c = 0; c < count; c++) {
    const ref = XLSX.utils.encode_cell({ c, r: 0 });
    if (!ws[ref]) continue;
    ws[ref].s = {
      font: { bold: true, color: { rgb: 'FFFFFF' } },
      fill: { fgColor: { rgb: '0F172A' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: {
        top: { style: 'thin', color: { rgb: '1E293B' } },
        bottom: { style: 'thin', color: { rgb: '1E293B' } },
        left: { style: 'thin', color: { rgb: '1E293B' } },
        right: { style: 'thin', color: { rgb: '1E293B' } },
      },
    };
  }
};

const MONTHS =['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const monthName = (dateStr: string) => {
  const parts = dateStr.split('-');
  const m = parts.length === 3 ? parseInt(parts[1], 10) : NaN;
  return m >= 1 && m <= 12 ? MONTHS[m - 1] : '';
};

/** Safe file name from a voucher type, e.g. "Debit Note" -> "Debit Note.xlsx". */
export function snapshotFileName(voucherType: string): string {
  const clean = (voucherType || '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim();
  return `${clean || 'Other'}.xlsx`;
}

/** Local time stamp for folder names: YYYY-MM-DD_HH-mm. */
export function makeSnapshotStamp(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}`;
}

export function buildSnapshotFiles(vouchers: TallyFlatVoucher[]): SnapshotFile[] {
  const byType = new Map<string, TallyFlatVoucher[]>();
  for (const v of vouchers) {
    const type = v.voucherType || 'Other';
    byType.set(type, [...(byType.get(type) ?? []), v]);
  }

  const files: SnapshotFile[] = [];
  for (const [type, rows] of byType) {
    const aoa = [
      HEADERS,
      ...rows.map(v => [
        v.voucherType, v.originalVoucherType || '', v.voucherNumber, v.date, monthName(v.date), v.partyName, v.gstin,
        v.invoiceNo, v.igst, v.cgst, v.sgst,
        v.taxableValue, v.totalAmount,
        v.igstLedger || '', v.cgstLedger || '', v.sgstLedger || '',
      ]),
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = COLUMN_WIDTHS.map(wch => ({ wch }));
    styleHeader(ws, HEADERS.length);
    ws['!freeze'] = { xSplit: 0, ySplit: 1 };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, snapshotFileName(type).replace('.xlsx', '').slice(0, 31));
    const base64 = XLSX.write(wb, { bookType: 'xlsx', type: 'base64', cellStyles: true }) as string;
    files.push({ name: snapshotFileName(type), base64 });
  }
  return files;
}

export type ReconMode = 'input' | 'output';
export type BooksRole = 'primary' | 'journal' | 'debit_note' | 'credit_note';

/**
 * Which Books role a snapshot file gets in the GST reco.
 * Input (purchase): Purchase -> primary, Debit Note -> debit_note, Journal -> journal.
 * Output (sales): Sales -> primary, Credit Note -> credit_note, Journal -> journal.
 * Journal is loaded in both modes; the engine uses only its GST side (phase 3).
 * Returns null for files that do not belong to the mode (skipped and reported).
 */
export function booksRoleFor(fileName: string, mode: ReconMode): BooksRole | null {
  const type = fileName.replace(/\.xlsx$/i, '').trim().toLowerCase();
  if (mode === 'input') {
    if (type === 'purchase') return 'primary';
    if (type === 'debit note') return 'debit_note';
    if (type === 'journal') return 'journal';
    return null;
  }
  if (type === 'sales') return 'primary';
  if (type === 'credit note') return 'credit_note';
  return null;
}
