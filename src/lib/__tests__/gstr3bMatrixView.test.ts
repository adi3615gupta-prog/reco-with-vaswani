import { describe, it, expect } from 'vitest';
import { createEmptyAnnualWorking } from '@/lib/gstr3bEngine';
import { sha256Hex } from '@/lib/contentHash';
import { buildTieOutRows, fyClosingBalances, ruleEightAEnvelope, kpis } from '@/lib/gstr3bMatrixView';

describe('sha256Hex', () => {
  it('hashes the empty string to the known vector', async () => {
    expect(await sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
});

describe('buildTieOutRows', () => {
  it('leaves GSTR-1 and Books as null when not loaded', () => {
    const rows = buildTieOutRows(createEmptyAnnualWorking());
    expect(rows.outward.gstr1.every(v => v === null)).toBe(true);
    expect(rows.outward.books.every(v => v === null)).toBe(true);
    expect(rows.outward.variance.every(v => v === null)).toBe(true);
    expect(rows.itc.books.every(v => v === null)).toBe(true);
  });

  it('computes ITC variance as claimed minus GSTR-2B for each month', () => {
    const data = createEmptyAnnualWorking();
    data.months.April.inward.totalItcAvailable.total = 1000;
    data.months.April.inward.itc2b.total = 900;
    const rows = buildTieOutRows(data);
    expect(rows.itc.claimed[0]).toBe(1000);
    expect(rows.itc.gstr2b[0]).toBe(900);
    expect(rows.itc.variance[0]).toBe(100);
  });
});

describe('fyClosingBalances', () => {
  it('returns zeros when March has no balance (no fallback figures)', () => {
    expect(fyClosingBalances(createEmptyAnnualWorking())).toEqual({ igst: 0, cgst: 0, sgst: 0, total: 0 });
  });

  it('reads the March balance carried forward', () => {
    const data = createEmptyAnnualWorking();
    data.months.March.setoff.balanceCfNextMonth = { taxable: 0, cgst: 5, sgst: 6, igst: 7, total: 18 };
    expect(fyClosingBalances(data)).toEqual({ igst: 7, cgst: 5, sgst: 6, total: 18 });
  });
});

describe('ruleEightAEnvelope', () => {
  it('uses sales-only liability, not RCM', () => {
    const m = createEmptyAnnualWorking().months.April;
    m.outward.totalSaleWorking = { taxable: 0, cgst: 0, sgst: 0, igst: 500, total: 500 };
    m.outward.rcmInward = { taxable: 0, cgst: 0, sgst: 0, igst: 300, total: 300 };
    m.inward.totalItcAvailable = { taxable: 0, cgst: 0, sgst: 0, igst: 800, total: 800 };
    const env = ruleEightAEnvelope(m);
    expect(env.igstLiab).toBe(500);
    expect(env.igstApplied).toBe(500);
  });
});

describe('kpis', () => {
  it('counts locked months and months with cash due from real data', () => {
    const data = createEmptyAnnualWorking();
    data.lockedMonths = { April: true, May: true };
    data.months.June.settlement.balancePayable = { taxable: 0, cgst: 10, sgst: 10, igst: 0, total: 20 };
    const k = kpis(data);
    expect(k.lockedMonths).toBe(2);
    expect(k.monthsWithCash).toBe(1);
    expect(k.cashPayable).toBe(20);
  });
});
