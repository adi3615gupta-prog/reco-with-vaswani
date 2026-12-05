/**
 * Monthly Audit 3.3 TDS working: rate and threshold checks, and loading the
 * saved Statutory TDS reconciliation (tdsEngine) into the section matrix.
 */
import type { TdsSectionWorkingRow } from '@/lib/monthlyAuditEngine';

/** Usual statutory rates (%) for the sections we check. Other sections are not checked. */
export const TDS_RATE_RULES: Record<string, number[]> = {
  '194C': [1, 2],
  '194J': [2, 10],
  '194I': [2, 10],
  '194Q': [0.1]
};

/**
 * Approximate FY thresholds (₹), checked on the FY total of each row only, not per payment.
 * CA to confirm the limits before relying on these warnings.
 */
export const TDS_THRESHOLDS: Record<string, number> = {
  '194C': 100000,
  '194J': 30000,
  '194I': 240000,
  '194H': 15000,
  '194Q': 5000000,
  '194A': 5000
};

const near = (a: number, b: number) => Math.abs(a - b) < 0.001;

/** Warnings shown under a row. Advisory only: nothing is blocked. */
export function tdsRowWarnings(row: TdsSectionWorkingRow): string[] {
  const out: string[] = [];
  const allowed = TDS_RATE_RULES[row.section];
  if (allowed && row.rate > 0 && !allowed.some(r => near(r, row.rate))) {
    out.push(`Rate ${row.rate}% is not a usual ${row.section} rate (${allowed.join('% / ')}%). Check the rate.`);
  }
  const limit = TDS_THRESHOLDS[row.section];
  if (limit) {
    if (row.actualTaxable > 0 && row.actualTaxable < limit && row.booksTds > 0) {
      out.push(`FY total ₹${row.actualTaxable.toLocaleString('en-IN')} is below the ₹${limit.toLocaleString('en-IN')} limit, but TDS is booked.`);
    }
    if (row.actualTaxable >= limit && row.actualTds > 0 && row.booksTds === 0) {
      out.push(`FY total crosses the ₹${limit.toLocaleString('en-IN')} limit, but no TDS is booked.`);
    }
  }
  return out;
}

export interface TdsSectionAgg {
  booksTaxable: number;
  booksTds: number;
  actualTaxable: number;
  actualTds: number;
  returnTaxable: number;
  returnTds: number;
  rateApplied?: number;
}

/** Minimal shape of a saved TDS reco result row (see tdsEngine TdsReconciliationResult). */
interface SavedTdsResult {
  section?: string;
  booksTaxable?: number;
  booksActualTds?: number;
  booksRequiredTds?: number;
  tracesTaxable?: number;
  tracesTds?: number;
  rateApplied?: number;
}

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/**
 * Sums a saved TDS reco by section.
 * Books = taxable and TDS deducted in books. Actual = taxable on the same base with TDS as per rate.
 * Return = taxable and TDS per Form 26Q (TRACES).
 */
export function tdsAggregatesFromRecoResults(results: SavedTdsResult[]): Map<string, TdsSectionAgg> {
  const map = new Map<string, TdsSectionAgg>();
  results.forEach(r => {
    const section = String(r.section || '').trim();
    if (!section) return;
    const agg = map.get(section) || { booksTaxable: 0, booksTds: 0, actualTaxable: 0, actualTds: 0, returnTaxable: 0, returnTds: 0 };
    agg.booksTaxable += n(r.booksTaxable);
    agg.booksTds += n(r.booksActualTds);
    agg.actualTaxable += n(r.booksTaxable);
    agg.actualTds += n(r.booksRequiredTds);
    agg.returnTaxable += n(r.tracesTaxable);
    agg.returnTds += n(r.tracesTds);
    if (agg.rateApplied === undefined && n(r.rateApplied) > 0) agg.rateApplied = n(r.rateApplied);
    map.set(section, agg);
  });
  return map;
}

export interface TdsFillResult {
  matrix: TdsSectionWorkingRow[];
  filled: number;
  kept: number;
  added: number;
}

const FILL: (keyof TdsSectionAgg)[] = ['booksTaxable', 'booksTds', 'actualTaxable', 'actualTds', 'returnTaxable', 'returnTds'];

/**
 * Writes the aggregates into the matrix by section. Adds a row for a section that is not in the matrix.
 * Without overwrite, only zero cells are filled. Sections with no reco data are left alone.
 */
export function fillTdsMatrixFromAggregates(
  matrix: TdsSectionWorkingRow[],
  aggs: Map<string, TdsSectionAgg>,
  opts: { overwrite: boolean }
): TdsFillResult {
  const out = matrix.map(r => ({ ...r }));
  let filled = 0, kept = 0, added = 0;
  aggs.forEach((agg, section) => {
    let idx = out.findIndex(r => r.section === section);
    if (idx < 0) {
      out.push({
        id: `tds_${section.toLowerCase()}`,
        section,
        natureOfPayment: 'From saved TDS reco',
        rate: agg.rateApplied ?? 0,
        booksTaxable: 0, booksTds: 0, actualTaxable: 0, actualTds: 0, returnTaxable: 0, returnTds: 0,
        remarks: ''
      });
      idx = out.length - 1;
      added++;
    }
    FILL.forEach(field => {
      const incoming = agg[field] as number;
      const current = out[idx][field] as number;
      if (!opts.overwrite && current !== 0 && current !== undefined) {
        if (incoming !== 0) kept++;
        return;
      }
      if (incoming === 0 && (current === 0 || current === undefined)) return;
      (out[idx] as any)[field] = incoming;
      filled++;
    });
  });
  return { matrix: out, filled, kept, added };
}

/**
 * Keeps the Sec 40(a)(ia) auto-estimate working without wiping a typed value:
 * actualTds is recomputed from the rate only if it still holds the previous auto value (or is zero).
 */
export function autoActualTds(row: TdsSectionWorkingRow, newTaxable: number): number {
  const prevAuto = Math.round((row.actualTaxable * row.rate) / 100);
  if (row.actualTds === 0 || row.actualTds === prevAuto) {
    return Math.round((newTaxable * row.rate) / 100);
  }
  return row.actualTds;
}
