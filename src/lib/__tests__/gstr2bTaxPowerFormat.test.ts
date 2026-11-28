import { describe, it, expect } from 'vitest';
import * as xlsxModule from 'xlsx';
import {
  generateGstr2bFullYearWorkbook,
  formatPeriodLabel,
  formatPosLabel,
  formatInvoiceTypeLabel,
  formatFinYearLabel,
  formatNoteTypeLabel,
  formatFilingPeriodLabel,
  toExcelDateCell,
  deriveTaxRate,
  type Gstr2bExportInvoice
} from '../gstr2bFullYearExport';

const XLSX = (xlsxModule as any).default || xlsxModule;

const base = (over: Partial<Gstr2bExportInvoice> = {}): Gstr2bExportInvoice => ({
  return_period: 'October 2026',
  section: 'B2B',
  ctin: '27aaacr8220n1z4',
  supplier_name: 'M. L. INDUSTRIES',
  inum: 'ABSH/APR18/2627',
  idt: '31-10-2026',
  inv_typ: 'R',
  pos: '27',
  rchrg: 'N',
  itc_available: 'Y',
  itc_reason: '',
  txval: 7000,
  igst: 0,
  cgst: 175,
  sgst: 175,
  cess: 0,
  total_val: 7350,
  source_period: '042026',
  filing_date: '11/05/2026',
  ...over
});

describe('GSTR-2B export: TaxPower layout helpers', () => {
  it('formats the period as "Month, YYYY"', () => {
    expect(formatPeriodLabel('October 2026')).toBe('October, 2026');
    expect(formatPeriodLabel('102026')).toBe('October, 2026');
    expect(formatPeriodLabel('042026')).toBe('April, 2026');
  });

  it('formats POS as "NN-State"', () => {
    expect(formatPosLabel('27')).toBe('27-Maharashtra');
    expect(formatPosLabel('27-Maharashtra')).toBe('27-Maharashtra');
    expect(formatPosLabel('')).toBe('');
  });

  it('maps portal invoice-type codes to words', () => {
    expect(formatInvoiceTypeLabel('R')).toBe('Regular');
    expect(formatInvoiceTypeLabel('SEWP')).toBe('SEZ Supplies with payment');
    expect(formatInvoiceTypeLabel('')).toBe('Regular');
  });

  it('maps note type codes to Credit/Debit', () => {
    expect(formatNoteTypeLabel('C')).toBe('Credit');
    expect(formatNoteTypeLabel('D')).toBe('Debit');
  });

  it('formats the financial year as "2026-2027"', () => {
    expect(formatFinYearLabel('2026-27')).toBe('2026-2027');
    expect(formatFinYearLabel('2026-2027')).toBe('2026-2027');
  });

  it('converts dd-mm-yyyy text into a real date', () => {
    const d = toExcelDateCell('31-10-2026') as Date;
    expect(d).toBeInstanceOf(Date);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(9);
    expect(d.getDate()).toBe(31);
  });

  it('derives the tax rate from tax over taxable value, snapped to a GST slab', () => {
    expect(deriveTaxRate(base({ txval: 7000, cgst: 175, sgst: 175 }))).toBe(5);
    expect(deriveTaxRate(base({ txval: 2012.5, cgst: 181.13, sgst: 181.13 }))).toBe(18);
    expect(deriveTaxRate(base({ txval: 0, cgst: 0, sgst: 0, igst: 0 }))).toBe(0);
  });
});

