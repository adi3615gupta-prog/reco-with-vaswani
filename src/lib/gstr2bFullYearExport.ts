import * as XLSX from 'xlsx';

/** Portal dates (dd-mm-yyyy or yyyy-mm-dd) written as dd/mm/yyyy text, as the TaxPower reports do. */
export function fmtDate(v?: string): string {
  const s = String(v || '').trim();
  const m = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/) || s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return s;
  return m[0].length === 10 && m[1].length === 4 ? `${m[3]}/${m[2]}/${m[1]}` : `${m[1]}/${m[2]}/${m[3]}`;
}

export interface Gstr2bExportInvoice {
  return_period?: string;
  section?: string;
  ctin: string;
  supplier_name?: string;
  inum: string;
  idt: string;
  inv_typ?: string;
  pos?: string;
  rchrg?: string;
  itc_available?: string;
  itc_reason?: string;
  txval: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  total_val: number;
  source_period?: string;
  filing_date?: string;
  orig_inum?: string;
  orig_idt?: string;
  irn?: string;
  irn_date?: string;
  source_type?: string;
  tax_rate?: number;
}

const MONTH_ORDER = [
  'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December', 'January', 'February', 'March'
];

// GST state codes -> names, in the "27-Maharashtra" form used by the TaxPower GSTR-2B export
const GST_STATE_NAMES: Record<string, string> = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh',
  '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur',
  '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal',
  '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '28': 'Andhra Pradesh',
  '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu',
  '34': 'Puducherry', '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh',
  '38': 'Ladakh', '97': 'Other Territory', '99': 'Centre Jurisdiction'
};

// Portal invoice-type codes -> the words TaxPower writes
const INVOICE_TYPE_LABELS: Record<string, string> = {
  R: 'Regular',
  DE: 'Deemed Exports',
  SEWP: 'SEZ Supplies with payment',
  SEWOP: 'SEZ Supplies without payment'
};

// Standard GST rate slabs used to turn the invoice tax amounts into a rate
const GST_SLABS = [0, 0.1, 0.25, 0.5, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28];

function round2(num: any): number {
  return Math.round((Number(num) || 0) * 100) / 100;
}

export function formatGeneratedTimestamp(): string {
  const d = new Date();
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = String(d.getDate()).padStart(2, '0');
  const mon = months[d.getMonth()];
  const yr = d.getFullYear();
  const hrs = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  const secs = String(d.getSeconds()).padStart(2, '0');
  return `${day}-${mon}-${yr} ${hrs}:${mins}:${secs}`;
}

/** "2026-27" -> "2026-2027" (TaxPower style). */
export function formatFinYearLabel(fy: string): string {
  const raw = String(fy || '').trim();
  const m = raw.match(/^(\d{4})\s*[-/]\s*(\d{2}|\d{4})$/);
  if (!m) return raw;
  const end = m[2].length === 2 ? m[1].slice(0, 2) + m[2] : m[2];
  return `${m[1]}-${end}`;
}

const STATE_CODE_BY_NAME: Record<string, string> = Object.fromEntries(
  Object.entries(GST_STATE_NAMES).map(([code, name]) => [name.toLowerCase(), code])
);

/** "27", "27-Maharashtra" or "Maharashtra" -> "27-Maharashtra". Unknown input is returned as-is. */
export function formatPosLabel(pos?: string): string {
  const raw = String(pos || '').trim();
  if (!raw) return '';
  const m = raw.match(/^(\d{2})\b/);
  if (m && GST_STATE_NAMES[m[1]]) return `${m[1]}-${GST_STATE_NAMES[m[1]]}`;
  const code = STATE_CODE_BY_NAME[raw.toLowerCase()];
  if (code) return `${code}-${GST_STATE_NAMES[code]}`;
  return raw;
}

const MONTH_SHORT_TO_FULL: Record<string, string> = {
  jan: 'January', feb: 'February', mar: 'March', apr: 'April', may: 'May', jun: 'June',
  jul: 'July', aug: 'August', sep: 'September', oct: 'October', nov: 'November', dec: 'December'
};

const MONTH_NAMES_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

/**
 * Filing (GSTR-1) period in one format: "October,2026".
 * Accepts "Oct'26", "102026", "October 2026", "October,2026".
 */
