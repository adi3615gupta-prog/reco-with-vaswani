import { describe, it, expect } from 'vitest';
import { reconcile, extractCoreInvoiceNumber, getSummary, type InvoiceRecord, type ReconciliationResult } from '../lib/reconciliation';

describe('GST Purchase Reconciliation Engine - Advanced Matching', () => {
  it('should extract core invoice numbers correctly stripping prefixes, FY tokens, and leading zeros', () => {
    expect(extractCoreInvoiceNumber('BILL-2024-0012')).toBe('12');
    expect(extractCoreInvoiceNumber('INV/24-25/0099')).toBe('99');
    expect(extractCoreInvoiceNumber('GST-2024-05')).toBe('5');
    expect(extractCoreInvoiceNumber('0045')).toBe('45');
    expect(extractCoreInvoiceNumber('AB-1234')).toBe('1234');
  });

  it('should match invoices with prefix/FY differences using core invoice fuzzy matching', () => {
    const prRecords: InvoiceRecord[] = [
      {
        supplierName: 'ABC ENTERPRISES',
        gstin: '27AAAAA0000A1Z5',
        invoiceNo: 'BILL-2024-0012',
        invoiceDate: '2024-05-10',
        igst: 0,
        cgst: 900,
        sgst: 900,
        source: 'PR'
      }
    ];

    const twoBRecords: InvoiceRecord[] = [
      {
        supplierName: 'ABC ENTERPRISES',
        gstin: '27AAAAA0000A1Z5',
        invoiceNo: '12',
        invoiceDate: '2024-05-10',
        igst: 0,
        cgst: 900,
        sgst: 900,
        source: '2B'
      }
    ];

    const results = reconcile(prRecords, twoBRecords, 'input');
    expect(results).toHaveLength(1);
    expect(results[0].status).toBe('Perfect Match');
    expect(results[0].prRecord?.invoiceNo).toBe('BILL-2024-0012');
    expect(results[0].twoBRecord?.invoiceNo).toBe('12');
  });

  it('should link candidate invoices from the same supplier under Value Mismatch when invoice numbers match or core match', () => {
    const prRecords: InvoiceRecord[] = [
      {
        supplierName: 'XYZ PRIVATE LIMITED',
        gstin: '27BBBBB1111B1Z2',
        invoiceNo: 'PUR-101',
        invoiceDate: '2024-06-15',
        igst: 5000,
        cgst: 0,
        sgst: 0,
        source: 'PR'
      }
    ];

    const twoBRecords: InvoiceRecord[] = [
      {
        supplierName: 'XYZ PRIVATE LIMITED',
        gstin: '27BBBBB1111B1Z2',
        invoiceNo: 'XYZ/2024/101',
        invoiceDate: '2024-06-15',
        igst: 5200, // Value mismatch: 5000 vs 5200
        cgst: 0,
        sgst: 0,
        source: '2B'
      }
    ];

    const results = reconcile(prRecords, twoBRecords, 'input');
    expect(results).toHaveLength(1);
    expect(results[0].status).toBe('Value Mismatch');
    expect(results[0].igstDiff).toBe(-200);
    expect(results[0].prRecord).toBeDefined();
    expect(results[0].twoBRecord).toBeDefined();
  });

  it('should NOT pair completely different invoice numbers into Value Mismatch', () => {
    const prRecords: InvoiceRecord[] = [
      {
        supplierName: 'JAGDAMBA SERVICES',
        gstin: '27CSCPD9345R1Z2',
        invoiceNo: '1381',
        invoiceDate: '2025-06-24',
        igst: 0,
        cgst: 1850,
        sgst: 1850,
        source: 'PR'
      }
    ];

    const twoBRecords: InvoiceRecord[] = [
      {
        supplierName: 'JAGDAMBA SERVICES',
        gstin: '27CSCPD9345R1Z2',
        invoiceNo: '2161',
        invoiceDate: '2025-06-23',
        igst: 0,
        cgst: 2160,
        sgst: 2160,
        source: '2B'
      }
    ];

    const results = reconcile(prRecords, twoBRecords, 'input');
    expect(results).toHaveLength(2);

    const notIn2B = results.find(r => r.status === 'Not in 2B');
    const notInBooks = results.find(r => r.status === 'Not in Books');

    expect(notIn2B).toBeDefined();
    expect(notIn2B?.prRecord?.invoiceNo).toBe('1381');

    expect(notInBooks).toBeDefined();
    expect(notInBooks?.twoBRecord?.invoiceNo).toBe('2161');
  });

  it('should NOT pair WINDAIR GAS SOLUTIONS or NANEKAR EARTHMOVERS differing invoice numbers', () => {
    const prRecords: InvoiceRecord[] = [
      {
        supplierName: 'WINDAIR GAS SOLUTIONS LLP',
        gstin: '27ABEFP0941L1Z2',
        invoiceNo: '1553/2025-26',
        invoiceDate: '2025-07-09',
        igst: 0, cgst: 1000, sgst: 1000, source: 'PR'
      },
      {
        supplierName: 'NANEKAR EARTHMOVERS',
        gstin: '27AABFN1234A1Z1',
        invoiceNo: '17/2025/26',
        invoiceDate: '2025-09-08',
        igst: 0, cgst: 500, sgst: 500, source: 'PR'
      }
    ];

    const twoBRecords: InvoiceRecord[] = [
      {
        supplierName: 'WINDAIR GAS SOLUTIONS LLP',
        gstin: '27ABEFP0941L1Z2',
        invoiceNo: '45/2025-26',
        invoiceDate: '2025-04-03',
        igst: 0, cgst: 1000, sgst: 1000, source: '2B'
      },
      {
        supplierName: 'NANEKAR EARTHMOVERS',
        gstin: '27AABFN1234A1Z1',
        invoiceNo: '30/2025/26',
        invoiceDate: '2025-12-21',
        igst: 0, cgst: 500, sgst: 500, source: '2B'
      }
    ];

    const results = reconcile(prRecords, twoBRecords, 'input');
    expect(results).toHaveLength(4);
    const valueMismatch = results.filter(r => r.status === 'Value Mismatch' || r.status === 'Matched (Diff Date)');
    expect(valueMismatch).toHaveLength(0);

    const windairPR = results.find(r => r.prRecord?.invoiceNo === '1553/2025-26');
    const windair2B = results.find(r => r.twoBRecord?.invoiceNo === '45/2025-26');
    expect(windairPR?.remark).toContain('Party net nil but invoice-level gaps are still open');
    expect(windair2B?.remark).toContain('Party net nil but invoice-level gaps are still open');

    const nanekarPR = results.find(r => r.prRecord?.invoiceNo === '17/2025/26');
    const nanekar2B = results.find(r => r.twoBRecord?.invoiceNo === '30/2025/26');
    expect(nanekarPR?.remark).toContain('Party net nil but invoice-level gaps are still open');
    expect(nanekar2B?.remark).toContain('Party net nil but invoice-level gaps are still open');
  });

  it('should handle Tax Type Error without ReferenceError on extraRemark', () => {
    const prRecords: InvoiceRecord[] = [
      {
        supplierName: 'ABC ENTERPRISES',
        gstin: '27AAAAA0000A1Z5',
        invoiceNo: 'INV-1',
        invoiceDate: '2024-05-10',
        igst: 1800,
        cgst: 0,
        sgst: 0,
        source: 'PR'
      }
    ];

    const twoBRecords: InvoiceRecord[] = [
      {
        supplierName: 'ABC ENTERPRISES',
        gstin: '27AAAAA0000A1Z5',
        invoiceNo: 'INV-1',
        invoiceDate: '2024-05-10',
        igst: 0,
        cgst: 900,
        sgst: 900,
        source: '2B'
      }
    ];

    const results = reconcile(prRecords, twoBRecords, 'input');
    expect(results).toHaveLength(1);
    expect(results[0].status).toBe('Tax Type Error');
  });

  it('should safely provide terms across all mode variants without throwing TypeError', async () => {
    const { getTerms, TERMS, normalizeMode } = await import('../lib/mode');
    
    expect(getTerms('input').primaryBookLabel).toBe('Purchase Register');
    expect(getTerms('output').primaryBookLabel).toBe('Sales Register');
    expect(getTerms('2b-to-pr').primaryBookLabel).toBe('Purchase Register');
    expect(getTerms(null).primaryBookLabel).toBe('Purchase Register');
    expect(getTerms(undefined).primaryBookLabel).toBe('Purchase Register');
    expect(getTerms('unknown' as any).primaryBookLabel).toBe('Purchase Register');

    expect(TERMS['2b-to-pr']).toBeDefined();
    expect(TERMS['2b-to-pr'].primaryBookLabel).toBe('Purchase Register');

    expect(normalizeMode('2b-to-pr')).toBe('input');
    expect(normalizeMode('output')).toBe('output');
    expect(normalizeMode(null)).toBe('input');
  });

  it('should NOT match sequential invoice numbers (e.g. 100 vs 1001) via partial prefix match when amounts differ', () => {
    const prRecords: any[] = [
      {
        id: 'pr-1',
        supplierName: 'ACE ENTERPRISES',
        gstin: '27AAAAA0000A1Z5',
        invoiceNo: '100',
        invoiceDate: '2024-05-10',
        igst: 0,
        cgst: 450,
        sgst: 450,
        taxableValue: 5000,
        source: 'PR'
      }
    ];

    const twoBRecords: any[] = [
      {
        id: '2b-1',
        supplierName: 'ACE ENTERPRISES',
        gstin: '27AAAAA0000A1Z5',
        invoiceNo: '1001',
        invoiceDate: '2024-05-10',
        igst: 0,
        cgst: 45000,
        sgst: 45000,
        taxableValue: 500000,
        source: '2B'
      }
    ];

    const results = reconcile(prRecords, twoBRecords, 'input');
    // Invoice 100 and 1001 must NOT match because amounts differ drastically
    expect(results).toHaveLength(2);
    const prResult = results.find(r => r.prRecord?.invoiceNo === '100');
    const twoBResult = results.find(r => r.twoBRecord?.invoiceNo === '1001');
    expect(prResult?.status).toBe('Not in 2B');
    expect(twoBResult?.status).toBe('Not in Books');
  });
});

