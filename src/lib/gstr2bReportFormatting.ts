import XLSXStyle from 'xlsx-js-style';
import JSZip from 'jszip';

const XLSX: any = (XLSXStyle as any).default || XLSXStyle;

// Styling for the GSTR-2B report workbooks (applied after the cells are written).
// Only cell styles, number formats, column widths, freeze panes and a filter are added; no merges.

const THIN = { style: 'thin', color: { rgb: 'BFBFBF' } };
const BORDER = { top: THIN, bottom: THIN, left: THIN, right: THIN };

const TITLE_STYLE = { font: { bold: true, sz: 13, color: { rgb: '1F4E78' } } };
const LABEL_STYLE = { font: { bold: true, sz: 10 } };
const HEADER_STYLE = {
  font: { bold: true, sz: 10, color: { rgb: 'FFFFFF' } },
  fill: { patternType: 'solid', fgColor: { rgb: '1F4E78' } },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: BORDER
};
const BODY_STYLE = { font: { sz: 10 }, border: BORDER };

const MONEY_FMT = '#,##0.00';
const RATE_FMT = '0.00';
const DATE_FMT = 'dd/mm/yyyy';

const HEADER_KEYS = ['Period', 'Section', 'Sr.No'];
const MONEY_HEADER = /(value|taxable|igst|cgst|sgst|cess|amount)/i;
const RATE_HEADER = /tax rate/i;

function decodeRange(ws: any) {
  return XLSX.utils.decode_range(ws['!ref'] || 'A1:A1');
}

function findHeaderRow(ws: any, range: any): number {
  for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 30); r++) {
    const cell = ws[XLSX.utils.encode_cell({ r, c: range.s.c })];
    if (cell && HEADER_KEYS.includes(String(cell.v ?? '').trim())) return r;
  }
  return -1;
}

function formatSheet(ws: any): void {
  if (!ws || !ws['!ref']) return;
  const range = decodeRange(ws);
  const headerRow = findHeaderRow(ws, range);
  if (headerRow < 0) return;

  // Header labels for each column
  const headers: string[] = [];
  for (let c = range.s.c; c <= range.e.c; c++) {
    const cell = ws[XLSX.utils.encode_cell({ r: headerRow, c })];
    headers[c] = cell ? String(cell.v ?? '').trim() : '';
  }

  for (let r = range.s.r; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (!cell) continue;
      if (r < headerRow) {
        cell.s = r === 0 ? TITLE_STYLE : (c === range.s.c ? LABEL_STYLE : { font: { sz: 10 } });
      } else if (r === headerRow) {
        cell.s = HEADER_STYLE;
      } else {
        cell.s = BODY_STYLE;
        const h = headers[c] || '';
        if (cell.t === 'd') {
          cell.z = DATE_FMT;
        } else if (cell.t === 'n') {
          if (RATE_HEADER.test(h)) cell.z = RATE_FMT;
          else if (MONEY_HEADER.test(h)) cell.z = MONEY_FMT;
        }
      }
    }
  }

  // Column widths from the content (header and first 400 data rows)
  const cols: any[] = [];
  for (let c = range.s.c; c <= range.e.c; c++) {
    let w = Math.max(10, Math.min(40, (headers[c] || '').length + 2));
    for (let r = headerRow + 1; r <= Math.min(range.e.r, headerRow + 400); r++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (!cell || cell.v === null || cell.v === undefined) continue;
      const text = cell.t === 'd' ? 'dd/mm/yyyy' : String(cell.v);
      w = Math.max(w, Math.min(45, text.length + 2));
    }
    cols[c] = { wch: w };
  }
  ws['!cols'] = cols;

  // Taller header row, wrapped labels
  ws['!rows'] = ws['!rows'] || [];
  ws['!rows'][headerRow] = { hpt: 30 };

  // Freeze everything above the data, and filter the table
  // The writer ignores !views, so the freeze is written into the sheet XML in buildStyledXlsxBytes
  ws['!freezeRow'] = headerRow + 1;
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: headerRow, c: range.s.c }, e: { r: range.e.r, c: range.e.c } }) };
}

/** Applies the report formatting to every sheet of the workbook, in place. */
export function formatReportWorkbook(wb: any): any {
  for (const name of wb.SheetNames) {
    formatSheet(wb.Sheets[name]);
  }
  return wb;
}

/**
 * Workbook bytes with styles, the frozen header row and the filter.
 * xlsx-js-style does not write freeze panes, so the pane element is added to each sheet's XML here.
 */
export async function buildStyledXlsxBytes(wb: any): Promise<Uint8Array> {
  const data = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const zip = await JSZip.loadAsync(data);
  for (let i = 0; i < wb.SheetNames.length; i++) {
    const freezeRow = wb.Sheets[wb.SheetNames[i]]['!freezeRow'];
    const path = `xl/worksheets/sheet${i + 1}.xml`;
    const file = zip.file(path);
    if (!file || !freezeRow) continue;
    const xml = await file.async('string');
    const updated = xml.replace(
      /<sheetView([^>]*?)\/>/,
      `<sheetView$1><pane ySplit="${freezeRow}" topLeftCell="A${freezeRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView>`
    );
    zip.file(path, updated);
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/** Saves the styled workbook as a browser download. */
export async function writeStyledWorkbook(wb: any, fileName: string): Promise<void> {
  const bytes = await buildStyledXlsxBytes(wb);
  const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
