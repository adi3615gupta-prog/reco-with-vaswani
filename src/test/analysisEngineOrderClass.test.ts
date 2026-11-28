import { describe, it, expect } from 'vitest';
import { analyzeSanitizedNotice } from '../lib/geminiTaxEngine';

const order = `Office of : State Tax Officer
Order ReferenceNo.:ZD271022025452YDate : 17/10/2022
Order under section 73
A show cause notice/statement referred to above was issued to you u/s 73 of the Act.
Demand Details :- Total 1,21,630.00 1,07,078.00 20,000.00 0.00 2,48,708.00`;

describe('analysis engine: order is not mistaken for a show-cause notice', () => {
    it('classifies an order whose text mentions a show cause notice as DRC-07', async () => {
        const r: any = await analyzeSanitizedNotice(order);
        expect(r.noticeClassification.formCode).toBe('DRC-07');
    });
});