describe('Review Needed and Duplicate Removed statuses', () => {
  it('counts Review Needed and Duplicate Removed in the summary', () => {
    const s = getSummary([
      { status: 'Review Needed' } as ReconciliationResult,
      { status: 'Review Needed' } as ReconciliationResult,
      { status: 'Duplicate Removed' } as ReconciliationResult,
    ]);
    expect(s.reviewNeeded).toBe(2);
    expect(s.duplicateRemoved).toBe(1);
  });
});

describe('Vendor-scoped name matching and Review Needed (Task 4)', () => {
  const rec = (src: 'PR' | '2B', name: string, gstin: string, inv: string): InvoiceRecord => ({
    source: src, supplierName: name, gstin, invoiceNo: inv, invoiceDate: '2026-04-05',
    igst: 0, cgst: 450, sgst: 450, taxableValue: 10000,
  });

  it('books row with blank GSTIN is Review Needed, never Perfect Match, when only the name fragment matches', () => {
    const res = reconcile(
      [rec('PR', 'Sharma Enterprises', '', 'INV/1')],
      [rec('2B', 'Sharma Electric Works', '09BBBPS9999K1Z3', 'INV/1')],
      'input'
    );
    expect(res[0].status).toBe('Review Needed');
  });

  it('keeps a GSTIN-matched pair as Perfect Match', () => {
    const res = reconcile(
      [rec('PR', 'Acme Traders', '27AAAPL1234C1Z5', 'INV/1')],
      [rec('2B', 'Acme Traders', '27AAAPL1234C1Z5', 'INV/1')],
      'input'
    );
    expect(res[0].status).toBe('Perfect Match');
  });

  it('pairs the name-fragment candidate vendor that holds the same invoice, not another vendor', () => {
    const res = reconcile(
      [rec('PR', 'Sharma Enterprises', '', 'INV/1')],
      [
        rec('2B', 'Sharma Electric Works', '09BBBPS9999K1Z3', 'INV/9'),
        rec('2B', 'Sharma Electric Stores', '07CCCXX1111L1Z9', 'INV/1'),
      ],
      'input'
    );
    const matched = res.find(r => r.prRecord);
    expect(matched?.status).toBe('Review Needed');
    expect(matched?.twoBRecord?.supplierName).toBe('Sharma Electric Stores');
    expect(matched?.twoBRecord?.invoiceNo).toBe('INV/1');
  });
});

