import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { section164Deadline, buildPriorFyRows } from '@/lib/priorFyItc';
import { PriorFyItcTable } from '@/components/PriorFyItcTable';
import type { ReconciliationResult, InvoiceRecord } from '@/lib/reconciliation';

const prior = (invoiceNo: string, fy: string, tax: number, supplierName = 'Acme Traders'): ReconciliationResult => ({
  status: 'Prior FY (Excluded)',
  twoBRecord: {
    source: '2B', supplierName, gstin: '27AAAPL1234C1Z5', invoiceNo, invoiceDate: '2025-04-05',
    igst: 0, cgst: tax / 2, sgst: tax / 2, financialYear: fy,
  } as InvoiceRecord,
});

describe('Section 16(4) prior-FY deadline (outer limit 30 Nov of next FY)', () => {
  it('gives 30 Nov of the year after the FY ends', () => {
    expect(section164Deadline('2024-2025')).toEqual(new Date(2025, 10, 30));
  });

  it('returns null for an unknown FY', () => {
    expect(section164Deadline('UNKNOWN')).toBeNull();
    expect(section164Deadline(undefined)).toBeNull();
  });
});

describe('buildPriorFyRows', () => {
  it('marks a FY 2024-25 invoice expired after 30 Nov 2025', () => {
    const rows = buildPriorFyRows([prior('INV/1', '2024-2025', 900)], new Date(2026, 11, 6));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ invoiceNo: 'INV/1', tax: 900, expired: true });
    expect(rows[0].deadline).toEqual(new Date(2025, 10, 30));
  });

  it('marks it claimable on or before 30 Nov 2025', () => {
    const rows = buildPriorFyRows([prior('INV/1', '2024-2025', 900)], new Date(2025, 10, 20));
    expect(rows[0].expired).toBe(false);
  });

  it('ignores rows that are not prior-FY', () => {
    const rows = buildPriorFyRows([{ status: 'Perfect Match' } as ReconciliationResult], new Date(2026, 0, 1));
    expect(rows).toHaveLength(0);
  });

  it('sorts by deadline, earliest first', () => {
    const rows = buildPriorFyRows(
      [prior('NEW', '2025-2026', 100), prior('OLD', '2023-2024', 100)],
      new Date(2026, 0, 1)
    );
    expect(rows.map(r => r.invoiceNo)).toEqual(['OLD', 'NEW']);
  });
});

describe('PriorFyItcTable', () => {
  it('renders each invoice with Expired or Claimable status', () => {
    const rows = buildPriorFyRows(
      [prior('INV/OLD', '2024-2025', 900), prior('INV/NEW', '2025-2026', 400)],
      new Date(2026, 10, 1)
    );
    render(<PriorFyItcTable rows={rows} />);
    expect(screen.getByText('INV/OLD')).toBeInTheDocument();
    expect(screen.getByText('INV/NEW')).toBeInTheDocument();
    expect(screen.getAllByText('Expired').length).toBe(1);
    expect(screen.getAllByText('Claimable').length).toBe(1);
  });

  it('renders nothing when there are no prior-FY rows', () => {
    const { container } = render(<PriorFyItcTable rows={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
