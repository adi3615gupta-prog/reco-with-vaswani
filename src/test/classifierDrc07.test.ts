import { describe, it, expect } from 'vitest';
// @ts-ignore: JS module
import { classifyNoticeDocument } from '../../notices/classifier.js';

const orderText = `Office of : State Tax Officer
Jurisdiction : AMBOLI_702:PUNE_EAST:Pune:Maharashtra
Order Reference No.: ZD271022025452Y Date : 17/10/2022
GSTIN/ID : 27AZNPB4348J1Z4
Name : SAMPLE TRADER
Tax Period : APR 2018 - MAR 2019
Act/ Rules Provisions :
U/s Section 73 (9) of the Maharashtra Goods & Services Tax Act, 2017
Order under section 73
A show cause notice/statement referred to above was issued to you u/s 73 of the Act for reasons stated therein.
Demand Details :-
Total 1,21,630.00 1,07,078.00 20,000.00 0.00 2,48,708.00
`;

describe('classifier: DRC-07 order is not mistaken for DRC-01', () => {
    it('classifies a DRC-07 order whose text mentions a show cause notice', () => {
        const cls = classifyNoticeDocument('order.pdf', orderText, '');
        expect(cls.formCode).toBe('DRC-07');
    });

    it('still classifies a real DRC-01 show cause notice as DRC-01', () => {
        const scn = `FORM GST DRC-01 [See rule 142(1)]
Show Cause Notice
GSTIN: 27AZNPB4348J1Z4
Reference No.: ZD2701234567890
Tax Period: APR 2018 - MAR 2019
Section 73 of the Act`;
        const cls = classifyNoticeDocument('scn.pdf', scn, '');
        expect(cls.formCode).toBe('DRC-01');
    });
});

describe('classifier: DRC-07 reference is the order own number', () => {
    it('uses the Order Reference No, not the intimation number mentioned in the body', () => {
        const t = `Office of : State Tax Officer
Order ReferenceNo.:ZD271022025452YDate : 17/10/2022
Act/ Rules Provisions : U/s Section 73 (9)
Order under section 73
References- Intimation issued vide No: STO/16(4)/2018-19 - ZD270622069836X Date: 28/06/2022
Show cause Notice u/s 73(1) reference B-ZD270722039928W
Demand Details :- Total 1,21,630.00 1,07,078.00 20,000.00 0.00 2,48,708.00`;
        const cls = classifyNoticeDocument('order.pdf', t, '');
        expect(cls.formCode).toBe('DRC-07');
        expect(cls.portalRefNo).toBe('ZD271022025452Y');
    });

    it('uses the Order No line for narrative orders', () => {
        const t = `Order No. : STO/C-129/16(4)/2022-23/B- PUNE. Dated-12/10/2022
 Adjudication Order
[U/s Section 73 (9) of the Maharashtra Goods & Services Tax Act, 2017]
Intimation issued vide ZD270622069836X and show cause notice ZD270722039928W`;
        const cls = classifyNoticeDocument('order.pdf', t, '');
        expect(cls.formCode).toBe('DRC-07');
        expect(cls.portalRefNo).toBe('STO/C-129/16(4)/2022-23/B- PUNE');
    });
});

describe('classifier: real-document regressions', () => {
    it('an ASMT-10 never gets amounts inferred from random numbers', () => {
        const asmt = `FORM GST ASMT-10 [See Rule 99(1)]
Notice for scrutiny of returns under section 61
GSTIN: 27AAKPA2540D1ZA
Sr No Period Tax Interest 100000 50000 150000
Total 100000 50000 80000 230000 230000`;
        const cls = classifyNoticeDocument('asmt.pdf', asmt, '');
        expect(cls.formCode).toBe('ASMT-10');
        expect(cls.inferredFromTotals).toBeFalsy();
    });

    it('a refund order is RFD-06, not DRC-01', () => {
        const rfd = `FORM GST RFD-06 [See rule 90(3)]
Refund deficiency memo
GSTIN: 27AAFCG7469K1ZZ
Reference No: ZD2701251052312 Date: 24/01/2025`;
        const cls = classifyNoticeDocument('ZD2701251052312_RFD06.pdf', rfd, '');
        expect(cls.formCode).toBe('RFD-06');
    });

    it('a generic word is never taken as the reference', () => {
        const scn = `FORM GST DRC-01 Show Cause Notice
Reference selected by the officer
GSTIN: 27AAPFP0767Q1ZB Tax Period: APR 2018 - MAR 2019 Section 74`;
        const cls = classifyNoticeDocument('scn.pdf', scn, '');
        expect(cls.portalRefNo).not.toBe('erence');
        expect(cls.portalRefNo ? /\d/.test(cls.portalRefNo) : true).toBe(true);
    });
});

describe('classifier: refund order quoting a show cause notice', () => {
    it('RFD-06 header wins over the show cause notice number it quotes', () => {
        const rfd = `FORM-GST-RFD-06 [See rule 92(1)] Refund Sanction/Rejection Order
1. Acknowledgement Number ZD271224075173I
3. Show Cause Notice Number ZD271224115671N
4. Refund Sanction/Rejection Order Number ZD2701251052312`;
        expect(classifyNoticeDocument('x.pdf', rfd, '').formCode).toBe('RFD-06');
    });
});

describe('DRC-01A intimation section', () => {
    it('reports the section the intimation names in its header', () => {
        const t = `FORM GST DRC-01A Part A
Intimation of tax ascertained as being payable under section 73(5) r/w Rule 142(1A)
Total 121630/-`;
        expect(classifyNoticeDocument('a.pdf', t, '').sectionCited).toBe('Section 73(5)');
    });
});
