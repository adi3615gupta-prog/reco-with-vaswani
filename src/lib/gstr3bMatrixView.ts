import { GSTR3B_MONTHS, GSTR3BAnnualWorking, GSTR3BMonthData } from '@/lib/gstr3bEngine';

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export interface TieOutRows {
  outward: {
    threeB: number[];
    /** null = source not loaded in this view */
    gstr1: (number | null)[];
    books: (number | null)[];
    variance: (number | null)[];
  };
  itc: {
    claimed: number[];
    gstr2b: number[];
    books: (number | null)[];
    /** claimed minus GSTR-2B */
    variance: number[];
  };
}

/** Real 3B and GSTR-2B values per month; GSTR-1 and Books stay null (no stored source here). */
export function buildTieOutRows(data: GSTR3BAnnualWorking): TieOutRows {
  const months = GSTR3B_MONTHS.map(m => data.months[m]);
  const threeB = months.map(m => num(m?.outward?.totalSaleWorking?.taxable));
  const claimed = months.map(m => num(m?.inward?.totalItcAvailable?.total));
  const gstr2b = months.map(m => num(m?.inward?.itc2b?.total));
  return {
    outward: {
      threeB,
      gstr1: months.map(() => null),
      books: months.map(() => null),
      variance: months.map(() => null),
    },
    itc: {
      claimed,
      gstr2b,
      books: months.map(() => null),
      variance: claimed.map((c, i) => c - gstr2b[i]),
    },
  };
}

/** Closing ECL balances as of 31 March (FY end). Zeros when absent. */
export function fyClosingBalances(data: GSTR3BAnnualWorking) {
  const b = data.months?.March?.setoff?.balanceCfNextMonth;
  const igst = num(b?.igst);
  const cgst = num(b?.cgst);
  const sgst = num(b?.sgst);
  return { igst, cgst, sgst, total: igst + cgst + sgst };
}

/** Rule 88A basis the engine uses: sales-only liability (RCM is paid in cash, not set off). */
export function ruleEightAEnvelope(month: GSTR3BMonthData) {
  const sale = month.outward.totalSaleWorking;
  const itc = month.inward.totalItcAvailable;
  const igstLiab = num(sale.igst);
  const cgstLiab = num(sale.cgst);
  const sgstLiab = num(sale.sgst);
  const igstAvail = Math.max(0, num(itc.igst));
  const cgstAvail = Math.max(0, num(itc.cgst));
  const sgstAvail = Math.max(0, num(itc.sgst));
  const adj = month.setoff.adjustment;
  return {
    igstLiab,
    cgstLiab,
    sgstLiab,
    igstApplied: Math.min(igstAvail, igstLiab),
    cgstOwnApplied: Math.min(cgstAvail, cgstLiab),
    sgstOwnApplied: Math.min(sgstAvail, sgstLiab),
    crossIgstToCgst: Math.max(0, num(adj?.cgst)),
    crossIgstToSgst: Math.max(0, num(adj?.sgst)),
  };
}

export function kpis(data: GSTR3BAnnualWorking) {
  const months = GSTR3B_MONTHS.map(m => data.months[m]);
  const turnover = months.reduce((a, m) => a + num(m?.outward?.totalSaleWorking?.taxable), 0);
  const itcClaimed = months.reduce((a, m) => a + num(m?.inward?.totalItcAvailable?.total), 0);
  const itc2b = months.reduce((a, m) => a + num(m?.inward?.itc2b?.total), 0);
  const cashPayable = months.reduce((a, m) => a + num(m?.settlement?.balancePayable?.total), 0);
  const monthsWithCash = months.filter(m => num(m?.settlement?.balancePayable?.total) > 0).length;
  const lockedMonths = Object.values(data.lockedMonths || {}).filter(Boolean).length;
  return { turnover, itcClaimed, itc2b, itcDiff: itcClaimed - itc2b, cashPayable, monthsWithCash, lockedMonths };
}