describe('Prefix invoice matching is exact in tax and leftover (Task 5)', () => {
  const rec = (src: 'PR' | '2B', inv: string, taxable = 10000): InvoiceRecord => ({
    source: src, supplierName: 'Acme Traders', gstin: '27AAAPL1234C1Z5', invoiceNo: inv, invoiceDate: '2026-04-05',
    igst: 0, cgst: 450, sgst: 450, taxableValue: taxable,
  });

  it('does not match INV/1001 to INV/100 even when taxable differs by Rs 5', () => {
    const res = reconcile([rec('PR', 'INV/1001', 10000)], [rec('2B', 'INV/100', 10005)], 'input');
    expect(res.find(r => r.prRecord)?.status).toBe('Not in 2B');
  });

  it('still matches when the leftover is only a financial-year token (INV/100 vs INV/100/25-26)', () => {
    const res = reconcile([rec('PR', 'INV/100/25-26')], [rec('2B', 'INV/100')], 'input');
    expect(res[0].status).toBe('Perfect Match');
  });

  it('keeps leading-zero and FY-token matches (INV/0012/2526 vs INV/12/25-26)', () => {
    const res = reconcile([rec('PR', 'INV/0012/2526')], [rec('2B', 'INV/12/25-26')], 'input');
    expect(res[0].status).toBe('Perfect Match');
  });
});

