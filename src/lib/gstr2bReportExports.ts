import * as XLSX from 'xlsx';
import { formatReportWorkbook, writeStyledWorkbook } from './gstr2bReportFormatting';
import {
  generateGstr2bFullYearWorkbook,
  type WorkbookLayoutOptions,
  formatPeriodLabel,
  formatPosLabel,
  formatInvoiceTypeLabel,
  formatFinYearLabel,
  formatGeneratedTimestamp,
  toExcelDateCell,
  type Gstr2bExportInvoice
} from './gstr2bFullYearExport';

/**
 * TaxPower-style GSTR-2B reports built from the stored invoices.
 *  - currentYearInv             invoices dated inside the FY
 *  - prevYearInCurrentYear      invoices dated in the previous FY but shown in this FY's periods
 *  - shownNextPeriod            invoices whose 2B period is later than the invoice month
 *  - originalWithNextFy         this FY's invoices + next-FY-reported invoices dated inside this FY
 *  - amendedSummary             amended (B2BA) invoices with their original and amended periods
 */
export type TaxPowerReportKey =
  | 'currentYearInv'
  | 'prevYearInCurrentYear'
  | 'shownNextPeriod'
  | 'originalWithNextFy'
  | 'amendedSummary';

export const TAXPOWER_REPORTS: { key: TaxPowerReportKey; label: string; file: string }[] = [
  { key: 'currentYearInv', label: 'Current year invoices', file: 'CurrentYearInv' },
  { key: 'prevYearInCurrentYear', label: 'Previous year invoices in current year', file: 'PrevYearInvoicesInCurrentYear' },
  { key: 'shownNextPeriod', label: 'Invoices shown in next period', file: 'InvoicesShownNextPeriod' },
  { key: 'originalWithNextFy', label: 'Section wise summary (incl. next-FY reported)', file: 'SectionWiseSummaryAllInvoices_Original' },
  { key: 'amendedSummary', label: 'Invoices amended summary', file: 'InvoicesAmended_Summary' }
];

/** Per-report layout, matching each TaxPower file's own cell style. */
const LAYOUT_BY_KEY: Record<TaxPowerReportKey, WorkbookLayoutOptions> = {
  currentYearInv: { periodSeparator: ', ', filingPeriodNumeric: true },
  prevYearInCurrentYear: { periodSeparator: ',', filingPeriodNumeric: false, sheets: ['B2B', 'CDNR', 'ISD', 'IMPG', 'IMPGSEZ'] },
  shownNextPeriod: { periodSeparator: ', ' },
  originalWithNextFy: { periodSeparator: ',', filingPeriodNumeric: false },
  amendedSummary: { periodSeparator: ', ' }
};

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

function round2(num: any): number {
  return Math.round((Number(num) || 0) * 100) / 100;
}

/** Financial year bounds, e.g. "2026-27" -> 1 Apr 2026 .. 31 Mar 2027. */
export function fyRange(fy: string): { startYear: number; start: Date; end: Date } {
  const startYear = parseInt((String(fy).match(/\d{4}/) || ['2026'])[0], 10);
  return {
    startYear,
    start: new Date(startYear, 3, 1),
    end: new Date(startYear + 1, 2, 31, 23, 59, 59, 999)
  };
}

/** Next financial year label: "2026-27" -> "2027-28". */
export function nextFyLabel(fy: string): string {
  const { startYear } = fyRange(fy);
  return `${startYear + 1}-${String((startYear + 2) % 100).padStart(2, '0')}`;
}

function invDate(v: any): Date | null {
  const d = toExcelDateCell(v);
  return d instanceof Date ? d : null;
}

/** year*12 + month index, for comparing months. */
function monthKeyOfDate(d: Date): number {
  return d.getFullYear() * 12 + d.getMonth();
}

/** "October, 2026" -> year*12 + month index. */
function monthKeyOfLabel(label: string): number | null {
  const m = label.match(/^([A-Za-z]+),\s*(\d{4})$/);
  if (!m) return null;
  const idx = MONTHS.findIndex(x => x.toLowerCase() === m[1].toLowerCase());
  return idx < 0 ? null : Number(m[2]) * 12 + idx;
}

function periodKey(inv: Gstr2bExportInvoice): number | null {
  return monthKeyOfLabel(formatPeriodLabel(inv.return_period, inv.idt));
}

function isSection(inv: Gstr2bExportInvoice, name: string): boolean {
  return (inv.section || 'B2B').toUpperCase() === name;
}

