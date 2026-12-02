import { describe, it, expect } from 'vitest';
import * as xlsxModule from 'xlsx';
import {
  fyRange,
  nextFyLabel,
  filterCurrentYearInv,
  filterPrevYearInCurrentYear,
  filterShownNextPeriod,
  combineOriginalWithNextFy,
  buildAmendedSummaryRows,
  buildTaxPowerReport
} from '../gstr2bReportExports';
import type { Gstr2bExportInvoice } from '../gstr2bFullYearExport';
import { parseGstr2bJsonHelper } from '../../../gstr2b/parsers.js';

const XLSX = (xlsxModule as any).default || xlsxModule;

const inv = (over: Partial<Gstr2bExportInvoice> = {}): Gstr2bExportInvoice => ({
  return_period: 'April 2026',
  section: 'B2B',
  ctin: '27AAACR8220N1Z4',
  supplier_name: 'M. L. INDUSTRIES',
  inum: '100',
  idt: '10-04-2026',
  inv_typ: 'R',
  pos: '27',
  rchrg: 'N',
  itc_available: 'Y',
  itc_reason: '',
  txval: 1000,
  igst: 0,
  cgst: 90,
  sgst: 90,
  cess: 0,
  total_val: 1180,
  source_period: '042026',
  filing_date: '11/05/2026',
  ...over
});

const CLIENT = { trade_name: 'DYP INFRAPROJECTS PRIVATE LIMITED', gstin: '27AAGCD4105L1ZO' };

describe('FY helpers', () => {
  it('builds FY bounds and the next FY label', () => {
    const r = fyRange('2026-27');
    expect(r.start.getFullYear()).toBe(2026);
    expect(r.start.getMonth()).toBe(3); // April
    expect(r.end.getMonth()).toBe(2); // March
    expect(nextFyLabel('2026-27')).toBe('2027-28');
  });
});

describe('report invoice selection', () => {
  it('CurrentYearInv keeps invoices dated inside the FY only', () => {
    const data = [
      inv({ inum: 'IN-APR', idt: '10-04-2026' }),
      inv({ inum: 'OUT-MAR26', idt: '28-03-2026', return_period: 'April 2026' })
    ];
    const out = filterCurrentYearInv(data, '2026-27');
    expect(out.map(x => x.inum)).toEqual(['IN-APR']);
  });

  it('PrevYearInCurrentYear keeps pre-FY invoices shown in an FY period', () => {
    const data = [
      inv({ inum: 'PREV', idt: '28-03-2026', return_period: 'April 2026' }),
      inv({ inum: 'CUR', idt: '10-04-2026', return_period: 'April 2026' })
    ];
    expect(filterPrevYearInCurrentYear(data, '2026-27').map(x => x.inum)).toEqual(['PREV']);
  });

  it('ShownNextPeriod keeps invoices whose 2B period is later than the invoice month', () => {
    const data = [
      inv({ inum: 'SAME', idt: '10-04-2026', return_period: 'April 2026' }),
      inv({ inum: 'NEXT', idt: '18-04-2026', return_period: 'May 2026' })
    ];
    expect(filterShownNextPeriod(data, '2026-27').map(x => x.inum)).toEqual(['NEXT']);
  });

  it('Original-with-next-FY adds next-FY invoices dated inside this FY, without duplicates', () => {
    const thisFy = [inv({ inum: 'A', idt: '10-04-2026' })];
    const nextFy = [
      inv({ inum: 'REP', idt: '20-03-2027', return_period: 'April 2027' }),
      inv({ inum: 'NEWFY', idt: '05-04-2027', return_period: 'April 2027' }),
      inv({ inum: 'A', idt: '10-04-2026', return_period: 'April 2027' })
    ];
    const out = combineOriginalWithNextFy(thisFy, nextFy, '2026-27');
    expect(out.map(x => x.inum).sort()).toEqual(['A', 'REP']);
  });
});

describe('amended summary', () => {
  it('pairs each B2BA with its original invoice and writes two lines', () => {
    const data = [
      inv({ inum: '144', idt: '21-07-2026', return_period: 'July 2026' }),
      inv({ section: 'B2BA', inum: '706', idt: '21-07-2026', return_period: 'August 2026', orig_inum: '144', orig_idt: '21-07-2026' })
    ];
    const { rows, unmatched } = buildAmendedSummaryRows(data, '2026-27');
    expect(unmatched).toBe(0);
    expect(rows).toHaveLength(2);
    // original line: section B2B, original period = shown period = July, 2026
    expect(rows[0][1]).toBe('B2B');
    expect(rows[0][2]).toBe('July, 2026');
    expect(rows[0][3]).toBe('July, 2026');
    expect(rows[0][8]).toBe('144');
    // amended line: section B2BA, amended in August, 2026
    expect(rows[1][1]).toBe('B2BA');
    expect(rows[1][4]).toBe('August, 2026');
    expect(rows[1][8]).toBe('706');
  });

  it('leaves out amendments of previous-FY invoices', () => {
    const data = [
      inv({ section: 'B2BA', inum: '2025-26/17', idt: '30-11-2025', return_period: 'July 2026', orig_inum: '2025-26/17', orig_idt: '30-11-2025' })
    ];
    const { rows, skippedPrevFy } = buildAmendedSummaryRows(data, '2026-27');
    expect(skippedPrevFy).toBe(1);
    expect(rows).toHaveLength(0);
  });

  it('writes amended summary POS as state name only', () => {
    const data = [
      inv({ section: 'B2B', inum: '144', idt: '21-07-2026', return_period: 'July 2026' }),
      inv({ section: 'B2BA', inum: '706', idt: '21-07-2026', return_period: 'August 2026', orig_inum: '144', orig_idt: '21-07-2026' })
    ];
    const { rows } = buildAmendedSummaryRows(data, '2026-27');
    expect(rows[0][7]).toBe('Maharashtra');
  });

  it('counts amendments whose original invoice is not in the data', () => {
    const data = [
      inv({ section: 'B2BA', inum: '900', orig_inum: 'MISSING', return_period: 'August 2026' })
    ];
    const { rows, unmatched } = buildAmendedSummaryRows(data, '2026-27');
    expect(unmatched).toBe(1);
    expect(rows).toHaveLength(2);
    expect(rows[0][2]).toBe('');
  });
});

