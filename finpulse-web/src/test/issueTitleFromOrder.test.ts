import { describe, it, expect } from 'vitest';
import { analyzeSanitizedNotice } from '../lib/geminiTaxEngine';

describe('issue row names the order own issue and period', () => {
    it('uses "Issues involved" and the tax period from the order text', async () => {
        const text = `Order ReferenceNo.:ZD271022025452YDate : 17/10/2022
Tax Period : APR 2018 - MAR 2019
Act/ Rules Provisions : U/s Section 73 (9)
Summary of the order
1. Tax Period :- APR 2018 - MAR 2019
2. Issues involved :- ITC claimed beyond time limit u/s 16(4)
Demand Details :- Total 1,21,630.00 1,07,078.00 20,000.00 0.00 2,48,708.00`;
        const r: any = await analyzeSanitizedNotice(text);
        const title = r.issueBreakdown?.[0]?.allegationTitle || '';
        expect(title).toContain('ITC claimed beyond time limit u/s 16(4)');
        expect(title).toContain('APR 2018 - MAR 2019');
        expect(title).not.toContain('Discrepancy / Demand Raised');
    });
});