describe('GSTR-2B export: workbook output', () => {
  const invoices: Gstr2bExportInvoice[] = [
    base(),
    base({ section: 'B2BA', inum: '706', idt: '21-07-2026', return_period: 'August 2026' }),
    base({ section: 'CDNR', inum: '45', idt: '16-07-2026', inv_typ: 'C', return_period: 'July 2026' }),
    base({ section: 'CDNRA', inum: 'CN/2', idt: '10-07-2026', inv_typ: 'D', return_period: 'July 2026' })
  ];
  const wb = generateGstr2bFullYearWorkbook({
    clientInfo: { trade_name: 'DYP INFRAPROJECTS PRIVATE LIMITED', gstin: '27AAGCD4105L1ZO' },
    financialYear: '2026-27',
    invoices
  });

  it('writes the TaxPower sheet order', () => {
    expect(wb.SheetNames.slice(0, 4)).toEqual(['B2B', 'B2BA', 'CDNR', 'CDNRA']);
  });

  it('keeps B2B to the 25 invoice columns, with no side summary blocks', () => {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets['B2B'], { header: 1, defval: null }) as any[][];
    const header = rows.find(r => r[0] === 'Period') as any[];
    expect(header).toHaveLength(25);
    expect(header).not.toContain('MONTHS');
    expect(header).not.toContain('PARTY NAME');
    const finRow = rows.find(r => r[0] === 'FinYear:') as any[];
    expect(finRow[2]).toBe('2026-2027');
  });

  it('writes the B2B data row in TaxPower format', () => {
    const ws = wb.Sheets['B2B'];
    expect(ws['A9'].v).toBe('October, 2026');
    expect(ws['D9'].v).toBe('27-Maharashtra');
    expect(ws['E9'].v).toBe('Regular');
    expect(ws['G9'].v).toBe('ABSH/APR18/2627');
    expect(ws['H9'].t).toBe('d');
    expect(ws['K9'].v).toBe(5);
  });

  it('puts B2BA invoices on their own sheet, not in B2B', () => {
    const b2b = XLSX.utils.sheet_to_json(wb.Sheets['B2B'], { header: 1, defval: null }) as any[][];
    const b2ba = XLSX.utils.sheet_to_json(wb.Sheets['B2BA'], { header: 1, defval: null }) as any[][];
    expect(b2b.some(r => r[6] === '706')).toBe(false);
    expect(b2ba.some(r => r[8] === '706')).toBe(true);
  });

  it('writes CDNR/CDNRA note types as Credit/Debit with Regular invoice type', () => {
    const ws = wb.Sheets['CDNR'];
    expect(ws['E9'].v).toBe('Regular');
    expect(ws['G9'].v).toBe('Credit');
    const wsA = wb.Sheets['CDNRA'];
    expect(wsA['G9'].v).toBe('Debit');
  });

  it('keeps every merge list empty', () => {
    for (const name of wb.SheetNames) {
      expect(wb.Sheets[name]['!merges'] || []).toHaveLength(0);
    }
  });
});

describe('GSTR-2B export: POS names and filing period', () => {
  it('maps a state name back to "NN-State"', () => {
    expect(formatPosLabel('Maharashtra')).toBe('27-Maharashtra');
    expect(formatPosLabel('maharashtra')).toBe('27-Maharashtra');
  });

  it('writes the filing period as "Month,YYYY" from any input format', () => {
    expect(formatFilingPeriodLabel("Oct'26")).toBe('October,2026');
    expect(formatFilingPeriodLabel("Aug'26")).toBe('August,2026');
    expect(formatFilingPeriodLabel('102026')).toBe('October,2026');
    expect(formatFilingPeriodLabel('October 2026')).toBe('October,2026');
    expect(formatFilingPeriodLabel('')).toBe('');
  });
});

import { formatReportWorkbook } from '../gstr2bReportFormatting';

describe('GSTR-2B report formatting', () => {
  it('styles the header, formats money and dates, freezes panes and adds a filter', () => {
    const wbF = generateGstr2bFullYearWorkbook({
      clientInfo: { trade_name: 'DYP', gstin: '27AAGCD4105L1ZO' },
      financialYear: '2026-27',
      invoices: [base()]
    });
    formatReportWorkbook(wbF);
    const ws: any = wbF.Sheets['B2B'];
    expect(ws['A8'].s.font.bold).toBe(true);           // header row 8
    expect(ws['I9'].z).toBe('#,##0.00');                // Invoice Value
    expect(ws['K9'].z).toBe('0.00');                    // Tax Rate
    expect(ws['H9'].z).toBe('dd-mm-yyyy');              // Invoice Date
    expect(ws['!freezeRow']).toBe(8);
    expect(ws['!autofilter'].ref).toMatch(/^A8:/);
    expect(ws['!merges'] || []).toHaveLength(0);
  });
});
