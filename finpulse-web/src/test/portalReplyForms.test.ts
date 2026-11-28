import { describe, it, expect } from 'vitest';
import {
    appealDeadlines,
    appealLimitationStatus,
    attachmentsFor,
    buildAsmt11PortalForm,
    buildDrc01aPartBForm,
    buildDrc06PortalForm,
    buildNotif22AnnexureA,
    parseNoticeDate,
} from '../lib/portalReplyForms';
import { generateNoticeReply, generatePortalPack } from '../lib/noticeReplyGenerator';

const common = {
    gstin: '27AABCS1429B1Z1',
    legalName: 'Vaswani Industries',
    noticeRef: 'ZD270324001',
    noticeDate: '10/03/2024',
    financialYear: '2018-19',
    signatory: 'A. Partner',
    designation: 'Partner',
};

const reco: any = {
    noticeId: 'NOT-1',
    referenceNo: 'ZD270324001',
    gstin: '27AABCS1429B1Z1',
    financialYear: '2018-19',
    totalDemanded: 50000,
    explainedAmount: 40000,
    unexplainedResidual: 10000,
    explanations: [],
    invoiceLedger: [],
};

const notice: any = {
    client_gstin: '27AABCS1429B1Z1',
    client_legal_name: 'Vaswani Industries',
    reference_no: 'ZD270324001',
    issue_date: '10/03/2024',
    financial_year: '2018-19',
    total_demanded: 50000,
    communication_date: '10/03/2024',
};

describe('appeal limitation (S.107(1) and S.107(4))', () => {
    it('parses dd/mm/yyyy and yyyy-mm-dd', () => {
        expect(parseNoticeDate('18/03/2024')?.getMonth()).toBe(2);
        expect(parseNoticeDate('2024-03-18')?.getDate()).toBe(18);
        expect(parseNoticeDate('')).toBeNull();
    });

    it('computes the 3-month and outer limits from communication date', () => {
        const dl = appealDeadlines('18/03/2024');
        expect(dl?.threeMonthEnd).toBe('18/06/2024');
        expect(dl?.outerLimit).toBe('18/07/2024');
    });

    it('classifies a filing a month late as condonation-only', () => {
        expect(appealLimitationStatus('18/03/2024', '10/06/2024')).toBe('WITHIN_LIMIT');
        expect(appealLimitationStatus('18/03/2024', '10/07/2024')).toBe('CONDONATION_ONLY');
    });

    it('flags the Steadfast-type case (filed 5 months after order) as time-barred', () => {
        expect(appealLimitationStatus('18/03/2024', '22/08/2024')).toBe('TIME_BARRED');
    });

    it('returns UNKNOWN when the communication date is missing', () => {
        expect(appealLimitationStatus('', '22/08/2024')).toBe('UNKNOWN');
        expect(appealDeadlines('')).toBeNull();
    });
});