/** "27" or "27-Maharashtra" -> "Maharashtra" (state name only). */
function formatPosName(pos?: string): string {
  return formatPosLabel(pos).replace(/^\d{2}-/, '');
}

// ---- Invoice selection rules -------------------------------------------------

/** Invoices dated inside the FY. */
export function filterCurrentYearInv(invoices: Gstr2bExportInvoice[], fy: string): Gstr2bExportInvoice[] {
  const r = fyRange(fy);
  return invoices.filter(inv => {
    const d = invDate(inv.idt);
    return d !== null && d >= r.start && d <= r.end;
  });
}

/** Invoices dated before the FY but shown in one of this FY's 2B periods. */
export function filterPrevYearInCurrentYear(invoices: Gstr2bExportInvoice[], fy: string): Gstr2bExportInvoice[] {
  const r = fyRange(fy);
  const startKey = monthKeyOfDate(r.start);
  const endKey = monthKeyOfDate(r.end);
  return invoices.filter(inv => {
    const d = invDate(inv.idt);
    if (!d || d >= r.start) return false;
    const pk = periodKey(inv);
    return pk !== null && pk >= startKey && pk <= endKey;
  });
}

/** B2B and CDNR invoices whose 2B period is later than the month of the invoice date. */
export function filterShownNextPeriod(invoices: Gstr2bExportInvoice[], fy: string): Gstr2bExportInvoice[] {
  const r = fyRange(fy);
  return invoices.filter(inv => {
    if (!isSection(inv, 'B2B') && !isSection(inv, 'CDNR')) return false;
    const d = invDate(inv.idt);
    // Invoices dated before the FY belong to the previous-year report, not here
    if (d === null || d < r.start || d > r.end) return false;
    const pk = periodKey(inv);
    return pk !== null && pk > monthKeyOfDate(d);
  });
}

/** This FY's invoices plus next-FY-reported invoices whose invoice date is inside this FY. */
export function combineOriginalWithNextFy(
  thisFy: Gstr2bExportInvoice[],
  nextFy: Gstr2bExportInvoice[],
  fy: string
): Gstr2bExportInvoice[] {
  const r = fyRange(fy);
  const extra = nextFy.filter(inv => {
    const d = invDate(inv.idt);
    return d !== null && d >= r.start && d <= r.end;
  });
  const seen = new Set<string>();
  const out: Gstr2bExportInvoice[] = [];
  for (const inv of [...thisFy, ...extra]) {
    const key = [inv.section, inv.ctin, inv.inum, inv.idt].join('|').toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(inv);
  }
  return out;
}

// ---- Single-sheet reports ----------------------------------------------------

function titleBlock(title: string, dealerName: string, gstin: string, finYear: string, periodLine?: string): any[][] {
  return [
    [title],
    ['Dealer Name:', null, dealerName],
    ['GSTIN:', null, gstin],
    ['FinYear:', null, finYear],
    periodLine ? [periodLine] : [],
    [`GENERATED DATE & TIME :- ${formatGeneratedTimestamp()}`],
    []
  ];
}

function singleSheetWorkbook(sheetName: string, title: string, dealerName: string, gstin: string, finYear: string, headers: string[], rows: any[][], periodLine?: string): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const data: any[][] = titleBlock(title, dealerName, gstin, finYear, periodLine);
  data.push(headers);
  data.push(...rows);
  const ws = XLSX.utils.aoa_to_sheet(data, { cellDates: true });
  ws['!merges'] = [];
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return wb;
}

/**
 * Invoices shown in next period. Columns follow the TaxPower file:
 * Section, Original Period, Shown in Period, party, invoice/note, dates, values, ITC.
 */
export function buildShownNextPeriodRows(invoices: Gstr2bExportInvoice[], fy: string): any[][] {
  return filterShownNextPeriod(invoices, fy).map(inv => {
    const isNote = isSection(inv, 'CDNR');
    return [
      isNote ? 'CDNR' : 'B2B',
      formatPeriodLabel(undefined, inv.idt),
      formatPeriodLabel(inv.return_period, inv.idt),
      inv.supplier_name || '',
      (inv.ctin || '').toUpperCase(),
      formatPosLabel(inv.pos),
      isNote ? '' : inv.inum || '',
      isNote ? '' : toExcelDateCell(inv.idt),
      isNote ? inv.inum || '' : '',
      isNote ? toExcelDateCell(inv.idt) : '',
      formatInvoiceTypeLabel(isNote ? 'R' : inv.inv_typ),
      inv.rchrg === 'Y' ? 'Yes' : 'No',
      round2(inv.total_val || (inv.txval + inv.igst + inv.cgst + inv.sgst + inv.cess)),
      round2(inv.txval),
      round2(inv.igst),
      round2(inv.cgst),
      round2(inv.sgst),
      round2(inv.cess),
      inv.itc_available === 'Y' ? 'Yes' : 'No'
    ];
  });
}

