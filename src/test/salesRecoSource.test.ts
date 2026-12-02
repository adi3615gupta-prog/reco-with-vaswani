import { describe, it, expect } from 'vitest';
import {
  salesRowsFromRunSummaries,
  fillSalesMatrixFromRows,
  salesTotalsFromMatrix,
  formatRunDate
} from '../lib/salesRecoSource';
import { createInitialSales3WayMatrix } from '../lib/monthlyAuditEngine';

const tb = (taxable: number, tax = 0) => ({ taxable, igst: 0, cgst: tax / 2, sgst: tax / 2, nilRated: 0, nonTaxable: 0 });

const summary = (month: string, books: number, portal: number) => ({
  month,
  booksSales: tb(books),
  booksCn: tb(0),
  booksNet: tb(books, books * 0.18),
  portalB2b: tb(portal),
  portalExport: tb(0),
  portalB2c: tb(0),
  portalCn: tb(0),
  portalNil: tb(0),
  portalNet: tb(portal, portal * 0.18),
  variance: tb(0)
});

describe('saved reco report -> 3.1 sales matrix', () => {
  it('maps month summaries onto the FY rows (April first) and leaves missing months empty', () => {
    const rows = salesRowsFromRunSummaries([summary('Apr', 100000, 90000), summary('Mar', 50000, 50000)] as any);
    expect(rows).toHaveLength(12);
    expect(rows[0]?.books.taxable).toBe(100000);
    expect(rows[0]?.gstr1.taxable).toBe(90000);
    expect(rows[11]?.books.taxable).toBe(50000);
    expect(rows[1]).toBeNull();
  });

  it('fills only empty cells by default and keeps existing values', () => {
    const matrix = createInitialSales3WayMatrix();
    matrix[0].books.taxable = 777; // typed by the junior
    const rows = salesRowsFromRunSummaries([summary('Apr', 100000, 90000)] as any);
    const out = fillSalesMatrixFromRows(matrix, rows, { overwrite: false });
    expect(out.matrix[0].books.taxable).toBe(777);
    expect(out.matrix[0].gstr1.taxable).toBe(90000);
    expect(out.kept).toBeGreaterThan(0);
  });

  it('replaces existing values when Overwrite is on', () => {
    const matrix = createInitialSales3WayMatrix();
    matrix[0].books.taxable = 777;
    const rows = salesRowsFromRunSummaries([summary('Apr', 100000, 90000)] as any);
    const out = fillSalesMatrixFromRows(matrix, rows, { overwrite: true });
    expect(out.matrix[0].books.taxable).toBe(100000);
    expect(out.kept).toBe(0);
  });

  it('never touches the GSTR-3B block', () => {
    const matrix = createInitialSales3WayMatrix();
    matrix[0].gstr3b.taxable = 5;
    const rows = salesRowsFromRunSummaries([summary('Apr', 100000, 90000)] as any);
    const out = fillSalesMatrixFromRows(matrix, rows, { overwrite: true });
    expect(out.matrix[0].gstr3b.taxable).toBe(5);
  });

  it('recomputes FY totals and the DRC-01B flag from the filled matrix', () => {
    const rows = salesRowsFromRunSummaries([summary('Apr', 100000, 90000), summary('May', 0, 0)] as any);
    const out = fillSalesMatrixFromRows(createInitialSales3WayMatrix(), rows, { overwrite: false });
    const totals = salesTotalsFromMatrix(out.matrix, {});
    expect(totals.booksTurnover).toBe(100000);
    expect(totals.r1Turnover).toBe(90000);
    expect(totals.taxR1).toBeCloseTo(16200);
    expect(totals.turnoverDifference).toBe(10000);
  });

  it('shows saved run dates in readable form, not the raw UTC string', () => {
    const label = formatRunDate('2026-12-02 10:00:00');
    expect(label).toContain('2026');
    expect(label).not.toBe('2026-12-02 10:00:00');
  });
});