describe('portal forms match the folder replies', () => {
    it('ASMT-11 carries the admitted/paid table and the verification declaration', () => {
        const text = buildAsmt11PortalForm(common, {
            replyText: 'Reconciliation attached.',
            taxPeriod: '2018-19',
            admitted: [{ taxPeriod: 'APR-2018 to MAR-2019', act: 'CGST', tax: 1000, interest: 0, penalty: 0, admitted: true }],
        });
        expect(text).toContain('FORM GST ASMT-11 [See Rule 99(2)]');
        expect(text).toContain('Detail of notice: Reference No.: ZD270324001');
        expect(text).toContain('Amount admitted and paid');
        expect(text).toContain('Admitted & paid');
        expect(text).toContain('solemnly affirm');
    });

    it('ASMT-11 says NA when nothing is admitted', () => {
        const text = buildAsmt11PortalForm(common, { replyText: 'x', taxPeriod: '2018-19', admitted: [] });
        expect(text).toContain('6. Amount admitted and paid, if any:\n  NA');
    });

    it('DRC-06 has the SCN block and a Documents uploaded list', () => {
        const att = attachmentsFor('DRC_06', { financialYears: ['2018-19'], drc03Paid: true });
        const text = buildDrc06PortalForm(common, { replyText: 'Reply text', drc03Paid: true, attachments: att });
        expect(text).toContain('Form GST DRC-06 [See Rule 142(4)]');
        expect(text).toContain('Details of Show Cause Notice: Reference No. ZD270324001');
        expect(text).toContain('Documents uploaded:');
        expect(text).toContain('DRC-03 copy');
    });

    it('DRC-01A Part B uses Rule 142(2A) and lists the credit ledger per FY', () => {
        const att = attachmentsFor('DRC_01A_PART_B', { financialYears: ['2022-23', '2023-24'], drc03Paid: false });
        const text = buildDrc01aPartBForm(common, { intimationId: 'ZD2702250427', caseRef: 'AD2702250227', replyText: 'x', drc03Paid: false, attachments: att });
        expect(text).toContain('[See Rule 142(2A)]');
        expect(text).toContain('Electronic Credit Ledger FY 2022-23');
        expect(text).toContain('Electronic Credit Ledger FY 2023-24');
        expect(text).not.toContain('DRC-03 voluntary payment copy');
    });

    it('APL-01 pack reports the limitation from the communication date', () => {
        const pack = generatePortalPack('APL_01', notice, reco, {
            communicationDate: '18/03/2024',
            filedOn: '22/08/2024',
        });
        expect(pack.limitation).toContain('3-month limit 18/06/2024');
        expect(pack.limitation).toContain('TIME_BARRED');
    });

    it('APL-01 pack warns when communication date is missing', () => {
        const pack = generatePortalPack('APL_01', { ...notice, communication_date: undefined }, reco, {});
        expect(pack.limitation).toContain('cannot be checked');
    });

    it('Notification 22/2024 Annexure A splits S.16(5) and S.16(6) with totals', () => {
        const text = buildNotif22AnnexureA({ ...common, orderRef: 'ZD270424058701F', orderDate: '29/04/2024' }, [
            { fy: '2018-19', portion: '16(5)', igst: 100, cgst: 200, sgst: 200, cess: 0, interest: 50, penalty: 10 },
            { fy: '2019-20', portion: '16(6)', igst: 0, cgst: 300, sgst: 300, cess: 0, interest: 0, penalty: 0 },
        ]);
        expect(text).toContain('3(a) Portion eligible under S.16(5):');
        expect(text).toContain('3(b) Portion eligible under S.16(6):');
        expect(text).toContain('Total | 100 | 500 | 500 | 0 | 1,100 | 50 | 10');
    });

    it('generateNoticeReply keeps the letter and adds the portal pack', () => {
        const r = generateNoticeReply('DRC_06', notice, reco, { companyLegalName: 'Vaswani Industries' });
        expect(r.formName).toBe('Form GST DRC-06');
        expect(r.html).toContain('FORM GST DRC-06');
        expect(r.portalForm).toContain('Documents uploaded:');
        expect(r.annexureIndex).toContain('INDEX OF DOCUMENTS');
        expect(r.coveringLetter).toContain('Yours faithfully');
    });

    it('RO_REPLY returns the additional-information reply', () => {
        const r = generateNoticeReply('RO_REPLY', notice, reco, {});
        expect(r.portalForm).toContain('Reply to notice seeking additional information');
        expect(r.portalForm).toContain('Documents filed:');
    });
});

describe('no assumed positions in filed text', () => {
    it('without reply text the form carries a placeholder, not a dispute claim', () => {
        const r = generateNoticeReply('DRC_06', notice, reco, {});
        expect(r.portalForm).toContain('[REPLY REASONING TO BE ENTERED BY THE SIGNATORY BEFORE FILING]');
        expect(r.portalForm).not.toContain('is disputed on the grounds');
    });

    it('bank statements are listed only when the signatory confirms them', () => {
        const without = generateNoticeReply('DRC_06', notice, reco, {});
        expect(without.portalForm).not.toContain('Bank statements');
        const withBank = generateNoticeReply('DRC_06', notice, reco, { bankIncluded: true });
        expect(withBank.portalForm).toContain('Bank statements');
    });

    it('DRC-01A carries the case reference and the not-acceptable statement when set', () => {
        const r = generateNoticeReply('DRC_01A_PART_B', notice, reco, { caseRef: 'AD270225022705A', liabilityAccepted: false, replyText: 'Input credit reconciled.' });
        expect(r.portalForm).toContain('Case Proceeding Reference: AD270225022705A');
        expect(r.portalForm).toContain('The liability ascertained is not acceptable.');
        expect(r.portalForm).toContain('Input credit reconciled.');
    });
});

