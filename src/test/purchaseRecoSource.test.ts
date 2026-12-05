import { describe, it, expect } from 'vitest';
import { purchaseRowsFromRecoResults, fillPurchaseMatrixFromRows, purchaseTotalsFromMatrix } from '@/lib/purchaseRecoSource';
import { createInitialPurchase3WayMatrix } from '@/lib/monthlyAuditEngine';

const rec = (invoiceDate: string, igst: number, cgst = 0, sgst = 0) => ({ invoiceDate, igst, cgst, sgst });

describe('3.2 purchase reco source', () => {
  it('puts books and 2B tax into the right FY month, each side by its own invoice date', () => {
    const rows = purchaseRowsFromRecoResults([
      { prRecord: rec('2026-05-14', 100, 50, 50), twoBRecord: rec('2026-05-20', 120, 60, 60) },
      { prRecord: rec('2026-03-02', 10) }, // March = index 11
    ]);
    expect(rows[1]?.books.cgst).toBe(50);
    expect(rows[1]?.books.igst).toBe(100);
    expect(rows[1]?.gstr2b.igst).toBe(120);
    expect(rows[11]?.books.igst).toBe(10);
    expect(rows[11]?.gstr2b.igst).toBe(0);
    expect(rows[0]).toBeNull();
  });

  it('keeps existing values unless overwrite is on, and never touches GSTR-3B', () => {
    const matrix = createInitialPurchase3WayMatrix();
    matrix[1].books.igst = 999;
    matrix[1].gstr3b.igst = 555;
    const rows = purchaseRowsFromRecoResults([{ prRecord: rec('2026-05-14', 100) }]);

    const kept = fillPurchaseMatrixFromRows(matrix, rows, { overwrite: false });
    expect(kept.matrix[1].books.igst).toBe(999);
    expect(kept.kept).toBe(1);

    const over = fillPurchaseMatrixFromRows(matrix, rows, { overwrite: true });
    expect(over.matrix[1].books.igst).toBe(100);
    expect(over.matrix[1].gstr3b.igst).toBe(555);
  });

  it('flags DRC-01C only when 3B claims more ITC than 2B by the statutory threshold', () => {
    const matrix = createInitialPurchase3WayMatrix();
    matrix[0].gstr2b.igst = 100000;
    const totals = purchaseTotalsFromMatrix(matrix, { tax3b: 140000 });
    expect(totals.twoBTax).toBe(100000);
    expect(totals.isDrc01cTriggered).toBe(true);
    expect(purchaseTotalsFromMatrix(matrix, { tax3b: 100000 }).isDrc01cTriggered).toBe(false);
  });
});
