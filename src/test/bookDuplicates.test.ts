import { describe, it, expect } from 'vitest';
import { removeDuplicateBookRows, buildBooksRows } from '../lib/bookDuplicates';
import type { InvoiceRecord } from '../lib/reconciliation';

const rec = (over: Partial<InvoiceRecord> = {}): InvoiceRecord => ({
  supplierName: 'Acme Traders Pvt Ltd',
  gstin: '27AAAPL1234C1Z5',
  invoiceNo: 'INV/001',
  invoiceDate: '2026-04-05',
  igst: 0,
  cgst: 450,
  sgst: 450,
  source: 'PR',
  sourceLabel: 'Purchase Register',
  ...over,
});

describe('removeDuplicateBookRows', () => {
  it('keeps the register copy and drops the journal copy of the same bill', () => {
    const pr = rec({ sourceLabel: 'Purchase Register' });
    const jv = rec({ sourceLabel: 'Journal' });
    const { kept, removed } = removeDuplicateBookRows([pr, jv]);
    expect(kept).toHaveLength(1);
    expect(kept[0].sourceLabel).toBe('Purchase Register');
    expect(removed).toHaveLength(1);
    expect(removed[0].reason).toBe('Same bill in Journal and Register');
    expect(removed[0].keptFrom).toBe('Purchase Register');
    expect(removed[0].keptInvoiceNo).toBe('INV/001');
  });

  it('drops a third copy repeated inside the register', () => {
    const { kept, removed } = removeDuplicateBookRows([rec(), rec(), rec()]);
    expect(kept).toHaveLength(1);
    expect(removed).toHaveLength(2);
    expect(removed.every((r) => r.reason === 'Same bill repeated in Register')).toBe(true);
  });

  it('does not merge rows whose invoice number is blank', () => {
    const { kept, removed } = removeDuplicateBookRows([rec({ invoiceNo: '' }), rec({ invoiceNo: '' })]);
    expect(kept).toHaveLength(2);
    expect(removed).toHaveLength(0);
  });

  it('does not merge the same invoice with different tax', () => {
    const { kept, removed } = removeDuplicateBookRows([rec(), rec({ cgst: 460 })]);
    expect(kept).toHaveLength(2);
    expect(removed).toHaveLength(0);
  });

  it('buildBooksRows keeps the register copy when a journal repeats it', () => {
    const pr = rec({ sourceLabel: 'Purchase Register' });
    const jv = rec({ sourceLabel: 'Journal' });
    const { rows, removed } = buildBooksRows([pr], [jv]);
    expect(rows).toHaveLength(1);
    expect(rows[0].sourceLabel).toBe('Purchase Register');
    expect(removed).toHaveLength(1);
  });

  it('keeps input order of the kept rows', () => {
    const a = rec({ invoiceNo: 'INV/A' });
    const b = rec({ invoiceNo: 'INV/B' });
    const c = rec({ invoiceNo: 'INV/A', sourceLabel: 'Journal' });
    const { kept } = removeDuplicateBookRows([a, b, c]);
    expect(kept.map((r) => r.invoiceNo)).toEqual(['INV/A', 'INV/B']);
  });
});
