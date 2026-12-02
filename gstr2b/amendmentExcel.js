import * as xlsxModule from 'xlsx';
const XLSX = xlsxModule.default || xlsxModule;

/**
 * SectionWiseSummary "Amendment" layout: flat section tables (one row per invoice / note),
 * the same sheet set and column headers as the reference "GSTR2B_SectionWiseSummary_Amendment" file.
 * Zero merges: title and metadata sit in single cells (CLAUDE.md Rule 1).
 */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const HDR_B2B = ['Period', 'Trade/Legal name', 'GSTIN of supplier', 'POS', 'Invoice Type', 'Reverse Charge', 'Invoice No', 'Invoice Date', 'Invoice Value', 'Taxable Value', 'Tax Rate', 'IGST', 'CGST', 'SGST', 'Cess', 'GSTR-1/5 Filling Period', 'GSTR-1/5 Filling Date', 'ITC Availibility', 'Reason', 'Source Type', 'E-Invoice Applicable', 'IRN', 'IRN Generated Date', 'ITC Claim Status', 'ITC Claim Period'];
const HDR_CDNR = ['Period', 'Trade/Legal name', 'GSTIN of supplier', 'POS', 'Invoice Type', 'Reverse Charge', 'Note Type', 'Note No', 'Note Date', 'Invoice Value', 'Taxable Value', 'Tax Rate', 'IGST', 'CGST', 'SGST', 'Cess', 'GSTR-1/5 Filling Period', 'GSTR-1/5 Filling Date', 'ITC Availibility', 'Reason', 'Source Type', 'E-Invoice Applicable', 'IRN', 'IRN Generated Date', 'ITC Claim Status', 'ITC Claim Period'];
const HDR_ECO = ['Period', 'Trade/Legal name', 'GSTIN of supplier', 'POS', 'Invoice Type', 'Invoice No', 'Invoice Date', 'Invoice Value', 'Taxable Value', 'Tax Rate', 'IGST', 'CGST', 'SGST', 'Cess', 'GSTR-1/5 Filling Period', 'GSTR-1/5 Filling Date', 'ITC Availibility', 'Reason', 'Source Type', 'E-Invoice Applicable', 'IRN', 'IRN Generated Date', 'ITC Claim Status', 'ITC Claim Period'];
const HDR_ISD = ['Period', 'Trade/Legal name', 'GSTIN of ISD', 'ISD Document type', 'ISD Document number', 'ISD Document date', 'Original Invoice Number', 'Original Invoice date', 'IGST', 'CGST', 'SGST', 'Cess', 'ISD GSTR-6 Period', 'ISD GSTR-6 Filing Date', 'Eligibility of ITC', 'ITC Claim Status', 'ITC Claim Period'];
const HDR_IMPG = ['Period', 'Icegate Reference Date', 'Port Code', 'Bill Number', 'Bill Date', 'Taxable Value', 'IGST', 'Cess', 'Amended (Yes)', 'ITC Claim Status', 'ITC Claim Period'];
const HDR_IMPGSEZ = ['Period', 'Trade/Legal name', 'GSTIN of supplier', 'Icegate Reference Date', 'Port Code', 'Bill Number', 'Bill Date', 'Taxable Value', 'IGST', 'Cess', 'Amended (Yes)', 'ITC Claim Status', 'ITC Claim Period'];
const HDR_B2B_REJ = HDR_B2B.slice(0, 23);
const HDR_CDNR_REJ = HDR_CDNR.slice(0, 24);

const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};

/** "April 2025" -> "April, 2025" (reference Period style) */
function periodLabel(p) {
    const parts = String(p || '').trim().split(/\s+/);
    return parts.length === 2 ? `${parts[0]}, ${parts[1]}` : String(p || '');
}

