import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { buildPriorFyReportRows } from '@/lib/priorFyReport';
import type { Gstr2bInvoiceRow } from '@/lib/gstr2bTallyEngine';

const inv = (over: Partial<Gstr2bInvoiceRow> = {}): Gstr2bInvoiceRow => ({
    ctin: '27AAAAA0000A1Z5',
    supplier_name: 'Vendor One',
    inum: 'INV-1',
    idt: '15-02-2026',
    txval: 1000,
    igst: 0,
    cgst: 90,
    sgst: 90,
    cess: 0,
    ...over,
} as Gstr2bInvoiceRow);

describe('prior-FY report rows', () => {
    it('maps each invoice to a report row with its tax and total', () => {
        const rows = buildPriorFyReportRows([inv()]);
        expect(rows).toEqual([{
            'Supplier GSTIN': '27AAAAA0000A1Z5',
            'Supplier Name': 'Vendor One',
            'Invoice No': 'INV-1',
            'Invoice Date': '15-02-2026',
            'Taxable Value': 1000,
            'IGST': 0,
            'CGST': 90,
            'SGST': 90,
            'Cess': 0,
            'Total': 1180,
        }]);
    });

    it('keeps every invoice in the order given', () => {
        const rows = buildPriorFyReportRows([inv({ inum: 'A' }), inv({ inum: 'B' })]);
        expect(rows.map(r => r['Invoice No'])).toEqual(['A', 'B']);
    });

    it('treats missing or string amounts as numbers', () => {
        const rows = buildPriorFyReportRows([inv({ txval: '500' as unknown as number, igst: undefined as unknown as number, cess: undefined })]);
        expect(rows[0]['Taxable Value']).toBe(500);
        expect(rows[0].IGST).toBe(0);
        expect(rows[0].Total).toBe(680);
    });

    it('empty input gives no rows', () => {
        expect(buildPriorFyReportRows([])).toEqual([]);
    });
});

describe('Gstr2b direct entry: prior-FY invoices are reported, not adjusted into 01-Apr', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../components/Gstr2bDirectEntryTab.tsx'), 'utf8');

    it('no longer offers to push prior-FY invoices dated 01-Apr', () => {
        expect(src).not.toContain('Adjust to 01-Apr');
        expect(src).not.toContain('snapPriorFy: true');
    });

    it('offers a prior-FY report download in the prior-FY dialog', () => {
        expect(src).toContain('Download prior-FY report');
        expect(src).toContain('exportPriorFyReportXlsx');
    });
});
