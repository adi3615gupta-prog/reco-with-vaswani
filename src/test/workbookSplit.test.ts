import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx-js-style';
import { splitPortalWorkbook, GSTR2B_INPUT_SHEET_ROLES } from '@/lib/workbookSplit';

const makeWorkbook = (sheets: Record<string, string[][]>): ArrayBuffer => {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  }
  return XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
};

const toFile = (bytes: ArrayBuffer, name: string) => ({
  name,
  arrayBuffer: async () => bytes,
}) as unknown as File;

describe('splitPortalWorkbook (GSTR-2B workbook)', () => {
  it('splits B2B to primary and CDNR to Portal Adjustments, skipping other sheets', async () => {
    const bytes = makeWorkbook({
      B2B: [['Trade name', 'Invoice No'], ['ABC', 'INV-1']],
      CDNR: [['Trade name', 'Note No'], ['XYZ', 'CN-1']],
      ISD: [['GSTR-2B - ISD Invoices']],
      'B2B(Rejected)': [['GSTR-2B - B2B Invoices (Rejected)']],
    });
    let n = 0;
    const result = await splitPortalWorkbook(toFile(bytes, 'GSTR2B_Summary.xlsx'), GSTR2B_INPUT_SHEET_ROLES, () => `id${++n}`);

    expect(result).not.toBeNull();
    expect(result!.items.map(i => [i.sheet, i.docType, i.file.name])).toEqual([
      ['B2B', 'primary', 'GSTR2B_Summary - B2B.xlsx'],
      ['CDNR', 'debit_note', 'GSTR2B_Summary - CDNR.xlsx'],
    ]);
    expect(result!.skipped).toEqual(['ISD', 'B2B(Rejected)']);
  });

  it('returns null when the workbook has none of the recognised sheets', async () => {
    const bytes = makeWorkbook({ Sheet1: [['a', 'b']] });
    expect(await splitPortalWorkbook(toFile(bytes, 'other.xlsx'), GSTR2B_INPUT_SHEET_ROLES, () => 'x')).toBeNull();
  });

  it('ignores non-workbook files', async () => {
    const f = { name: 'data.csv', arrayBuffer: async () => new ArrayBuffer(0) } as unknown as File;
    expect(await splitPortalWorkbook(f, GSTR2B_INPUT_SHEET_ROLES, () => 'x')).toBeNull();
  });
});