export function formatFilingPeriodLabel(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  let m = s.match(/^([A-Za-z]{3})[a-z]*['\s,]*(\d{2}|\d{4})$/);
  if (m && MONTH_SHORT_TO_FULL[m[1].toLowerCase()]) {
    const yr = m[2].length === 2 ? `20${m[2]}` : m[2];
    return `${MONTH_SHORT_TO_FULL[m[1].toLowerCase()]},${yr}`;
  }
  m = s.match(/^(\d{2})(\d{4})$/);
  if (m) {
    const idx = parseInt(m[1], 10) - 1;
    if (idx >= 0 && idx < 12) return `${MONTH_NAMES_FULL[idx]},${m[2]}`;
  }
  m = s.match(/^([A-Za-z]+)[,\s]+(\d{4})$/);
  if (m) return `${m[1]},${m[2]}`;
  return s;
}

/** "R" -> "Regular", etc. Other values are kept. */
export function formatInvoiceTypeLabel(code?: string): string {
  const raw = String(code || '').trim();
  if (!raw) return 'Regular';
  return INVOICE_TYPE_LABELS[raw.toUpperCase()] || raw;
}

/** Note type for CDNR/CDNRA rows: "C" -> "Credit", "D" -> "Debit". */
export function formatNoteTypeLabel(code?: string): string {
  const c = String(code || '').trim().toUpperCase();
  if (c === 'D' || c === 'DEBIT') return 'Debit';
  return 'Credit';
}

/** Period as TaxPower writes it: "October, 2026". */
export function formatPeriodLabel(periodStr?: string, idt?: string, separator: string = ', '): string {
  const monthUpper = getMonthNameFromPeriod(periodStr, idt);
  const title = monthUpper.charAt(0) + monthUpper.slice(1).toLowerCase();
  const raw = String(periodStr || '');
  let year = (raw.match(/(20\d{2})/) || [])[1] || '';
  if (!year && idt) year = (String(idt).match(/(20\d{2})/) || [])[1] || '';
  return year ? `${title}${separator}${year}` : title;
}

/** Invoice/note date as a real Excel date. Accepts Date, dd-mm-yyyy, dd/mm/yyyy, yyyy-mm-dd. */
export function toExcelDateCell(value: any): Date | string {
  if (value instanceof Date && !isNaN(value.getTime())) return value;
  const s = String(value ?? '').trim();
  if (!s) return '';
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return s;
}

/** Tax rate of the invoice line as stored from the portal (0 when the portal gave none). */
export function deriveTaxRate(inv: Gstr2bExportInvoice): number {
  return Number(inv.tax_rate) || 0;
}

export { removeAllMergesFromWorkbook } from './excel/styles/zeroMergeGuard';

function getMonthNameFromPeriod(periodStr?: string, idt?: string): string {
  const raw = (periodStr || '').trim();
  const p = raw.toLowerCase();
  for (const m of MONTH_ORDER) {
    if (p.includes(m.toLowerCase())) return m.toUpperCase();
  }
  const calendarOrder = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const m6 = raw.match(/^(\d{2})(\d{4})$/);
  if (m6) {
    const mm = parseInt(m6[1], 10);
    if (mm >= 1 && mm <= 12) return calendarOrder[mm - 1].toUpperCase();
  }
  const mSep = raw.match(/^(\d{1,2})[-/](\d{4})$/);
  if (mSep) {
    const mm = parseInt(mSep[1], 10);
    if (mm >= 1 && mm <= 12) return calendarOrder[mm - 1].toUpperCase();
  }
  const mIso = raw.match(/^(\d{4})[-/](\d{1,2})$/);
  if (mIso) {
    const mm = parseInt(mIso[2], 10);
    if (mm >= 1 && mm <= 12) return calendarOrder[mm - 1].toUpperCase();
  }
  if (idt) {
    const parts = idt.split(/[\/\-]/);
    if (parts.length >= 2) {
      const mNum = parseInt(parts[1], 10);
      if (mNum >= 1 && mNum <= 12) {
        return calendarOrder[mNum - 1].toUpperCase();
      }
    }
  }
  return 'APRIL';
}

export interface WorkbookLayoutOptions {
  /** Separator between month and year in Period cells: ", " (default) or "," (TaxPower's no-space style). */
  periodSeparator?: string;
  /** Filing period as MMYYYY (e.g. 082026) instead of "August,2026". */
  filingPeriodNumeric?: boolean;
  /** Keep only these sheets, in this order (TaxPower reports list fewer tabs than the full workbook). */
  sheets?: string[];
}

/** Filing period as MMYYYY: "Aug'26" or "August,2026" -> "082026". */
export function formatFilingPeriodNumeric(raw?: string): string {
  const label = formatFilingPeriodLabel(raw);
  const m = label.match(/^([A-Za-z]+),(\d{4})$/);
  if (!m) return label;
  const idx = MONTH_NAMES_FULL.findIndex(x => x.toLowerCase() === m[1].toLowerCase());
  return idx < 0 ? label : `${String(idx + 1).padStart(2, '0')}${m[2]}`;
}

export function generateGstr2bFullYearWorkbook({
  clientInfo = {},
  financialYear = '2026-2027',
  invoices = [],
  layout = {}
}: {
  clientInfo: { trade_name?: string; legal_name?: string; gstin?: string };
  financialYear: string;
  layout?: WorkbookLayoutOptions;
  invoices: Gstr2bExportInvoice[];
}): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const dealerName = clientInfo.trade_name || clientInfo.legal_name || 'DEALER';
  const gstin = (clientInfo.gstin || '').toUpperCase();
  const timestampStr = formatGeneratedTimestamp();
  const finYear = formatFinYearLabel(financialYear);
  const cellOpts = { cellDates: true };

  // 1. Group invoices by section
  const b2bInvoices: Gstr2bExportInvoice[] = [];
  const b2baInvoices: Gstr2bExportInvoice[] = [];
  const cdnrInvoices: Gstr2bExportInvoice[] = [];
  const cdnraInvoices: Gstr2bExportInvoice[] = [];
  const ecoInvoices: Gstr2bExportInvoice[] = [];
  const isdInvoices: Gstr2bExportInvoice[] = [];
  const impgInvoices: Gstr2bExportInvoice[] = [];
  const impgSezInvoices: Gstr2bExportInvoice[] = [];
  const b2bRejected: Gstr2bExportInvoice[] = [];
  const cdnrRejected: Gstr2bExportInvoice[] = [];

  for (const inv of invoices) {
    const sec = (inv.section || 'B2B').toUpperCase();
    const isEligible = inv.itc_available !== 'N';

    if (sec.includes('REJECTED') || !isEligible) {
      if (sec.includes('CDNR')) {
        cdnrRejected.push(inv);
      } else {
        b2bRejected.push(inv);
      }
    } else if (sec === 'B2BA') {
      b2baInvoices.push(inv);
    } else if (sec.includes('CDNRA')) {
      cdnraInvoices.push(inv);
    } else if (sec.includes('CDNR')) {
      cdnrInvoices.push(inv);
    } else if (sec.includes('ISD')) {
      isdInvoices.push(inv);
    } else if (sec.includes('IMPGSEZ') || sec.includes('IMPG-SEZ')) {
      impgSezInvoices.push(inv);
    } else if (sec.includes('IMPG')) {
      impgInvoices.push(inv);
    } else if (sec.includes('ECO')) {
      ecoInvoices.push(inv);
    } else {
      b2bInvoices.push(inv);
    }
  }

  // Shared row builders (TaxPower column layout)
  const periodSep = layout.periodSeparator ?? ', ';
  const filingNumeric = layout.filingPeriodNumeric === true;
  const invoiceCommonFields = (inv: Gstr2bExportInvoice) => [
    formatPeriodLabel(inv.return_period, inv.idt, periodSep),
    inv.supplier_name || '',
    (inv.ctin || '').toUpperCase(),
    formatPosLabel(inv.pos),
    formatInvoiceTypeLabel(inv.inv_typ),
    inv.rchrg === 'Y' ? 'Yes' : 'No'
  ];
  const taxFields = (inv: Gstr2bExportInvoice) => [
    round2(inv.total_val || (inv.txval + inv.igst + inv.cgst + inv.sgst + inv.cess)),
    round2(inv.txval),
    deriveTaxRate(inv),
    round2(inv.igst),
    round2(inv.cgst),
    round2(inv.sgst),
    round2(inv.cess)
  ];
  const filingFields = (inv: Gstr2bExportInvoice) => [
    filingNumeric ? formatFilingPeriodNumeric(inv.source_period) : formatFilingPeriodLabel(inv.source_period),
    fmtDate(inv.filing_date),
    inv.itc_available === 'Y' ? 'Yes' : 'No',
    inv.itc_reason || ''
  ];
  const titleRows = (title: string) => [
    [title],
    ['Dealer Name:', null, dealerName],
    ['GSTIN:', null, gstin],
    ['FinYear:', null, finYear],
    [],
    [`GENERATED DATE & TIME :- ${timestampStr}`],
    []
  ];

  // 2. Sheet B2B: invoice table only, no side summary blocks
  const b2bHeaders = [
    'Period', 'Trade/Legal name', 'GSTIN of supplier', 'POS', 'Invoice Type', 'Reverse Charge',
    'Invoice No', 'Invoice Date', 'Invoice Value', 'Taxable Value', 'Tax Rate', 'IGST', 'CGST', 'SGST', 'Cess',
    'GSTR-1/5 Filling Period', 'GSTR-1/5 Filling Date', 'ITC Availibility', 'Reason', 'Source Type',
    'E-Invoice Applicable', 'IRN', 'IRN Generated Date', 'ITC Claim Status', 'ITC Claim Period'
  ];
  const b2bData: any[][] = titleRows('GSTR-2B - B2B Invoices');
  b2bData.push(b2bHeaders);
  for (const inv of b2bInvoices) {
    b2bData.push([
      ...invoiceCommonFields(inv),
      inv.inum || '',
      toExcelDateCell(inv.idt),
      ...taxFields(inv),
      ...filingFields(inv),
      inv.source_type || '', '', inv.irn || '', fmtDate(inv.irn_date), '', ''
    ]);
  }
  const b2bWs = XLSX.utils.aoa_to_sheet(b2bData, cellOpts);
  b2bWs['!merges'] = [];
  XLSX.utils.book_append_sheet(wb, b2bWs, 'B2B');

  // 3. Sheet B2BA: amended invoices (TaxPower layout)
  const b2baHeaders = [
    'Period', 'Trade/Legal name', 'GSTIN of supplier', 'POS', 'Invoice Type', 'Reverse Charge',
    'Original Invoice No', 'Original Invoice Date', 'Revised Invoice No', 'Revised Invoice Date',
    'Invoice Value', 'Taxable Value', 'Tax Rate', 'IGST', 'CGST', 'SGST', 'Cess',
    'GSTR-1/5 Filling Period', 'GSTR-1/5 Filling Date', 'ITC Availibility', 'Reason', 'E-Invoice Applicable'
  ];
  const b2baData: any[][] = titleRows('GSTR-2B - B2BA Invoices');
  b2baData.push(b2baHeaders);
  for (const inv of b2baInvoices) {
    b2baData.push([
      ...invoiceCommonFields(inv),
      inv.orig_inum || '', toExcelDateCell(inv.orig_idt || ''),
      inv.inum || '', toExcelDateCell(inv.idt),
      ...taxFields(inv),
      ...filingFields(inv),
      ''
    ]);
  }
  const b2baWs = XLSX.utils.aoa_to_sheet(b2baData, cellOpts);
  b2baWs['!merges'] = [];
  XLSX.utils.book_append_sheet(wb, b2baWs, 'B2BA');

  // 4. Sheet CDNR
  const cdnrHeaders = [
    'Period', 'Trade/Legal name', 'GSTIN of supplier', 'POS', 'Invoice Type', 'Reverse Charge',
    'Note Type', 'Note No', 'Note Date', 'Invoice Value', 'Taxable Value', 'Tax Rate', 'IGST', 'CGST', 'SGST', 'Cess',
    'GSTR-1/5 Filling Period', 'GSTR-1/5 Filling Date', 'ITC Availibility', 'Reason', 'Source Type', 'E-Invoice Applicable',
    'IRN', 'IRN Generated Date', 'ITC Claim Status', 'ITC Claim Period'
  ];
  const cdnrData: any[][] = titleRows('GSTR-2B - CDNR Invoices');
  cdnrData.push(cdnrHeaders);
  // For note rows the importer stores the note code (C/D) in inv_typ, so the invoice type is set to Regular here
  for (const inv of cdnrInvoices) {
    cdnrData.push([
      ...invoiceCommonFields({ ...inv, inv_typ: 'R' }),
      formatNoteTypeLabel(inv.inv_typ),
      inv.inum || '',
      toExcelDateCell(inv.idt),
      ...taxFields(inv),
      ...filingFields(inv),
      inv.source_type || '', '', inv.irn || '', fmtDate(inv.irn_date), '', ''
    ]);
  }
  const cdnrWs = XLSX.utils.aoa_to_sheet(cdnrData, cellOpts);
  cdnrWs['!merges'] = [];
  XLSX.utils.book_append_sheet(wb, cdnrWs, 'CDNR');

  // 5. Sheet CDNRA: amended credit/debit notes
  const cdnraHeaders = [
    'Period', 'Trade/Legal name', 'GSTIN of supplier', 'POS', 'Invoice Type', 'Reverse Charge',
    'Note Type', 'Original Note No', 'Original Note Date', 'Revised Note No', 'Revised Note Date',
    'Invoice Value', 'Taxable Value', 'Tax Rate', 'IGST', 'CGST', 'SGST', 'Cess',
    'GSTR-1/5 Filling Period', 'GSTR-1/5 Filling Date', 'ITC Availibility', 'Reason'
  ];
  const cdnraData: any[][] = titleRows('GSTR-2B - CDNRA Invoices');
  cdnraData.push(cdnraHeaders);
  for (const inv of cdnraInvoices) {
    cdnraData.push([
      ...invoiceCommonFields({ ...inv, inv_typ: 'R' }),
      formatNoteTypeLabel(inv.inv_typ),
      inv.orig_inum || '', toExcelDateCell(inv.orig_idt || ''),
      inv.inum || '', toExcelDateCell(inv.idt),
      ...taxFields(inv),
      ...filingFields(inv)
    ]);
  }
  const cdnraWs = XLSX.utils.aoa_to_sheet(cdnraData, cellOpts);
  cdnraWs['!merges'] = [];
  XLSX.utils.book_append_sheet(wb, cdnraWs, 'CDNRA');

  // 6. Other section sheets
  const addStandardSheet = (name: string, title: string, items: Gstr2bExportInvoice[], headers: string[]) => {
    const sData: any[][] = [
      [title],
      ['Dealer Name:', null, dealerName],
      ['GSTIN:', null, gstin],
      ['FinYear:', null, finYear],
      // TaxPower writes a "Period:" line on ISD, IMPG and IMPGSEZ only
      name === 'ISD' || name === 'IMPG' || name === 'IMPGSEZ' ? ['Period: '] : [],
      [`GENERATED DATE & TIME :- ${timestampStr}`],
      [],
      headers
    ];
    items.forEach(inv => {
      if (name === 'ISD') {
        sData.push([
          inv.return_period || '', inv.supplier_name || '', (inv.ctin || '').toUpperCase(),
          'ISD Invoice', inv.inum || '', inv.idt || '', '', '', round2(inv.igst),
          round2(inv.cgst), round2(inv.sgst), round2(inv.cess), inv.source_period || '',
          fmtDate(inv.filing_date), inv.itc_available === 'Y' ? 'Yes' : 'No', '', ''
        ]);
      } else if (name === 'IMPG') {
        sData.push([
          inv.return_period || '', '', inv.pos || '', inv.inum || '', inv.idt || '',
          round2(inv.txval), round2(inv.igst), round2(inv.cess), '', '', ''
        ]);
      } else if (name === 'IMPGSEZ') {
        sData.push([
          inv.return_period || '', inv.supplier_name || '', (inv.ctin || '').toUpperCase(),
          '', inv.pos || '', inv.inum || '', inv.idt || '', round2(inv.txval),
          round2(inv.igst), round2(inv.cess), '', '', ''
        ]);
      } else if (name === 'B2B(Rejected)') {
        sData.push([
          inv.return_period || '', inv.supplier_name || '', (inv.ctin || '').toUpperCase(),
          inv.pos || '', inv.inv_typ || 'Regular', inv.rchrg === 'Y' ? 'Yes' : 'No',
          inv.inum || '', inv.idt || '', round2(inv.total_val), round2(inv.txval), deriveTaxRate(inv),
          round2(inv.igst), round2(inv.cgst), round2(inv.sgst), round2(inv.cess),
          inv.source_period || '', fmtDate(inv.filing_date), 'No', inv.itc_reason || 'Ineligible ITC',
          '', '', '', ''
        ]);
      } else if (name === 'CDNR(Rejected)') {
        sData.push([
          inv.return_period || '', inv.supplier_name || '', (inv.ctin || '').toUpperCase(),
          inv.pos || '', inv.inv_typ || 'Credit Note', inv.rchrg === 'Y' ? 'Yes' : 'No',
          'Credit', inv.inum || '', inv.idt || '', round2(inv.total_val), round2(inv.txval),
          deriveTaxRate(inv), round2(inv.igst), round2(inv.cgst), round2(inv.sgst), round2(inv.cess),
          inv.source_period || '', fmtDate(inv.filing_date), 'No', inv.itc_reason || 'Ineligible ITC',
          '', '', '', ''
        ]);
      } else {
        sData.push([
          inv.return_period || '', inv.supplier_name || '', (inv.ctin || '').toUpperCase(),
          inv.pos || '', inv.inv_typ || 'Regular', inv.inum || '', inv.idt || '',
          round2(inv.total_val), round2(inv.txval), 0, round2(inv.igst), round2(inv.cgst),
          round2(inv.sgst), round2(inv.cess), inv.source_period || '', fmtDate(inv.filing_date),
          inv.itc_available === 'Y' ? 'Yes' : 'No', inv.itc_reason || '', '', '', '', '', '', ''
        ]);
      }
    });
    const ws = XLSX.utils.aoa_to_sheet(sData, cellOpts);
    ws['!merges'] = [];
    XLSX.utils.book_append_sheet(wb, ws, name);
  };

  addStandardSheet('ECO', 'GSTR-2B - ECO Invoices', ecoInvoices, [
    'Period', 'Trade/Legal name', 'GSTIN of supplier', 'POS', 'Invoice Type', 'Invoice No', 'Invoice Date',
    'Invoice Value', 'Taxable Value', 'Tax Rate', 'IGST', 'CGST', 'SGST', 'Cess', 'GSTR-1/5 Filling Period',
    'GSTR-1/5 Filling Date', 'ITC Availibility', 'Reason', 'Source Type', 'E-Invoice Applicable', 'IRN',
    'IRN Generated Date', 'ITC Claim Status', 'ITC Claim Period'
  ]);

  // TaxPower also has these tabs; empty when the client has no such invoices
  addStandardSheet('ECOA', 'GSTR-2B - ECOA Invoices', [], [
    'Period', 'Trade/Legal name', 'GSTIN of supplier', 'POS', 'Invoice Type', 'Original Invoice No', 'Original Invoice Date',
    'Revised Invoice No', 'Revised Invoice Date', 'Invoice Value', 'Taxable Value', 'Tax Rate', 'IGST', 'CGST', 'SGST', 'Cess',
    'GSTR-1/5 Filling Period', 'GSTR-1/5 Filling Date', 'ITC Availibility', 'Reason', 'E-Invoice Applicable',
    'ITC Claim Status', 'ITC Claim Period'
  ]);

  addStandardSheet('ISD', 'GSTR-2B - ISD Invoices', isdInvoices, [
    'Period', 'Trade/Legal name', 'GSTIN of ISD', 'ISD Document type', 'ISD Document number', 'ISD Document date',
    'Original Invoice Number', 'Original Invoice date', 'IGST', 'CGST', 'SGST', 'Cess', 'ISD GSTR-6 Period',
    'ISD GSTR-6 Filing Date', 'Eligibility of ITC', 'ITC Claim Status', 'ITC Claim Period'
  ]);

  addStandardSheet('IMPG', 'GSTR-2B - IMPG Invoices', impgInvoices, [
    'Period', 'Icegate Reference Date', 'Port Code', 'Bill Number', 'Bill Date', 'Taxable Value',
    'IGST', 'Cess', 'Amended (Yes)', 'ITC Claim Status', 'ITC Claim Period'
  ]);

  addStandardSheet('IMPGSEZ', 'GSTR-2B - IMPGSEZ Invoices', impgSezInvoices, [
    'Period', 'Trade/Legal name', 'GSTIN of supplier', 'Icegate Reference Date', 'Port Code', 'Bill Number',
    'Bill Date', 'Taxable Value', 'IGST', 'Cess', 'Amended (Yes)', 'ITC Claim Status', 'ITC Claim Period'
  ]);

  addStandardSheet('B2B(Rejected)', 'GSTR-2B - B2B Invoices (Rejected)', b2bRejected, [
    'Period', 'Trade/Legal name', 'GSTIN of supplier', 'POS', 'Invoice Type', 'Reverse Charge',
    'Invoice No', 'Invoice Date', 'Invoice Value', 'Taxable Value', 'Tax Rate', 'IGST', 'CGST', 'SGST', 'Cess',
    'GSTR-1/5 Filling Period', 'GSTR-1/5 Filling Date', 'ITC Availibility', 'Reason', 'Source Type',
    'E-Invoice Applicable', 'IRN', 'IRN Generated Date'
  ]);

  addStandardSheet('B2BA(Rejected)', 'GSTR-2B - B2BA Invoices (Rejected)', [], [
    'Period', 'Trade/Legal name', 'GSTIN of supplier', 'POS', 'Invoice Type', 'Reverse Charge', 'Original Invoice No',
    'Original Invoice Date', 'Revised Invoice No', 'Revised Invoice Date', 'Invoice Value', 'Taxable Value', 'Tax Rate',
    'IGST', 'CGST', 'SGST', 'Cess', 'GSTR-1/5 Filling Period', 'GSTR-1/5 Filling Date', 'ITC Availibility', 'Reason',
    'E-Invoice Applicable'
  ]);

  addStandardSheet('CDNR(Rejected)', 'GSTR-2B - CDNR Invoices (Rejected)', cdnrRejected, [
    'Period', 'Trade/Legal name', 'GSTIN of supplier', 'POS', 'Invoice Type', 'Reverse Charge',
    'Note Type', 'Note No', 'Note Date', 'Invoice Value', 'Taxable Value', 'Tax Rate', 'IGST', 'CGST', 'SGST', 'Cess',
    'GSTR-1/5 Filling Period', 'GSTR-1/5 Filling Date', 'ITC Availibility', 'Reason', 'Source Type',
    'E-Invoice Applicable', 'IRN', 'IRN Generated Date'
  ]);

  addStandardSheet('CDNRA(Rejected)', 'GSTR-2B - CDNRA Invoices (Rejected)', [], [
    'Period', 'Trade/Legal name', 'GSTIN of supplier', 'POS', 'Invoice Type', 'Reverse Charge', 'Note Type',
    'Original Note No', 'Original Note Date', 'Revised Note No', 'Revised Note Date', 'Invoice Value', 'Taxable Value',
    'Tax Rate', 'IGST', 'CGST', 'SGST', 'Cess', 'GSTR-1/5 Filling Period', 'GSTR-1/5 Filling Date', 'ITC Availibility',
    'Reason', 'E-Invoice Applicable'
  ]);

  // Zero merges in every sheet, title rows included (CLAUDE.md rule 1)
  for (const name of wb.SheetNames) {
    wb.Sheets[name]['!merges'] = [];
  }

  if (layout.sheets) {
    const keep = layout.sheets.filter(n => wb.Sheets[n]);
    const out = XLSX.utils.book_new();
    for (const n of keep) XLSX.utils.book_append_sheet(out, wb.Sheets[n], n);
    return out;
  }
  return wb;
}

export function exportGstr2bFullYearExcel({
  clientInfo,
  financialYear,
  invoices,
  filename
}: {
  clientInfo: { trade_name?: string; legal_name?: string; gstin?: string };
  financialYear: string;
  invoices: Gstr2bExportInvoice[];
  filename?: string;
}) {
  const wb = generateGstr2bFullYearWorkbook({ clientInfo, financialYear, invoices });
  const fname = filename || `GSTR2B_SectionWiseSummary_${clientInfo.gstin || 'Client'}_${financialYear.replace(/[^0-9]/g, '')}.xlsx`;
  XLSX.writeFile(wb, fname);
}