/**
 * Amended invoices. For each B2BA row, two lines are written: the original invoice (with the period it was
 * shown in) and the amended version (with the period it was amended in). An amendment is skipped when its
 * original invoice number is unknown; the count is returned so the UI can say so.
 */
export function buildAmendedSummaryRows(invoices: Gstr2bExportInvoice[], fy: string): { rows: any[][]; unmatched: number; skippedPrevFy: number } {
  const b2b = invoices.filter(inv => isSection(inv, 'B2B'));
  const findOriginal = (ctin: string, inum: string) =>
    b2b.find(inv =>
      (inv.ctin || '').toUpperCase() === (ctin || '').toUpperCase() &&
      String(inv.inum || '').trim().toUpperCase() === String(inum || '').trim().toUpperCase()
    );

  const r = fyRange(fy);
  const rows: any[][] = [];
  let unmatched = 0;
  let skippedPrevFy = 0;
  let sr = 0;
  for (const amd of invoices.filter(inv => isSection(inv, 'B2BA'))) {
    const origNo = amd.orig_inum || '';
    const orig = origNo ? findOriginal(amd.ctin, origNo) : undefined;
    const origDate = orig ? orig.idt : amd.orig_idt || '';
    // Amendments of invoices from the previous FY are not part of this report
    const od = invDate(origDate || amd.idt);
    if (od !== null && od < r.start) {
      skippedPrevFy++;
      continue;
    }
    if (!orig) unmatched++;
    const base = orig || amd;
    const origPeriod = orig ? formatPeriodLabel(orig.return_period, orig.idt) : '';
    const tax = [
      formatPosName(base.pos)
    ];
    const typeAndRc = [
      formatInvoiceTypeLabel(base.inv_typ),
      base.rchrg === 'Y' ? 'Yes' : 'No'
    ];
    const amounts = [
      round2(base.total_val || (base.txval + base.igst + base.cgst + base.sgst + base.cess)),
      round2(base.txval),
      round2(base.igst),
      round2(base.cgst),
      round2(base.sgst),
      round2(base.cess),
      base.itc_available === 'Y' ? 'Yes' : 'No'
    ];

    // Columns follow the TaxPower header: Sr.No, Section, Original Period, Shown in Period, Amended in Period,
    // Supplier Name, GSTIN, Place of Supply, Invoice No, Invoice Date, Invoice Type, Reverse Charge, amounts...
    // Original line
    // TaxPower leaves ITC blank on the original line; it is shown on the amended line
    rows.push([
      ++sr, 'B2B', origPeriod, origPeriod, '',
      base.supplier_name || '', (base.ctin || '').toUpperCase(), ...tax,
      orig ? orig.inum || '' : origNo, toExcelDateCell(origDate),
      ...typeAndRc,
      ...amounts.slice(0, 6), ''
    ]);
    // Amended line
    rows.push([
      ++sr, 'B2BA', origPeriod, '', formatPeriodLabel(amd.return_period, amd.idt),
      amd.supplier_name || '', (amd.ctin || '').toUpperCase(), ...tax,
      amd.inum || '', toExcelDateCell(amd.idt),
      ...typeAndRc,
      ...amounts
    ]);
  }
  return { rows, unmatched, skippedPrevFy };
}

// ---- Builder -----------------------------------------------------------------

export interface TaxPowerReportArgs {
  clientInfo: { trade_name?: string; legal_name?: string; gstin?: string };
  financialYear: string;
  invoices: Gstr2bExportInvoice[];
  /** Invoices of the next financial year (needed for originalWithNextFy). */
  nextFyInvoices?: Gstr2bExportInvoice[];
}

export interface TaxPowerReportResult {
  wb: XLSX.WorkBook;
  fileName: string;
  rowCount: number;
  note?: string;
}

