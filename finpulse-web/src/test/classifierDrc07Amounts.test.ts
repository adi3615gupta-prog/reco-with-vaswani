import { describe, it, expect } from 'vitest';
// @ts-ignore: JS module
import { extractDemandBreakdown, inferBalancedTotals } from '../../notices/classifier.js';

// Same table shape as the narrative adjudication order: per-head rows, then a grand total
// printed on a separate line. Numbers are generic.
const narrative = `Adjudication Order
[U/s Section 73 (9) of the Maharashtra Goods & Services Tax Act, 2017]
Order In the matter of - ITC claimed beyond time limit u/s 16(4)
Brief Facts of the Case: The taxpayer claimed ITC after the due date.
Objection in brief           Act.       Tax   Interest    Penalty   Total
                              IGST          0       0           0       0
ITC claims after the last     CGST                                 50000
availment of ITC              MGST    40000    36000      5000       50000
                              CESS    40000    36000      5000       0
                              Total  0        0          0          162000
                                       80000   72000      10000
You are hereby directed to make payment within 90 days from service of this order.`;

describe('DRC-07 narrative order: amounts are inferred from balanced totals', () => {
    it('finds the grand total tax, interest and penalty, not the per-head rows', () => {
        const r = inferBalancedTotals(narrative);
        expect(r).toEqual({ tax: 80000, interest: 72000, penalty: 10000, total: 162000 });
    });

    it('extractDemandBreakdown reports the amounts and marks them as inferred', () => {
        const cls = extractDemandBreakdown(narrative);
        expect(cls.taxDemanded).toBe(80000);
        expect(cls.interestDemanded).toBe(72000);
        expect(cls.penaltyDemanded).toBe(10000);
        expect(cls.inferredFromTotals).toBe(true);
    });

    it('returns null when there is no balanced triple', () => {
        expect(inferBalancedTotals('Total 1,000 2,000 3,000 no sum here 7,777 9,999')).toBeNull();
    });
});

describe('DRC-01A intimation amount', () => {
    it('reads tax from the "Total 121630/-" line', () => {
        const t = `Intimation of tax ascertained as being payable under section 73(5)/74(5)
Act Period Tax Interest penalty
Total 121630/-
You are hereby advised to pay the amount of tax as ascertained above`;
        const r = extractDemandBreakdown(t);
        expect(r.taxDemanded).toBe(121630);
        expect(r.interestDemanded).toBe(0);
    });
});

describe('show-cause notice liability', () => {
    it('reads the liability stated in words', () => {
        const t = `NOTICE TO SHOW CAUSE-CUM-DEMAND
II. Tax liability involved – Rs. 15526/- (Rs. Fifteen Thousand Five Hundred Twenty Six Only)
(IGST- Rs. 15526/-, CGST- Rs. 0/- and SGST- Rs. 0/-)`;
        expect(extractDemandBreakdown(t).taxDemanded).toBe(15526);
    });
});
