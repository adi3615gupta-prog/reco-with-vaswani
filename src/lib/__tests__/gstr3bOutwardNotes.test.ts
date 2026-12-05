import { describe, it, expect } from 'vitest';
import {
  createEmptyAnnualWorking,
  createEmptyTaxBreakdown,
  netOutwardCreditNote,
  recalculateMonthData,
} from '@/lib/gstr3bEngine';

function withAmounts(taxable: number, cgst: number, sgst: number) {
  return { ...createEmptyTaxBreakdown(), taxable, cgst, sgst, igst: 0, total: cgst + sgst };
}

describe('GSTR-3B outward credit and debit notes', () => {
  it('debit notes add to Table 3.1 sales and credit notes reduce them', () => {
    const month = createEmptyAnnualWorking().months.October;
    month.outward.b2b = withAmounts(1000, 90, 90);
    month.outward.creditNote = withAmounts(300, 27, 27);
    month.outward.debitNote = withAmounts(200, 18, 18);

    const out = recalculateMonthData(month).outward;

    expect(out.totalSaleWorking.taxable).toBe(900);
    expect(out.totalSaleWorking.cgst).toBe(81);
    expect(out.totalSaleWorking.sgst).toBe(81);
  });

  it('netOutwardCreditNote is credit notes less debit notes', () => {
    const month = createEmptyAnnualWorking().months.October;
    month.outward.creditNote = withAmounts(300, 27, 27);
    month.outward.debitNote = withAmounts(200, 18, 18);

    const net = netOutwardCreditNote(month.outward);

    expect(net.taxable).toBe(100);
    expect(net.cgst).toBe(9);
    expect(net.total).toBe(18);
  });

  it('older saved data without a debitNote bucket still calculates', () => {
    const month = createEmptyAnnualWorking().months.October;
    month.outward.b2b = withAmounts(1000, 90, 90);
    delete (month.outward as { debitNote?: unknown }).debitNote;

    const out = recalculateMonthData(month).outward;

    expect(out.totalSaleWorking.taxable).toBe(1000);
  });
});