// Simple file names for the saved reports (the save folder already holds client and FY)
const EASY_FILE_NAMES: Partial<Record<TaxPowerReportKey, string>> = {
  currentYearInv: '1_Current_Year_Invoices',
  prevYearInCurrentYear: '2_Previous_Year_Invoices_In_This_Year',
  shownNextPeriod: '3_Invoices_Shown_In_Next_Period',
  originalWithNextFy: '4_All_Invoices_Original',
  amendedSummary: '5_Amended_Invoices_Summary'
};

function fileNameFor(key: TaxPowerReportKey): string {
  return `${EASY_FILE_NAMES[key] ?? key}.xlsx`;
}

/** Build one TaxPower-style report workbook. Nothing is saved here. */
function buildRawTaxPowerReport(key: TaxPowerReportKey, args: TaxPowerReportArgs): TaxPowerReportResult {
  const { clientInfo, financialYear, invoices, nextFyInvoices = [] } = args;
  const gstin = (clientInfo.gstin || '').toUpperCase();
  const dealerName = clientInfo.trade_name || clientInfo.legal_name || 'DEALER';
  const finYear = formatFinYearLabel(financialYear);
  const fileName = fileNameFor(key);

  if (key === 'currentYearInv' || key === 'prevYearInCurrentYear' || key === 'originalWithNextFy') {
    // Current year = invoices DATED in the FY, whichever return period reported them (TaxPower rule).
    // Original = this FY's own 2B only; next-FY-reported invoices belong to the current-year report.
    const subset =
      key === 'currentYearInv' ? filterCurrentYearInv([...invoices, ...nextFyInvoices], financialYear)
      : key === 'prevYearInCurrentYear' ? filterPrevYearInCurrentYear(invoices, financialYear)
      : invoices;
    const wb = generateGstr2bFullYearWorkbook({ clientInfo, financialYear, invoices: subset, layout: LAYOUT_BY_KEY[key] });
    return { wb, fileName, rowCount: subset.length };
  }

  if (key === 'shownNextPeriod') {
    // Invoices dated in the FY can be reported in next-FY periods, so this report needs that data too
    const rows = buildShownNextPeriodRows([...invoices, ...nextFyInvoices], financialYear);
    const wb = singleSheetWorkbook(
      'B2B_CDNR', 'GSTR-2B Invoices Shown in Next Period', dealerName, gstin, finYear,
      ['Section', 'Original Period', 'Shown in Period', 'Supplier Name', 'GSTIN', 'Place of Supply',
        'Invoice No', 'Invoice Date', 'Note No', 'Note Date', 'Invoice Type', 'Reverse Charge',
        'Invoice Value', 'Taxable Value', 'IGST', 'CGST', 'SGST', 'Cess', 'ITC Avaibility'],
      rows,
      'Period: '
    );
    return { wb, fileName, rowCount: rows.length };
  }

  // amendedSummary
  const { rows, unmatched, skippedPrevFy } = buildAmendedSummaryRows(invoices, financialYear);
  const wb = singleSheetWorkbook(
    'GSTR2B', 'GSTR-2B Invoices Amended Summary', dealerName, gstin, finYear,
    ['Sr.No', 'Section', 'Original Period', 'Shown in Period', 'Amended in Period', 'Supplier Name', 'GSTIN',
      'Place of Supply', 'Invoice No', 'Invoice Date', 'Invoice Type', 'Reverse Charge', 'Invoice Value',
      'Taxable Value', 'IGST', 'CGST', 'SGST', 'Cess', 'ITC Availability'],
    rows
  );
  const notes: string[] = [];
  if (skippedPrevFy > 0) notes.push(`${skippedPrevFy} amendment(s) of previous-FY invoices left out.`);
  if (unmatched > 0) notes.push(`${unmatched} amendment(s) have no original invoice in this data.`);
  const note = notes.length ? notes.join(' ') : undefined;
  return { wb, fileName, rowCount: rows.length / 2, note };
}

/** Writes the report workbook as a browser download (same method as the existing exports). */
export function saveTaxPowerReport(result: TaxPowerReportResult): void {
  void writeStyledWorkbook(result.wb, result.fileName);
}


/** Build one TaxPower-style report workbook, with the report formatting applied. Nothing is saved here. */
export function buildTaxPowerReport(key: TaxPowerReportKey, args: TaxPowerReportArgs): TaxPowerReportResult {
  const result = buildRawTaxPowerReport(key, args);
  formatReportWorkbook(result.wb);
  return result;
}
