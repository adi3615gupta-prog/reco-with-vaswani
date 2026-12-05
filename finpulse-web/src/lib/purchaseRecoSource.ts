/**
 * Loads the Purchase (Books vs GSTR-2B) month-wise tax from a saved GST reco run into the
 * Monthly Audit 3.2 matrix. Books and GSTR-2B blocks only; GSTR-3B stays manual.
 *
 * Source: the saved run's matched rows. Each row carries the books invoice (prRecord) and/or
 * the GSTR-2B invoice (twoBRecord). Each side is dated by its own invoice date.
 */
import type { MonthPurchase3WayRow, MonthlyPurchaseTaxBreakdown, PurchaseRecoVerification } from '@/lib/monthlyAuditEngine';
import { parseDate } from '@/lib/reconciliation';

export interface PurchaseRecoRows {
  books: MonthlyPurchaseTaxBreakdown;
  gstr2b: MonthlyPurchaseTaxBreakdown;
}

export interface PurchaseFillResult {
  matrix: MonthPurchase3WayRow[];
  filled: number;
  kept: number;
}

const FY_MONTHS = ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'January', 'February', 'March'];
const TAX_FIELDS: ('cgst' | 'sgst' | 'igst')[] = ['cgst', 'sgst', 'igst'];

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const emptyBreakdown = (): MonthlyPurchaseTaxBreakdown => ({ cgst: 0, sgst: 0, igst: 0, cess: 0, nilRated: 0 });

/** FY position: April = 0 ... March = 11. */
export function fyIndexOf(date: Date): number {
  return (date.getMonth() - 3 + 12) % 12;
}

/** Sums the saved matched rows into 12 FY month rows (April first). Months with no invoices stay null. */
export function purchaseRowsFromRecoResults(results: any[]): (PurchaseRecoRows | null)[] {
  const rows: (PurchaseRecoRows | null)[] = FY_MONTHS.map(() => null);
  const rowAt = (i: number): PurchaseRecoRows => {
    if (!rows[i]) rows[i] = { books: emptyBreakdown(), gstr2b: emptyBreakdown() };
    return rows[i] as PurchaseRecoRows;
  };
  (Array.isArray(results) ? results : []).forEach(r => {
    const side = (rec: any, target: 'books' | 'gstr2b') => {
      if (!rec) return;
      const d = parseDate(rec.invoiceDate);
      if (!d) return;
      const block = rowAt(fyIndexOf(d))[target];
      TAX_FIELDS.forEach(f => { block[f] += num(rec[f]); });
    };
    side(r?.prRecord, 'books');
    side(r?.twoBRecord, 'gstr2b');
  });
  return rows;
}

/**
 * Writes the rows into the matrix. Without overwrite only empty (zero) cells are filled.
 * GSTR-3B is never touched.
 */
export function fillPurchaseMatrixFromRows(
  matrix: MonthPurchase3WayRow[],
  rows: (PurchaseRecoRows | null)[],
  opts: { overwrite: boolean }
): PurchaseFillResult {
  const out: MonthPurchase3WayRow[] = matrix.map((r, i) => ({
    ...r,
    month: r.month || FY_MONTHS[i],
    books: { ...r.books },
    gstr2b: { ...r.gstr2b },
    gstr3b: { ...r.gstr3b }
  }));
  let filled = 0;
  let kept = 0;
  rows.forEach((src, i) => {
    if (!src || !out[i]) return;
    (['books', 'gstr2b'] as const).forEach(block => {
      TAX_FIELDS.forEach(field => {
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

/** Purchase tax totals and DRC-01C flag from the matrix, same rules as verifyPurchaseVs2B. */
export function purchaseTotalsFromMatrix(matrix: MonthPurchase3WayRow[], prev: Partial<PurchaseRecoVerification>) {
  let booksTax = 0, twoBTax = 0;
  matrix.forEach(row => {
    booksTax += (row.books?.cgst || 0) + (row.books?.sgst || 0) + (row.books?.igst || 0);
    twoBTax += (row.gstr2b?.cgst || 0) + (row.gstr2b?.sgst || 0) + (row.gstr2b?.igst || 0);
  });
  const tax3b = prev.tax3b ?? 0;
  const taxDiff = Math.abs(tax3b - twoBTax);
  const pct = twoBTax > 0 ? (taxDiff / twoBTax) * 100 : 0;
  const drc = tax3b > twoBTax && (taxDiff > 25000 || pct > 20);
  return {
    monthlyMatrix: matrix,
    booksTax: booksTax > 0 ? booksTax : prev.booksTax,
    twoBTax: twoBTax > 0 ? twoBTax : prev.twoBTax,
    taxDifference: taxDiff,
    isDrc01cTriggered: drc,
    drc01cReason: drc
      ? `GSTR-3B ITC claimed exceeds GSTR-2B by ₹${taxDiff.toLocaleString('en-IN')} (${pct.toFixed(1)}%). Statutory Rule 88D / Form DRC-01C notice risk.`
      : undefined
  };
}
