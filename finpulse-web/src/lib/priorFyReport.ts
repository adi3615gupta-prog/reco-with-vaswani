import * as XLSX from 'xlsx';
import type { Gstr2bInvoiceRow } from '@/lib/gstr2bTallyEngine';

export interface PriorFyReportRow {
    'Supplier GSTIN': string;
    'Supplier Name': string;
    'Invoice No': string;
    'Invoice Date': string;
    'Taxable Value': number;
    IGST: number;
    CGST: number;
    SGST: number;
    Cess: number;
    Total: number;
}

const num = (v: unknown) => Number(v) || 0;

/** One report row per prior-FY invoice that was not pushed to Tally. */
export function buildPriorFyReportRows(invoices: Gstr2bInvoiceRow[]): PriorFyReportRow[] {
    return invoices.map(inv => {
        const taxable = num(inv.txval);
        const igst = num(inv.igst);
        const cgst = num(inv.cgst);
        const sgst = num(inv.sgst);
        const cess = num(inv.cess);
        return {
            'Supplier GSTIN': inv.ctin ?? '',
            'Supplier Name': inv.supplier_name ?? '',
            'Invoice No': inv.inum ?? '',
            'Invoice Date': inv.idt ?? '',
            'Taxable Value': taxable,
            IGST: igst,
            CGST: cgst,
            SGST: sgst,
            Cess: cess,
            Total: taxable + igst + cgst + sgst + cess,
        };
    });
}

/** Downloads the prior-FY invoices as an Excel report (not pushed to Tally). */
export function exportPriorFyReportXlsx(invoices: Gstr2bInvoiceRow[], financialYear: string): void {
    const ws = XLSX.utils.json_to_sheet(buildPriorFyReportRows(invoices));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Prior FY');
    XLSX.writeFile(wb, `GSTR2B_Prior_FY_Invoices_${financialYear}.xlsx`);
}
