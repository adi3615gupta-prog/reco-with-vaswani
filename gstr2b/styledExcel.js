import * as xlsxModule from 'xlsx';
import ExcelJS from 'exceljs';
const XLSX = xlsxModule.default || xlsxModule;

/**
 * styledExcel — turns a SheetJS workbook (built by generateGstr2bFullYearWorkbook) into a formatted .xlsx.
 *
 * Formatting applied (no cell merges are ever created — ZERO MERGE rule):
 *  - Sheet title / metadata rows: bold
 *  - Column header rows (text row followed by a data row): bold, light fill, wrapped, borders
 *  - Numbers: #,##0.00 (Indian-style grouping is applied by Excel's locale)
 *  - Column widths sized from content (clamped)
 *  - Header row frozen so it stays visible while scrolling
 */

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCE6F1' } };
const TITLE_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3864' } };
const BORDER_THIN = {
    top: { style: 'thin', color: { argb: 'FFBFBFBF' } },
    left: { style: 'thin', color: { argb: 'FFBFBFBF' } },
    bottom: { style: 'thin', color: { argb: 'FFBFBFBF' } },
    right: { style: 'thin', color: { argb: 'FFBFBFBF' } }
};
const NUMBER_FORMAT = '#,##0.00;[Red]-#,##0.00;"-"';
const MAX_SCAN_ROWS = 400;

const isText = (v) => typeof v === 'string' && v.trim() !== '';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function cellValue(ws, r, c) {
    const addr = XLSX.utils.encode_cell({ r, c });
    const cell = ws[addr];
    if (!cell) return null;
    return cell.v === undefined ? null : cell.v;
}

/** Row helpers: count text and number cells in one row. */
function rowKinds(ws, range, r) {
    let texts = 0;
    let nums = 0;
    let any = 0;
    for (let c = range.s.c; c <= range.e.c; c++) {
        const v = cellValue(ws, r, c);
        if (v === null) continue;
        any++;
        if (isNum(v)) nums++;
        else if (isText(v)) texts++;
    }
    return { texts, nums, any };
}

/**
 * A header row = only text labels (no numbers), at least 3 of them, and the next non-empty
 * row below (within 3 rows) is a data row that contains numbers.
 */
function findHeaderRows(ws, range) {
    const headers = new Set();
    const lastRow = Math.min(range.e.r, MAX_SCAN_ROWS);
    for (let r = range.s.r; r <= lastRow; r++) {
        const k0 = rowKinds(ws, range, r);
        if (k0.nums > 0 || k0.texts < 3) continue;
        for (let k = r + 1; k <= Math.min(r + 4, range.e.r); k++) {
            const kk = rowKinds(ws, range, k);
            if (kk.any === 0) continue; // skip blank spacer rows
            if (kk.nums > 0) headers.add(r);
            break;
        }
    }
    return headers;
}

function columnWidths(ws, range) {
    const widths = [];
    const lastRow = Math.min(range.e.r, MAX_SCAN_ROWS);
    for (let c = range.s.c; c <= range.e.c; c++) {
        let w = 8;
        for (let r = range.s.r; r <= lastRow; r++) {
            const v = cellValue(ws, r, c);
            if (v === null) continue;
            const text = isNum(v) ? v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : String(v);
            // Long titles spanning columns should not widen column A
            if (c === range.s.c && text.length > 40) continue;
            w = Math.max(w, Math.min(text.length + 2, 45));
        }
        widths[c] = Math.min(Math.max(w, 9), 45);
    }
    return widths;
}

/**
 * Builds a formatted ExcelJS workbook from a SheetJS workbook. Values are copied as-is.
 */
export async function styleSheetJsWorkbook(sjWb) {
    const out = new ExcelJS.Workbook();
    out.created = new Date();

    for (const name of sjWb.SheetNames) {
        const ws = sjWb.Sheets[name];
        if (!ws || !ws['!ref']) {
            out.addWorksheet(name.slice(0, 31));
            continue;
        }
        // (empty sheets are added above; styled sheets below)
        const range = XLSX.utils.decode_range(ws['!ref']);
        const sheet = out.addWorksheet(name.slice(0, 31));
        const headerRows = findHeaderRows(ws, range);
        const titleRow = range.s.r; // first row of the sheet is the sheet title / banner

        const widths = columnWidths(ws, range);
        for (let c = range.s.c; c <= range.e.c; c++) {
            sheet.getColumn(c - range.s.c + 1).width = widths[c];
        }

        for (let r = range.s.r; r <= range.e.r; r++) {
            const row = sheet.getRow(r - range.s.r + 1);
            const isHeader = headerRows.has(r);
            const isTitle = r === titleRow && isText(cellValue(ws, r, range.s.c));

            for (let c = range.s.c; c <= range.e.c; c++) {
                const v = cellValue(ws, r, c);
                if (v === null) continue;
                const cell = row.getCell(c - range.s.c + 1);
                cell.value = v;

                if (isTitle) {
                    cell.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
                    cell.fill = TITLE_FILL;
                } else if (isHeader) {
                    cell.font = { bold: true, size: 10 };
                    cell.fill = HEADER_FILL;
                    cell.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' };
                    cell.border = BORDER_THIN;
                } else if (isNum(v)) {
                    cell.numFmt = NUMBER_FORMAT;
                    cell.alignment = { horizontal: 'right' };
                } else if (isText(v) && /:\s*$|^(Dealer Name|GSTIN|FinYear|GENERATED)/i.test(v.trim())) {
                    cell.font = { bold: true };
                }
            }

            if (isHeader) row.height = 30;
        }

        // Freeze everything above the first header row (or the first row if none found)
        const firstHeader = headerRows.size ? Math.min(...headerRows) : null;
        if (firstHeader !== null) {
            sheet.views = [{ state: 'frozen', xSplit: 0, ySplit: firstHeader - range.s.r + 1, topLeftCell: `A${firstHeader - range.s.r + 2}` }];
        }
    }

    return out;
}

/** Returns an .xlsx Buffer with the formatting above. */
export async function sheetJsWorkbookToStyledBuffer(sjWb) {
    const styled = await styleSheetJsWorkbook(sjWb);
    return Buffer.from(await styled.xlsx.writeBuffer());
}

/** Writes a formatted .xlsx file to disk. */
export async function writeStyledWorkbookFile(sjWb, filePath) {
    const styled = await styleSheetJsWorkbook(sjWb);
    await styled.xlsx.writeFile(filePath);
    return filePath;
}
