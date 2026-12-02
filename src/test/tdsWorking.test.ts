import { describe, it, expect } from 'vitest';
import {
  tdsRowWarnings,
  tdsAggregatesFromRecoResults,
  fillTdsMatrixFromAggregates,
  autoActualTds
} from '../lib/tdsWorking';
import { createDefaultTdsSectionMatrix, calculateTdsMatrixTotals } from '../lib/monthlyAuditEngine';

const row = (over: Partial<any>) => ({
  id: 'x', section: '194C', natureOfPayment: '', rate: 2,
  booksTaxable: 0, booksTds: 0, actualTaxable: 0, actualTds: 0, returnTaxable: 0, returnTds: 0,
  remarks: '', ...over
});

describe('3.3 TDS working', () => {
  it('the blank template has no amounts and no pre-written remarks', () => {
    const m = createDefaultTdsSectionMatrix();
    expect(m).toHaveLength(7);
    expect(m.every(r => r.booksTaxable === 0 && r.actualTds === 0 && r.remarks === '')).toBe(true);
    const totals = calculateTdsMatrixTotals(m);
    expect(totals.totalBooksTaxable).toBe(0);
    expect(totals.sec40aDisallowance).toBe(0);
  });

  it('Sec 40(a)(ia) estimate leaves out salary (192)', () => {
    const salaryOnly = [row({ id: 'tds_192', section: '192', rate: 0, actualTaxable: 1000000, actualTds: 100000, booksTds: 0, returnTds: 0 })];
    expect(calculateTdsMatrixTotals(salaryOnly).totalTdsPayable).toBeGreaterThan(0);
    expect(calculateTdsMatrixTotals(salaryOnly).sec40aDisallowance).toBe(0);
  });

  it('warns on a rate that is not a usual statutory rate', () => {
    expect(tdsRowWarnings(row({ section: '194C', rate: 5 })).some(w => w.includes('not a usual'))).toBe(true);
    expect(tdsRowWarnings(row({ section: '194C', rate: 2 }))).toEqual([]);
    expect(tdsRowWarnings(row({ section: '194J', rate: 10 }))).toEqual([]);
  });

  it('warns when the FY total is below the limit but TDS is booked, and when it crosses the limit with no TDS booked', () => {
    const below = tdsRowWarnings(row({ section: '194C', actualTaxable: 50000, booksTds: 1000 }));
    expect(below.some(w => w.includes('below'))).toBe(true);
    const crossed = tdsRowWarnings(row({ section: '194C', actualTaxable: 200000, actualTds: 4000, booksTds: 0 }));
    expect(crossed.some(w => w.includes('crosses'))).toBe(true);
  });

  it('sums a saved TDS reco by section: Books, Actual (as per rate) and Return (26Q)', () => {
    const agg = tdsAggregatesFromRecoResults([
      { section: '194C', booksTaxable: 100000, booksActualTds: 2000, booksRequiredTds: 2000, tracesTaxable: 100000, tracesTds: 2000 },
      { section: '194C', booksTaxable: 50000, booksActualTds: 0, booksRequiredTds: 1000, tracesTaxable: 0, tracesTds: 0 },
      { section: '', booksTaxable: 999 }
    ]);
    expect(agg.size).toBe(1);
    expect(agg.get('194C')).toMatchObject({ booksTaxable: 150000, booksTds: 2000, actualTaxable: 150000, actualTds: 3000, returnTaxable: 100000, returnTds: 2000 });
  });

  it('fills only blank cells by default, replaces with overwrite, and adds sections that are not in the matrix', () => {
    const aggs = tdsAggregatesFromRecoResults([
      { section: '194C', booksTaxable: 100000, booksActualTds: 2000, booksRequiredTds: 2000, tracesTaxable: 100000, tracesTds: 2000 },
      { section: '194Z', booksTaxable: 5000, booksActualTds: 0, booksRequiredTds: 0, tracesTaxable: 0, tracesTds: 0, rateApplied: 1 }
    ]);
    const base = createDefaultTdsSectionMatrix();
    base[0].booksTaxable = 777; // typed by the junior
    const kept = fillTdsMatrixFromAggregates(base, aggs, { overwrite: false });
    expect(kept.matrix.find(r => r.section === '194C')?.booksTaxable).toBe(777);
    expect(kept.matrix.find(r => r.section === '194C')?.returnTds).toBe(2000);
    expect(kept.added).toBe(1);

    const over = fillTdsMatrixFromAggregates(base, aggs, { overwrite: true });
    expect(over.matrix.find(r => r.section === '194C')?.booksTaxable).toBe(100000);
  });

  it('keeps a typed TDS amount when the taxable changes, but recomputes an auto value', () => {
    const typed = row({ rate: 2, actualTaxable: 100000, actualTds: 1500 });
    expect(autoActualTds(typed, 200000)).toBe(1500);
    const auto = row({ rate: 2, actualTaxable: 100000, actualTds: 2000 });
    expect(autoActualTds(auto, 200000)).toBe(4000);
  });
});
