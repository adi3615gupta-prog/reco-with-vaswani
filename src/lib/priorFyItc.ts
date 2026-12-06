import type { ReconciliationResult } from './reconciliation';

export interface PriorFyItcRow {
  invoiceNo: string;
  supplierName: string;
  gstin: string;
  financialYear: string;
  tax: number;
  /** Outer limit for claiming this invoice's ITC. */
  deadline: Date;
  expired: boolean;
}

/** Start year of a 'YYYY-YYYY' financial year string, or null when unknown. */
export function fyStartYear(fy: string | undefined): number | null {
  const m = /^(\d{4})/.exec(fy ?? '');
  return m ? Number(m[1]) : null;
}

/**
 * Section 16(4) outer limit used in the app: 30 November of the year after the FY ends.
 * The rule is "30 Nov of next FY or the annual return filing date, whichever is earlier";
 * the app does not track filing dates, so this is the latest possible date. Confirm with CA.
 */
export function section164Deadline(fy: string | undefined): Date | null {
  const start = fyStartYear(fy);
  return start === null ? null : new Date(start + 1, 10, 30); // month index 10 = November
}

/** Prior-FY rows from a reconciliation run, with deadline and expired flag, earliest deadline first. */
export function buildPriorFyRows(results: ReconciliationResult[], today: Date = new Date()): PriorFyItcRow[] {
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const rows: PriorFyItcRow[] = [];
  for (const r of results) {
    if (r.status !== 'Prior FY (Excluded)') continue;
    const rec = r.twoBRecord ?? r.prRecord;
    if (!rec) continue;
    const deadline = section164Deadline(rec.financialYear);
    if (!deadline) continue;
    rows.push({
      invoiceNo: rec.invoiceNo,
      supplierName: rec.supplierName,
      gstin: rec.gstin,
      financialYear: rec.financialYear ?? '',
      tax: (rec.cgst || 0) + (rec.sgst || 0) + (rec.igst || 0),
      deadline,
      expired: todayStart > deadline.getTime(),
    });
  }
  return rows.sort((a, b) => a.deadline.getTime() - b.deadline.getTime() || a.invoiceNo.localeCompare(b.invoiceNo));
}
