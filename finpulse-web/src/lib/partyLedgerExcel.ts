/**
 * 3.11 debtors & creditors workbook: one file with Debtors, Creditors, Bills and Queries sheets.
 */
import * as XLSX from 'xlsx-js-style';
import type { PartyLedgerRow, PartyQuery } from './partyLedgerScan';
import { flagReasons, recommendationFor } from './partyLedgerScan';

export interface PartyQueryRow extends PartyQuery {
  partyName: string;
  suggestedAction: string;
  amount?: number;
  status?: string;
}

const money = (n: number) => Math.round(Math.abs(n) * 100) / 100;

/** GST to reverse for a party's write-offs: sum of the estimates, or '' when any write-off has no GST split. */
function gstToReverseCell(r: PartyLedgerRow): number | string {
  const list = r.writeOffs || [];
  if (list.length === 0 || list.some(w => w.gstToReverse === null)) return '';
  return list.reduce((s, w) => s + (w.gstToReverse || 0), 0);
}

function balanceSheet(title: string, list: PartyLedgerRow[]): XLSX.WorkSheet {
  const aoa: (string | number)[][] = [
    [`${title} (as on FY end or today)`],
    [],
    ['Party', 'GSTIN', 'Balance (₹)', 'Dr / Cr', 'Flag', 'Written off to P&L (₹)', 'GST to reverse, est. (₹)', 'Recommendation', 'Queries', 'Remarks']
  ];
  list.forEach(r => aoa.push([
    r.name,
    r.gstin || '',
    money(r.closingBalance),
    r.closingBalance < 0 ? 'Cr' : 'Dr',
    flagReasons(r).join('; '),
    (r.writeOffs || []).length > 0 ? money((r.writeOffs || []).reduce((s, w) => s + w.amount, 0)) : '',
    gstToReverseCell(r),
    recommendationFor(r),
    (r.queries || []).map(q => `${q.category} (${q.severity})`).join('; '),
    r.remarks || ''
  ]));
  const total = list.reduce((s, r) => s + Math.abs(r.closingBalance), 0);
  const written = list.reduce((s, r) => s + (r.writeOffs || []).reduce((t, w) => t + w.amount, 0), 0);
  aoa.push([]);
  aoa.push([`Total ${title}`, '', money(total), '', `${list.filter(r => r.abnormal).length} on the wrong side`, written ? money(written) : '']);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 32 }, { wch: 18 }, { wch: 16 }, { wch: 9 }, { wch: 44 }, { wch: 20 }, { wch: 20 }, { wch: 55 }, { wch: 50 }, { wch: 36 }];
  return ws;
}

/** Rows for the Write-offs sheet: one line per creditor write-off, with the estimated GST to reverse. */
export function writeOffAoa(rows: PartyLedgerRow[]): (string | number)[][] {
  const aoa: (string | number)[][] = [
    ['Party', 'GSTIN', 'Voucher type', 'Voucher no.', 'Date', 'Income ledger', 'Written off (₹)', 'GST to reverse, est. (₹)'],
    []
  ];
  let written = 0;
  let gst = 0;
  let gstKnown = true;
  rows.forEach(r => (r.writeOffs || []).forEach(w => {
    written += w.amount;
    if (w.gstToReverse === null) gstKnown = false;
    else gst += w.gstToReverse;
    aoa.push([r.name, r.gstin || '', w.voucherType, w.voucherNumber, w.date, w.incomeLedger, money(w.amount), w.gstToReverse === null ? 'No GST split' : money(w.gstToReverse)]);
  }));
  if (aoa.length === 2) aoa.push(['No creditor written off to P&L in this FY']);
  else {
    aoa.push([]);
    aoa.push(['Total', '', '', '', '', '', money(written), gstKnown ? money(gst) : 'Partly unknown']);
    aoa.push([]);
    aoa.push(['GST to reverse is an estimate: write-off amount x GST share of the creditor\'s FY purchases. Confirm against the purchase bills before reversing in GSTR-3B Table 4(B)(2).']);
  }
  return aoa;
}

export function exportPartyWorkbook(
  rows: PartyLedgerRow[],
  queries: PartyQueryRow[],
  companyName: string,
  fy: string
): void {
  const wb = XLSX.utils.book_new();
  const debtors = rows.filter(r => r.group === 'Sundry Debtors');
  const creditors = rows.filter(r => r.group === 'Sundry Creditors');

  XLSX.utils.book_append_sheet(wb, balanceSheet('Sundry Debtors', debtors), 'Debtors');
  XLSX.utils.book_append_sheet(wb, balanceSheet('Sundry Creditors', creditors), 'Creditors');

  const woSheet = XLSX.utils.aoa_to_sheet(writeOffAoa(creditors));
  woSheet['!cols'] = [{ wch: 32 }, { wch: 18 }, { wch: 14 }, { wch: 16 }, { wch: 12 }, { wch: 30 }, { wch: 18 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, woSheet, 'Write-offs');

  const billAoa: (string | number)[][] = [['Group', 'Party', 'Bill ref', 'Date', 'Open amount (₹)'], []];
  rows.forEach(r => (r.bills || []).forEach(b => billAoa.push([r.group, r.name, b.refNo, b.date, money(b.amount)])));
  const billSheet = XLSX.utils.aoa_to_sheet(billAoa);
  billSheet['!cols'] = [{ wch: 18 }, { wch: 32 }, { wch: 24 }, { wch: 12 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(wb, billSheet, 'Bills');

  const qAoa: (string | number)[][] = [
    ['Sr.no', 'Party', 'Category', 'Severity', 'Query', 'Suggested action', 'Amount (₹)', 'Auditor status'],
    []
  ];
  queries.forEach((q, i) => qAoa.push([i + 1, q.partyName, q.category, q.severity, q.text, q.suggestedAction, q.amount !== undefined ? money(q.amount) : '', q.status || 'Pending']));
  const qSheet = XLSX.utils.aoa_to_sheet(qAoa);
  qSheet['!cols'] = [{ wch: 8 }, { wch: 32 }, { wch: 30 }, { wch: 10 }, { wch: 60 }, { wch: 55 }, { wch: 16 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, qSheet, 'Queries');

  const safeCompany = (companyName || 'Company').replace(/\s+/g, '_');
  XLSX.writeFile(wb, `${safeCompany}_Debtors_Creditors_${fy}.xlsx`);
}
