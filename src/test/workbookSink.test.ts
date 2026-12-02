import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx-js-style';
import { captureWorkbooks, writeWorkbook, textToBase64 } from '@/lib/workbookSink';

describe('workbookSink', () => {
  it('captures written workbooks as base64 instead of downloading them', async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Party', 'Tax'], ['ABC', 10]]), 'Report');
    const captured = await captureWorkbooks(() => { writeWorkbook(wb, 'Monthly_Comparison.xlsx'); });
    expect(captured.map(c => c.name)).toEqual(['Monthly_Comparison.xlsx']);
    const back = XLSX.read(captured[0].base64, { type: 'base64' });
    expect(XLSX.utils.sheet_to_json(back.Sheets['Report'])).toEqual([{ Party: 'ABC', Tax: 10 }]);
  });

  it('encodes text to base64 correctly, including non-ASCII', () => {
    const text = '{"client":"Shri रामलाल"}';
    expect(Buffer.from(textToBase64(text), 'base64').toString('utf8')).toBe(text);
  });
});