describe('buildTaxPowerReport', () => {
  const invoices = [
    inv({ inum: 'IN-APR', idt: '10-04-2026' }),
    inv({ section: 'B2BA', inum: '706', idt: '21-07-2026', return_period: 'August 2026', orig_inum: 'IN-APR', orig_idt: '10-04-2026' })
  ];

  it('names the file like TaxPower with the report key, GSTIN and FY', () => {
    const r = buildTaxPowerReport('currentYearInv', { clientInfo: CLIENT, financialYear: '2026-27', invoices });
    expect(r.fileName).toBe('1_Current_Year_Invoices.xlsx');
    expect(r.wb.SheetNames[0]).toBe('B2B');
  });

  it('amended summary uses the 19-column TaxPower header on sheet GSTR2B', () => {
    const r = buildTaxPowerReport('amendedSummary', { clientInfo: CLIENT, financialYear: '2026-27', invoices });
    expect(r.wb.SheetNames).toEqual(['GSTR2B']);
    const rows = XLSX.utils.sheet_to_json(r.wb.Sheets['GSTR2B'], { header: 1, defval: null }) as any[][];
    const header = rows.find(x => x[0] === 'Sr.No') as any[];
    expect(header).toHaveLength(19);
    expect(r.rowCount).toBe(1);
  });

  it('original report ignores next-FY data (TaxPower count)', () => {
    const next = [inv({ inum: 'REP', idt: '20-03-2027', return_period: 'April 2027' })];
    const without = buildTaxPowerReport('originalWithNextFy', { clientInfo: CLIENT, financialYear: '2026-27', invoices });
    const withNext = buildTaxPowerReport('originalWithNextFy', { clientInfo: CLIENT, financialYear: '2026-27', invoices, nextFyInvoices: next });
    expect(withNext.rowCount).toBe(without.rowCount);
  });

  it('current-year report takes invoices dated in the FY from next-FY reported data', () => {
    const next = [inv({ inum: 'LATE', idt: '15-02-2026', return_period: 'April 2026' })];
    const without = buildTaxPowerReport('currentYearInv', { clientInfo: CLIENT, financialYear: '2025-26', invoices });
    const withNext = buildTaxPowerReport('currentYearInv', { clientInfo: CLIENT, financialYear: '2025-26', invoices, nextFyInvoices: next });
    expect(withNext.rowCount).toBe(without.rowCount + 1);
  });

  it('every report workbook has zero merges', () => {
    for (const key of ['currentYearInv', 'prevYearInCurrentYear', 'shownNextPeriod', 'originalWithNextFy', 'amendedSummary'] as const) {
      const r = buildTaxPowerReport(key, { clientInfo: CLIENT, financialYear: '2026-27', invoices });
      for (const name of r.wb.SheetNames) {
        expect(r.wb.Sheets[name]['!merges'] || []).toHaveLength(0);
      }
    }
  });
});

describe('parser keeps original invoice fields for amendments', () => {
  it('stores oinum/oidt on B2BA rows and ont_num/ont_dt on CDNRA rows', () => {
    const raw = {
      data: {
        gstin: '27AAGCD4105L1ZO',
        rtnprd: '082026',
        docdata: {
          b2ba: [{
            ctin: '27AISPN0293L1ZL', trdnm: 'Shree Chintamani Earthmovers',
            inv: [{ inum: '706', idt: '21-07-2026', oinum: '144', oidt: '21-07-2026', val: 109651.5, pos: '27', typ: 'R', rev: 'N', itcavl: 'Y',
              items: [{ num: 1, itm_det: { txval: 92925, iamt: 0, camt: 8363.25, samt: 8363.25, csamt: 0 } }] }]
          }],
          cdnra: [{
            ctin: '27AACFD6891N1ZT', trdnm: 'DYNAMIC DISTRIBUTORS',
            nt: [{ ntty: 'C', ont_num: 'BSRN-96/26-27', ont_dt: '06-06-2026', ntnum: 'BSRN-96A/26-27', nt_dt: '19-06-2026', val: 8100, pos: '27', itcavl: 'Y',
              items: [{ num: 1, itm_det: { txval: 6864.4, iamt: 0, camt: 617.8, samt: 617.8, csamt: 0 } }] }]
          }]
        }
      }
    };
    const out = parseGstr2bJsonHelper(raw, '27AAGCD4105L1ZO', 'August 2026');
    const b2ba = out.invoices.find((x: any) => x.section === 'B2BA');
    expect(b2ba.orig_inum).toBe('144');
    expect(b2ba.orig_idt).toBe('21-07-2026');
    const cdnra = out.invoices.find((x: any) => x.section === 'CDNRA');
    expect(cdnra.orig_inum).toBe('BSRN-96/26-27');
    expect(cdnra.orig_idt).toBe('06-06-2026');
    // normal B2B rows have no original fields
    const b2b = out.invoices.find((x: any) => x.section === 'B2B');
    expect(b2b).toBeUndefined();
  });
});