/** "April 2025" -> "042025" (GSTR-1 filing period style) */
function filingPeriodCode(p) {
    const s = String(p || '').trim();
    // Stored form from the portal: "Jan'26"
    const short = s.match(/^([A-Za-z]{3})'(\d{2})$/);
    if (short) {
        const idx = MONTHS.findIndex(m => m.slice(0, 3).toLowerCase() === short[1].toLowerCase());
        return idx < 0 ? '' : `${String(idx + 1).padStart(2, '0')}20${short[2]}`;
    }
    // Full form: "January 2026"
    const parts = s.split(/\s+/);
    const idx = MONTHS.findIndex(m => m.toLowerCase() === (parts[0] || '').toLowerCase());
    if (idx < 0 || !parts[1]) return '';
    return `${String(idx + 1).padStart(2, '0')}${parts[1]}`;
}

/** Date string (ISO or dd-mm-yyyy / dd/mm/yyyy) -> Excel serial number, or '' */
function excelDate(v) {
    const s = String(v || '').trim();
    if (!s) return '';
    let y, m, d;
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
    if (iso) { y = +iso[1]; m = +iso[2]; d = +iso[3]; }
    else if (dmy) { d = +dmy[1]; m = +dmy[2]; y = +dmy[3]; }
    else return s;
    return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000;
}

// Reference file writes Tax Rate as 0 for every row.
const rateOf = () => 0;

/** Reference writes IRN generated date as text dd/mm/yyyy. */
const dmySlash = (v) => {
    const d = invoiceDateOf(v);
    if (!d) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
};

// Reference file shows POS as the client's own state ("27-Maharashtra") on every row.
const STATE_NAMES = {
    '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand',
    '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim',
    '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya',
    '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh',
    '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka',
    '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman and Nicobar',
    '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh'
};
export function posLabelFor(gstin) {
    const code = String(gstin || '').slice(0, 2);
    return STATE_NAMES[code] ? `${code}-${STATE_NAMES[code]}` : '';
}

/** Invoice date from the DB string (dd-mm-yyyy or yyyy-mm-dd). Returns a Date or null. */
export function invoiceDateOf(v) {
    const s = String(v || '').trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
    return null;
}

/** Keep invoices whose INVOICE DATE falls inside the FY (1 Apr startYear .. 31 Mar startYear+1). */
export function filterToFy(rows, startYear) {
    const from = new Date(startYear, 3, 1);
    const to = new Date(startYear + 1, 2, 31, 23, 59, 59);
    return rows.filter((r) => {
        const d = invoiceDateOf(r.idt);
        return d && d >= from && d <= to;
    });
}

const FY_MONTH_ORDER = ['april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december', 'january', 'february', 'march'];
const periodRank = (p) => {
    const m = String(p || '').trim().split(/\s+/)[0] || '';
    const i = FY_MONTH_ORDER.indexOf(m.toLowerCase());
    return i < 0 ? 99 : i;
};

/** Reference order: invoice date (oldest first), then supplier name, then invoice number. */
function sortRows(rows, nameOf, invOf) {
    const t = (r) => { const d = invoiceDateOf(r.idt); return d ? d.getTime() : 0; };
    return rows.slice().sort((a, b) => {
        const d = t(a) - t(b);
        if (d !== 0) return d;
        const n = String(nameOf(a) || '').toLowerCase().localeCompare(String(nameOf(b) || '').toLowerCase());
        if (n !== 0) return n;
        return String(invOf(a) || '').localeCompare(String(invOf(b) || ''), undefined, { numeric: true });
    });
}

const MONTH_INDEX = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11 };
/** Calendar value of a return period ("July 2026" -> 2026*12+6), used to pick the latest version. */
const periodValue = (p) => {
    const [m, y] = String(p || '').trim().split(/\s+/);
    const i = MONTH_INDEX[(m || '').toLowerCase()];
    const yr = parseInt(y, 10);
    return i === undefined || !Number.isFinite(yr) ? -1 : yr * 12 + i;
};

/**
 * One row per supplier invoice number. When the same invoice number shows up in more than one
 * return (original B2B and a later amended B2BA), keep the latest return. Matches the reference file.
 */
function keepLatestPerInvoice(list) {
    const best = new Map();
    for (const r of list) {
        const key = `${String(r.ctin || '').toUpperCase()}|${String(r.inum || '').toUpperCase()}`;
        const cur = best.get(key);
        const better = !cur
            || periodValue(r.return_period) > periodValue(cur.return_period)
            || (periodValue(r.return_period) === periodValue(cur.return_period) && /B2BA/i.test(r.section || '') && !/B2BA/i.test(cur.section || ''));
        if (better) best.set(key, r);
    }
    return [...best.values()];
}

let CLIENT_POS = '';

const itcYesNo = (v) => (String(v || '').toUpperCase() === 'N' ? 'No' : 'Yes');

/** GSTR-1 period from the filing date: GSTR-1 for month M is filed in M+1, so take the month before the filing date. */
function periodFromFilingDate(v) {
    const m = String(v || '').trim().match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
    if (!m) return '';
    let mon = +m[2] - 1;
    let yr = +m[3];
    if (mon === 0) { mon = 12; yr -= 1; }
    return `${String(mon).padStart(2, '0')}${yr}`;
}