describe('APL-01 end-to-end on real folder appeals', () => {
    const recoDG: any = { noticeId: 'DG', referenceNo: 'ZD271022025452Y', gstin: '27AZNPB4348J1Z4', financialYear: '2018-19', totalDemanded: 248708, explainedAmount: 0, unexplainedResidual: 248708, explanations: [], invoiceLedger: [] };
    const noticeDG: any = { client_gstin: '27AZNPB4348J1Z4', client_legal_name: 'DEEP GAS SYSTEM', reference_no: 'ZD271022025452Y', issue_date: '17/10/2022', financial_year: '2018-19', total_demanded: 248708 };

    it('Deep Gas: communication 17/02/2023 (from the filed APL-01), filed 27/01/2024 is time-barred', () => {
        const pack = generatePortalPack('APL_01', noticeDG, recoDG, {
            officerTitle: 'THE STATE TAX OFFICER, AMBOLI_702',
            communicationDate: '17/02/2023',
            filedOn: '27/01/2024',
            apl01: {
                authorisedRep: 'CA. Vipul Patel',
                address: 'B-19, World of Mother, Akurdi, Pune 411035',
                briefIssue: 'ITC claimed after the time limit under section 16(4)',
                amountRows: [
                    { head: 'Central tax', tax: 60815, interest: 53539, penalty: 10000, fees: 0, others: 0 },
                    { head: 'State/UT tax', tax: 60815, interest: 53539, penalty: 10000, fees: 0, others: 0 },
                ],
                wishToBeHeard: true,
                preDepositRef: 'DC2705230152814',
                preDepositAmount: 15204,
            },
        });
        const f = pack.portalForm || '';
        expect(f).toContain('7. Date of communication of the order appealed against: 17/02/2023');
        expect(f).toContain('6. Designation and address of officer passing the order: THE STATE TAX OFFICER, AMBOLI_702');
        expect(f).toContain('Central tax: tax 60,815 | interest 53,539 | penalty 10,000');
        expect(f).toContain('Total under dispute: 2,48,708');
        expect(f).toContain('10. Whether the appellant wishes to be heard in person: Yes');
        expect(f).toContain('challan DC2705230152814, amount Rs. 15,204');
        expect(pack.limitation).toContain('3-month limit 17/05/2023');
        expect(pack.limitation).toContain('outer limit with condonation 17/06/2023');
        expect(pack.limitation).toContain('TIME_BARRED');
    });

    it('Bluesurf: communicated and filed 01/12/2022, within the 3-month limit', () => {
        const recoBS: any = { noticeId: 'BS', referenceNo: 'ZD271222003822V', gstin: '27AAQFB0679L1ZV', financialYear: '2018-19', totalDemanded: 258014, explainedAmount: 0, unexplainedResidual: 258014, explanations: [], invoiceLedger: [] };
        const noticeBS: any = { client_gstin: '27AAQFB0679L1ZV', client_legal_name: 'BLUESURF ENGINEERING SOLUTIONS', reference_no: 'ZD271222003822V', issue_date: '01/12/2022', financial_year: '2018-19', total_demanded: 258014 };
        const pack = generatePortalPack('APL_01', noticeBS, recoBS, {
            communicationDate: '01/12/2022',
            filedOn: '01/12/2022',
            apl01: { amountRows: [
                { head: 'Central tax', tax: 69195, interest: 49812, penalty: 10000, fees: 0, others: 0 },
                { head: 'State/UT tax', tax: 69195, interest: 49812, penalty: 10000, fees: 0, others: 0 },
            ] },
        });
        expect(pack.limitation).toContain('WITHIN_LIMIT');
        expect(pack.portalForm).toContain('Total under dispute: 2,58,014');
    });
});
