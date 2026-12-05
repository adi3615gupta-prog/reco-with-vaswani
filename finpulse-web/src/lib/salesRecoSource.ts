/**
 * Loads the Sales (R1 vs Books) month-wise totals from a saved reco run into the
 * Monthly Audit 3.1 matrix. Books and GSTR-1 blocks only; GSTR-3B stays manual.
 */
import type { MonthSales3WayRow, MonthlyTaxBreakdown, SalesRecoVerification } from '@/lib/monthlyAuditEngine';
import type { MonthlySummary, TaxBreakdown } from '@/lib/outputReconciliationService';

export interface SavedRecoRun {
  run_id: string;
  run_date: string;
  summary: any;
  metadata: any;
}

export interface SalesRecoRows {
  books: MonthlyTaxBreakdown;
  gstr1: MonthlyTaxBreakdown;
}

export interface FillResult {
  matrix: MonthSales3WayRow[];
  filled: number;
  kept: number;
}

const FY_MONTHS = ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'January', 'February', 'March'];
const SHORT_MONTHS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];
const FILL_FIELDS: (keyof MonthlyTaxBreakdown)[] = ['taxable', 'cgst', 'sgst', 'igst', 'nilRated', 'export'];

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

const toBreakdown = (t: Partial<TaxBreakdown> | undefined, exported: number): MonthlyTaxBreakdown => ({
  taxable: num(t?.taxable),
  cgst: num(t?.cgst),
  sgst: num(t?.sgst),
  igst: num(t?.igst),
  nilRated: num(t?.nilRated),
  export: exported
});

/**
 * Maps saved output-reco month summaries to the 12 FY rows (April first).
 * Books = net sales (after credit notes), GSTR-1 = portal net (after credit notes).
 * Months with no summary return null and are left alone.
 */
export function salesRowsFromRunSummaries(monthly: MonthlySummary[]): (SalesRecoRows | null)[] {
  return SHORT_MONTHS.map(short => {
    const s = monthly.find(m => m.month === short);
    if (!s) return null;
    return {
      books: toBreakdown(s.booksNet, num(s.booksExport?.taxable)),
      gstr1: toBreakdown(s.portalNet, num(s.portalExport?.taxable))
    };
  });
}

/**
 * Writes the rows into the matrix. Without overwrite only empty (zero) cells are filled.
 * GSTR-3B is never touched.
 */
export function fillSalesMatrixFromRows(
  matrix: MonthSales3WayRow[],
  rows: (SalesRecoRows | null)[],
  opts: { overwrite: boolean }
): FillResult {
  const out: MonthSales3WayRow[] = matrix.map((r, i) => ({
    ...r,
    month: r.month || FY_MONTHS[i],
    books: { ...r.books },
    gstr1: { ...r.gstr1 }
  }));
  let filled = 0;
  let kept = 0;
  rows.forEach((src, i) => {
    if (!src || !out[i]) return;
    (['books', 'gstr1'] as const).forEach(block => {
      FILL_FIELDS.forEach(field => {
        const incoming = src[block][field];
        const current = out[i][block][field];
        if (!opts.overwrite && current !== 0 && current !== undefined) {
          if (incoming !== 0) kept++;
          return;
        }
        if (incoming === 0 && (current === 0 || current === undefined)) return;
        out[i][block][field] = incoming;
        filled++;
      });
    });
  });
  return { matrix: out, filled, kept };
}

/** Sales totals and DRC-01B flag from the matrix, same rules as the manual cell editor. */
export function salesTotalsFromMatrix(matrix: MonthSales3WayRow[], prev: Partial<SalesRecoVerification>) {
  let booksTaxable = 0, booksTax = 0, r1Taxable = 0, r1Tax = 0, b3Taxable = 0, b3Tax = 0;
  matrix.forEach(row => {
    booksTaxable += row.books?.taxable || 0;
    booksTax += (row.books?.cgst || 0) + (row.books?.sgst || 0) + (row.books?.igst || 0);
    r1Taxable += row.gstr1?.taxable || 0;
    r1Tax += (row.gstr1?.cgst || 0) + (row.gstr1?.sgst || 0) + (row.gstr1?.igst || 0);
    b3Taxable += row.gstr3b?.taxable || 0;
    b3Tax += (row.gstr3b?.cgst || 0) + (row.gstr3b?.sgst || 0) + (row.gstr3b?.igst || 0);
  });
  const taxDiff = Math.abs(r1Tax - b3Tax);
  const pct = b3Tax > 0 ? (taxDiff / b3Tax) * 100 : 0;
  const drc = r1Tax > b3Tax && (taxDiff > 25000 || pct > 20);
  const booksBase = booksTaxable > 0 ? booksTaxable : (prev.booksTurnover || 0);
  return {
    monthlyMatrix: matrix,
    booksTurnover: booksTaxable > 0 ? booksTaxable : prev.booksTurnover,
    r1Turnover: r1Taxable > 0 ? r1Taxable : prev.r1Turnover,
    gstr3bTurnover: b3Taxable > 0 ? b3Taxable : prev.gstr3bTurnover,
    turnoverDifference: Math.abs(booksTaxable - r1Taxable),
    taxBooks: booksTax > 0 ? booksTax : prev.taxBooks,
    taxR1: r1Tax > 0 ? r1Tax : prev.taxR1,
    tax3b: b3Tax > 0 ? b3Tax : prev.tax3b,
    taxDifference: taxDiff,
    isDrc01bTriggered: drc,
    drc01bReason: drc
      ? `GSTR-1 tax exceeds GSTR-3B by ₹${taxDiff.toLocaleString('en-IN')} (${pct.toFixed(1)}%). Statutory DRC-01B scrutiny notice risk.`
      : undefined,
    eInvoicingApplicable: booksBase > 50000000,
    taxAuditApplicable: booksBase > 100000000
  };
}

/** Reco run dates are stored in UTC as "YYYY-MM-DD HH:MM:SS". */
export function formatRunDate(runDate: string): string {
  const d = new Date(String(runDate || '').replace(' ', 'T') + 'Z');
  return isNaN(d.getTime()) ? String(runDate || '') : d.toLocaleString('en-IN');
}

export function runRecordCount(run: SavedRecoRun): number {
  return num(run.summary?.totalRecords) || num(run.metadata?.totalInvoices);
}