// GSTR-1 filing period: stored source period, else from the filing date, else the return period.
const filingCodeOf = (inv) => filingPeriodCode(inv.source_period) || periodFromFilingDate(inv.filing_date) || filingPeriodCode(inv.return_period);

/** Portal codes stored in the DB -> the words the reference uses. */
const INV_TYPE_LABEL = { R: 'Regular', SEWP: 'SEZ supplies with payment', SEWOP: 'SEZ supplies without payment', DE: 'Deemed Exports' };
const invTypeLabel = (t) => INV_TYPE_LABEL[String(t || '').trim().toUpperCase()] || (t || 'Regular');

/** DB sometimes joins several names for one GSTIN ("1. A 2. B"); the reference shows the first one. */
const supplierName = (s) => {
    const text = String(s || '');
    const m = text.match(/^\s*1\.\s*(.+?)\s*(?:2\.|$)/);
    return (m ? m[1] : text).trim();
};

function b2bRow(inv) {
    return [
        periodLabel(inv.return_period), supplierName(inv.supplier_name), inv.ctin || '', CLIENT_POS,
        invTypeLabel(inv.inv_typ), inv.rchrg === 'Y' ? 'Yes' : 'No', inv.inum || '', excelDate(inv.idt),
        num(inv.total_val), num(inv.txval), rateOf(), num(inv.igst), num(inv.cgst), num(inv.sgst), num(inv.cess),
        filingCodeOf(inv), dmySlash(inv.filing_date), itcYesNo(inv.itc_available), inv.itc_reason || '',
        inv.source_type || '', '', inv.irn || '', dmySlash(inv.irn_date), '', ''
    ];
}

function cdnrRow(inv) {
    const isDebit = String(inv.inv_typ || '').toLowerCase().includes('debit');
    return [
        periodLabel(inv.return_period), supplierName(inv.supplier_name), inv.ctin || '', CLIENT_POS,
        'Regular', inv.rchrg === 'Y' ? 'Yes' : 'No', isDebit ? 'Debit' : 'Credit', inv.inum || '', excelDate(inv.idt),
        num(inv.total_val), num(inv.txval), rateOf(), num(inv.igst), num(inv.cgst), num(inv.sgst), num(inv.cess),
        filingCodeOf(inv), dmySlash(inv.filing_date), itcYesNo(inv.itc_available), inv.itc_reason || '',
        inv.source_type || '', '', inv.irn || '', dmySlash(inv.irn_date), '', ''
    ];
}

function ecoRow(inv) {
    return [
        periodLabel(inv.return_period), inv.supplier_name || '', inv.ctin || '', CLIENT_POS, inv.inv_typ || 'Regular',
        inv.inum || '', excelDate(inv.idt), num(inv.total_val), num(inv.txval), rateOf(),
        num(inv.igst), num(inv.cgst), num(inv.sgst), num(inv.cess),
        filingCodeOf(inv), dmySlash(inv.filing_date), itcYesNo(inv.itc_available), inv.itc_reason || '',
        inv.source_type || '', '', '', '', '', ''
    ];
}

function isdRow(inv) {
    return [
        periodLabel(inv.return_period), inv.supplier_name || '', inv.ctin || '', inv.inv_typ || '', inv.inum || '',
        excelDate(inv.idt), '', '', num(inv.igst), num(inv.cgst), num(inv.sgst), num(inv.cess),
        filingPeriodCode(inv.source_period), dmySlash(inv.filing_date), itcYesNo(inv.itc_available), '', ''
    ];
}

function impgRow(inv) {
    return [periodLabel(inv.return_period), '', '', inv.inum || '', excelDate(inv.idt), num(inv.txval), num(inv.igst), num(inv.cess), 'No', '', ''];
}

function impgSezRow(inv) {
    return [periodLabel(inv.return_period), inv.supplier_name || '', inv.ctin || '', '', '', inv.inum || '', excelDate(inv.idt), num(inv.txval), num(inv.igst), num(inv.cess), 'No', '', ''];
}