describe('Tier-wise global assignment (Task 6)', () => {
  const rec = (src: 'PR' | '2B', date: string, inv = ''): InvoiceRecord => ({
    source: src, supplierName: 'Acme Traders', gstin: '27AAAPL1234C1Z5', invoiceNo: inv, invoiceDate: date,
    igst: 0, cgst: 450, sgst: 450, taxableValue: 10000,
  });

  it('gives the single 2B invoice to the PR row with the closer date, not the first row', () => {
    const res = reconcile(
      [rec('PR', '2026-04-06'), rec('PR', '2026-04-05')],
      [rec('2B', '2026-04-05')],
      'input'
    );
    const byDate = (d: string) => res.find(r => r.prRecord?.invoiceDate === d);
    expect(byDate('2026-04-05')?.twoBRecord).toBeDefined();
    expect(byDate('2026-04-06')?.status).toBe('Not in 2B');
  });

  it('keeps PR-side results in input order', () => {
    const res = reconcile(
      [rec('PR', '2026-04-06', 'INV/A'), rec('PR', '2026-04-05', 'INV/B')],
      [rec('2B', '2026-04-05', 'INV/B')],
      'input'
    );
    expect(res.filter(r => r.prRecord).map(r => r.prRecord!.invoiceNo)).toEqual(['INV/A', 'INV/B']);
  });
});

describe('Date window for blank-invoice fuzzy matches (Task 7)', () => {
  const rec = (src: 'PR' | '2B', date: string, inv = ''): InvoiceRecord => ({
    source: src, supplierName: 'Acme Traders', gstin: '27AAAPL1234C1Z5', invoiceNo: inv, invoiceDate: date,
    igst: 0, cgst: 450, sgst: 450, taxableValue: 10000,
  });

  it('does not match two blank-invoice rows 20 days apart', () => {
    const res = reconcile([rec('PR', '2026-04-05')], [rec('2B', '2026-04-25')], 'input');
    expect(res.find(r => r.prRecord)?.status).toBe('Not in 2B');
  });

  it('matches two blank-invoice rows 13 days apart', () => {
    const res = reconcile([rec('PR', '2026-04-05')], [rec('2B', '2026-04-18')], 'input');
    expect(res.find(r => r.prRecord)?.twoBRecord).toBeDefined();
  });

  it('keeps an exact invoice number 200 days apart as Matched (Diff Date)', () => {
    const res = reconcile([rec('PR', '2026-04-05', 'INV/010')], [rec('2B', '2026-10-25', 'INV/010')], 'input');
    expect(res[0].status).toBe('Matched (Diff Date)');
  });

  it('honours a custom dateWindowDays option', () => {
    const res = reconcile([rec('PR', '2026-04-05')], [rec('2B', '2026-04-25')], { mode: 'input', dateWindowDays: 30 });
    expect(res.find(r => r.prRecord)?.twoBRecord).toBeDefined();
  });
});

describe('Strictness wiring for matching tiers (Task 8)', () => {
  const rec = (src: 'PR' | '2B', date: string, inv = ''): InvoiceRecord => ({
    source: src, supplierName: 'Acme Traders', gstin: '27AAAPL1234C1Z5', invoiceNo: inv, invoiceDate: date,
    igst: 0, cgst: 450, sgst: 450, taxableValue: 10000,
  });

  it('high (exact only): a core-serial-only match is not made', () => {
    const res = reconcile([rec('PR', '2026-04-05', 'INV/0012')], [rec('2B', '2026-04-05', '12')],
      { mode: 'input', documentNoMatchType: 'exact' });
    expect(res.find(r => r.prRecord)?.status).toBe('Not in 2B');
  });

  it('medium (valueDateFallback off): blank invoices with equal value and close date are not paired', () => {
    const res = reconcile([rec('PR', '2026-04-05')], [rec('2B', '2026-04-07')],
      { mode: 'input', valueDateFallback: false });
    expect(res.find(r => r.prRecord)?.status).toBe('Not in 2B');
  });

  it('low (default, valueDateFallback on): the same blank-invoice pair is matched', () => {
    const res = reconcile([rec('PR', '2026-04-05')], [rec('2B', '2026-04-07')], { mode: 'input' });
    expect(res.find(r => r.prRecord)?.twoBRecord).toBeDefined();
  });
});