function sheetFor(title, dealerName, gstin, financialYear, timestamp, headers, rows, periodLine = false) {
    const aoa = [
        [`GSTR-2B - ${title}`],
        ['Dealer Name:', dealerName],
        ['GSTIN:', gstin],
        ['FinYear:', financialYear],
        periodLine ? ['Period: '] : [],
        [`GENERATED DATE & TIME :- ${timestamp}`],
        [],
        headers,
        ...rows
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!merges'] = []; // ZERO MERGES
    return ws;
}

function formatTimestamp(d = new Date()) {
    const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getDate())}-${mon[d.getMonth()]}-${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function generateAmendmentSectionWorkbook({ clientInfo = {}, financialYear = '2025-26', invoices = [] }) {
    const dealerName = clientInfo.trade_name || clientInfo.legal_name || 'DEALER';
    const gstin = String(clientInfo.gstin || '').toUpperCase();
    const startYr = (String(financialYear).match(/\d{4}/) || [''])[0];
    const fyLabel = startYr ? `${startYr}-${Number(startYr) + 1}` : String(financialYear);
    const ts = formatTimestamp();

    const b2b = [], cdnr = [], eco = [], isd = [], impg = [], impgSez = [], b2bRej = [], cdnrRej = [];
    for (const inv of invoices) {
        const sec = String(inv.section || 'B2B').toUpperCase();
        const eligible = String(inv.itc_available || '').toUpperCase() !== 'N';
        if (sec.includes('REJECTED') || !eligible) {
            (sec.includes('CDNR') ? cdnrRej : b2bRej).push(inv);
        } else if (sec.includes('CDNR')) cdnr.push(inv);
        else if (sec.includes('ISD')) isd.push(inv);
        else if (sec.includes('IMPGSEZ') || sec.includes('IMPG-SEZ')) impgSez.push(inv);
        else if (sec.includes('IMPG')) impg.push(inv);
        else if (sec.includes('ECO')) eco.push(inv);
        else b2b.push(inv);
    }

    CLIENT_POS = posLabelFor(gstin);
    const nameOf = (r) => supplierName(r.supplier_name) || r.ctin;
    const invOf = (r) => r.inum;
    const sorted = (list) => sortRows(list, nameOf, invOf);

    const wb = XLSX.utils.book_new();
    const add = (name, ws) => XLSX.utils.book_append_sheet(wb, ws, name);
    add('B2B', sheetFor('B2B Invoices', dealerName, gstin, fyLabel, ts, HDR_B2B, sorted(keepLatestPerInvoice(b2b)).map(b2bRow)));
    add('CDNR', sheetFor('CDNR Invoices', dealerName, gstin, fyLabel, ts, HDR_CDNR, sorted(cdnr).map(cdnrRow)));
    // (CDNR rows: note date order, same as B2B)
    add('ECO', sheetFor('ECO Invoices', dealerName, gstin, fyLabel, ts, HDR_ECO, sorted(eco).map(ecoRow)));
    add('ISD', sheetFor('ISD Credits', dealerName, gstin, fyLabel, ts, HDR_ISD, isd.map(isdRow), true));
    add('IMPG', sheetFor('IMPG Goods', dealerName, gstin, fyLabel, ts, HDR_IMPG, impg.map(impgRow), true));
    add('IMPGSEZ', sheetFor('IMPG SEZ', dealerName, gstin, fyLabel, ts, HDR_IMPGSEZ, impgSez.map(impgSezRow), true));
    add('B2B(Rejected)', sheetFor('B2B Invoices (Rejected)', dealerName, gstin, fyLabel, ts, HDR_B2B_REJ, sorted(b2bRej).map(b2bRow)));
    add('CDNR(Rejected)', sheetFor('CDNR Invoices (Rejected)', dealerName, gstin, fyLabel, ts, HDR_CDNR_REJ, sorted(cdnrRej).map(cdnrRow)));

    return { wb, counts: { b2b: b2b.length, cdnr: cdnr.length, eco: eco.length, isd: isd.length, impg: impg.length, impgSez: impgSez.length, b2bRej: b2bRej.length, cdnrRej: cdnrRej.length } };
}

/** Name in the underscore style: GSTR2B_SectionWiseSummary_Amendment_<GSTIN>_<FY>_<HHMMSS>.xlsx */
export function amendmentFileName(gstin, financialYear, now = new Date()) {
    const hhmmss = [now.getHours(), now.getMinutes(), now.getSeconds()].map(n => String(n).padStart(2, '0')).join('');
    const fyNoDash = String(financialYear || '').replace(/[^0-9]/g, '');
    return `GSTR2B_SectionWiseSummary_Amendment_${gstin || 'CLIENT'}_${fyNoDash}_${hhmmss}.xlsx`;
}
