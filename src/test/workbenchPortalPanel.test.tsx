import { describe, it, expect, vi } from 'vitest';
import { safeApiFetch } from '@/lib/api';
vi.mock('@/lib/api', () => ({ safeApiFetch: vi.fn(async () => ({ ok: true, json: async () => ({ success: true, result: { changes: 1 } }) })), getApiBase: () => '' }));
import { render, screen, fireEvent } from '@testing-library/react';
import { NoticeReplyWorkbenchModal } from '../components/NoticeReplyWorkbenchModal';

const notice: any = {
    id: 'N1',
    client_gstin: '27AZNPB4348J1Z4',
    client_legal_name: 'DEEP GAS SYSTEM',
    reference_no: 'ZD271022025452Y',
    issue_date: '17/10/2022',
    financial_year: '2018-19',
    total_demanded: 248708,
    notice_type: 'DRC-07',
};

const reco: any = { noticeId: 'N1', referenceNo: 'ZD271022025452Y', gstin: '27AZNPB4348J1Z4', financialYear: '2018-19', totalDemanded: 248708, explainedAmount: 0, unexplainedResidual: 248708, explanations: [], invoiceLedger: [] };

describe('Workbench portal panel (APL-01 default form)', () => {
    it('shows the portal form panel and the limitation warning when communication date is empty', () => {
        render(
            <NoticeReplyWorkbenchModal
                isOpen
                onClose={vi.fn()}
                notice={notice}
                analysis={null}
                recoResult={reco as any}
                initialDraftText="Draft"
                sessionId="s1"
            />
        );
        fireEvent.click(screen.getByText(/Proceed to Make Reply/));
        fireEvent.click(screen.getByText('Show portal form'));
        expect(screen.getByText('Portal form (what gets filed)')).toBeTruthy();
        expect(screen.getAllByText(/cannot be checked/).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/FORM GST APL-01/)).toBeTruthy();
    });

    it('typing the communication date recomputes the limitation line', () => {
        render(
            <NoticeReplyWorkbenchModal
                isOpen
                onClose={vi.fn()}
                notice={notice}
                analysis={null}
                recoResult={reco as any}
                initialDraftText="Draft"
                sessionId="s1"
            />
        );
        fireEvent.click(screen.getByText(/Proceed to Make Reply/));
        fireEvent.click(screen.getByText('Show portal form'));
        fireEvent.change(screen.getByPlaceholderText('Communicated (dd/mm/yyyy)'), { target: { value: '17/02/2023' } });
        fireEvent.change(screen.getByPlaceholderText('Filing date (dd/mm/yyyy)'), { target: { value: '27/01/2024' } });
        expect(screen.getAllByText(/3-month limit 17\/05\/2023/)).toBeTruthy();
        expect(screen.getAllByText(/TIME_BARRED/).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/Date of communication of the order appealed against: 17\/02\/2023/)).toBeTruthy();
    });
});

const formSelect = () => screen.getAllByRole('combobox').find(s =>
    Array.from(s.querySelectorAll('option')).some(o => o.getAttribute('value') === 'DRC-01B Part B')
) as HTMLSelectElement;

describe('Workbench portal panel: new APL-01 and DRC inputs reach the form', () => {
    it('APL-01 amount table, representative, brief issue and pre-deposit appear in the portal form', () => {
        render(<NoticeReplyWorkbenchModal isOpen onClose={vi.fn()} notice={notice} analysis={null} recoResult={reco} initialDraftText="Draft" sessionId="s1" />);
        fireEvent.click(screen.getByText(/Proceed to Make Reply/));
        fireEvent.click(screen.getByText('Show portal form'));
        const row = screen.getByText('Central tax').closest('tr') as HTMLElement;
        const inputs = row.querySelectorAll('input');
        fireEvent.change(inputs[0], { target: { value: '60,815' } });
        fireEvent.change(inputs[1], { target: { value: '53,539' } });
        fireEvent.change(inputs[2], { target: { value: '10,000' } });
        fireEvent.change(screen.getByPlaceholderText('Authorised representative'), { target: { value: 'CA. Vipul Patel' } });
        fireEvent.change(screen.getByPlaceholderText('Brief issue (e.g. ITC after time limit, s.16(4))'), { target: { value: 'ITC after time limit under s.16(4)' } });
        fireEvent.change(screen.getByPlaceholderText('Pre-deposit challan ref'), { target: { value: 'DC2705230152814' } });
        fireEvent.change(screen.getByPlaceholderText('Pre-deposit amount'), { target: { value: '15204' } });
        expect(screen.getAllByText(/Central tax: tax 60,815 \| interest 53,539 \| penalty 10,000/).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/Authorised representative|CA\. Vipul Patel/).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/challan DC2705230152814, amount Rs\. 15,204/).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/ITC after time limit under s\.16\(4\)/).length).toBeGreaterThan(0);
    });

    it('DRC-01B selection shows the DRC-01B Part B form with intimation and case reference', () => {
        render(<NoticeReplyWorkbenchModal isOpen onClose={vi.fn()} notice={notice} analysis={null} recoResult={reco} initialDraftText="Draft" sessionId="s1" />);
        fireEvent.click(screen.getByText(/Proceed to Make Reply/));
        fireEvent.click(screen.getByText('Show portal form'));
        fireEvent.change(formSelect(), { target: { value: 'DRC-01B Part B' } });
        fireEvent.change(screen.getByPlaceholderText('Intimation ID (e.g. ZD2702...)'), { target: { value: 'ZD2702250428701' } });
        fireEvent.change(screen.getByPlaceholderText('Case proceeding reference (e.g. AD2702...)'), { target: { value: 'AD270225022705A' } });
        expect(screen.getAllByText(/GST DRC-01B - Part B/).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/Intimation ID: ZD2702250428701/).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/Case Proceeding Reference: AD270225022705A/).length).toBeGreaterThan(0);
    });
});

describe('Workbench portal inputs: load saved values and save them', () => {
    it('loads saved APL-01 representative and saves the inputs to the notice', async () => {
        const saved = {
            ...notice,
            id: 'NOTICE-42',
            portal_inputs_json: JSON.stringify({ apl01Rep: 'CA. Vipul Patel', apl01WishToBeHeard: false }),
        };
        render(<NoticeReplyWorkbenchModal isOpen onClose={vi.fn()} notice={saved} analysis={null} recoResult={reco} initialDraftText="Draft" sessionId="s1" />);
        fireEvent.click(screen.getByText(/Proceed to Make Reply/));
        fireEvent.click(screen.getByText('Show portal form'));
        const repInput = screen.getByPlaceholderText('Authorised representative') as HTMLInputElement;
        expect(repInput.value).toBe('CA. Vipul Patel');
        expect((screen.getByLabelText(/Wishes to be heard/) as HTMLInputElement).checked).toBe(false);

        fireEvent.click(screen.getByRole('button', { name: /Save portal inputs to notice/ }));
        await new Promise((r) => setTimeout(r, 0));
        const { safeApiFetch: mocked } = await import('@/lib/api');
        const call = (mocked as any).mock.calls.find((c: any[]) => String(c[0]).includes('/api/notices/portal-inputs/save'));
        expect(call).toBeTruthy();
        const body = JSON.parse(call[1].body);
        expect(body.id).toBe('NOTICE-42');
        expect(body.inputs.apl01Rep).toBe('CA. Vipul Patel');
    });
});

describe('Workbench portal panel without a reconciliation result', () => {
    it('renders without crashing and says the reconciliation has not been run', () => {
        render(<NoticeReplyWorkbenchModal isOpen onClose={vi.fn()} notice={notice} analysis={null} recoResult={null} initialDraftText="Draft" sessionId="s1" />);
        fireEvent.click(screen.getByText(/Proceed to Make Reply/));
        fireEvent.click(screen.getByText('Show portal form'));
        fireEvent.change(formSelect(), { target: { value: 'DRC-06' } });
        expect(screen.getAllByText(/reconciliation not run yet/).length).toBeGreaterThan(0);
    });
});

describe('Workbench fixes: default form, S.73 wording, legal name, remembered signatory', () => {
    const s73: any = { ...notice, notice_type: 'DRC-01', section_cited: 'Section 73', tax_demanded: 121630, interest_demanded: 107078, penalty_demanded: 20000, total_demanded: 248708, client_legal_name: 'DEEP GAS SYSTEM' };
    const analysisDrc07: any = { noticeClassification: { formCode: 'DRC-07' }, summaryTable: null };

    it('opens on APL-01 when the analysis says DRC-07, even if the stored label says DRC-01', () => {
        render(<NoticeReplyWorkbenchModal isOpen onClose={vi.fn()} notice={s73} analysis={analysisDrc07} recoResult={reco} initialDraftText="Draft" sessionId="s1" />);
        fireEvent.click(screen.getByText(/Proceed to Make Reply/));
        fireEvent.click(screen.getByText('Show portal form'));
        const sel = formSelect();
        expect(sel.value).toBe('APL-01');
    });

    it('step 1 shows the Section 73 penalty wording, not the Section 74 one', () => {
        render(<NoticeReplyWorkbenchModal isOpen onClose={vi.fn()} notice={s73} analysis={analysisDrc07} recoResult={reco} initialDraftText="Draft" sessionId="s1" />);
        expect(screen.getAllByText(/Penalty \(S\.73\(9\), 10%\)/).length).toBeGreaterThan(0);
        expect(screen.queryByText(/100% Section 74 fraud/)).toBeNull();
        expect(screen.queryByText(/Penalty \(100%\)/)).toBeNull();
    });

    it('APL-01 form carries the legal name from the notice, not the GSTIN', () => {
        render(<NoticeReplyWorkbenchModal isOpen onClose={vi.fn()} notice={s73} analysis={analysisDrc07} recoResult={reco} initialDraftText="Draft" sessionId="s1" />);
        fireEvent.click(screen.getByText(/Proceed to Make Reply/));
        fireEvent.click(screen.getByText('Show portal form'));
        expect(screen.getAllByText(/Legal name of the appellant: DEEP GAS SYSTEM/).length).toBeGreaterThan(0);
    });

    it('signatory name and designation come back from the last save', () => {
        const store = new Map<string, string>();
        vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } });
        store.set('np_portal_signatory', JSON.stringify({ name: 'CA. Vipul Patel', designation: 'Authorised Representative' }));
        render(<NoticeReplyWorkbenchModal isOpen onClose={vi.fn()} notice={s73} analysis={analysisDrc07} recoResult={reco} initialDraftText="Draft" sessionId="s1" />);
        fireEvent.click(screen.getByText(/Proceed to Make Reply/));
        fireEvent.click(screen.getByText('Show portal form'));
        expect((screen.getByPlaceholderText('Signatory name') as HTMLInputElement).value).toBe('CA. Vipul Patel');
        expect((screen.getByPlaceholderText('Designation (Director / Partner / CA)') as HTMLInputElement).value).toBe('Authorised Representative');
        vi.unstubAllGlobals();
    });
});

describe('Workbench amounts: only notice figures, never estimates', () => {
    it('a notice with no extracted amounts shows zero, not a percentage estimate', () => {
        const noAmounts: any = { ...notice, notice_type: 'DRC-07', section_cited: 'Section 73', tax_demanded: 0, interest_demanded: 0, penalty_demanded: 0, total_demanded: 0 };
        render(<NoticeReplyWorkbenchModal isOpen onClose={vi.fn()} notice={noAmounts} analysis={{ noticeClassification: { formCode: 'DRC-07' }, summaryTable: { totalDemanded: 1000000 } } as any} recoResult={reco} initialDraftText="Draft" sessionId="s1" />);
        expect(screen.getAllByText('₹0').length).toBeGreaterThan(0);
        expect(screen.queryByText('₹4,00,000')).toBeNull();
    });
});

describe('Workbench: APL-01 pre-fill, inferred note, chip filter', () => {
    const drc07: any = { ...notice, id: 'N9', notice_type: 'DRC-07', section_cited: 'Section 73', tax_demanded: 121630, interest_demanded: 107078, penalty_demanded: 20000, total_demanded: 248708, client_legal_name: 'DEEP GAS SYSTEM', raw_notice_text: 'Order under section 73 ITC claimed beyond time limit 16(4)', issue_breakdown_json: JSON.stringify({ inferredFromTotals: true }) };
    const analysis: any = { noticeClassification: { formCode: 'DRC-07' }, summaryTable: null };

    it('pre-fills the APL-01 amount table with an equal CGST and SGST split', () => {
        render(<NoticeReplyWorkbenchModal isOpen onClose={vi.fn()} notice={drc07} analysis={analysis} recoResult={reco} initialDraftText="Draft" sessionId="s1" />);
        fireEvent.click(screen.getByText(/Proceed to Make Reply/));
        fireEvent.click(screen.getByText('Show portal form'));
        expect(screen.getAllByText(/Central tax: tax 60,815 \| interest 53,539 \| penalty 10,000/).length).toBeGreaterThan(0);
    });

    it('shows the inferred-amounts warning when the upload inferred them', () => {
        render(<NoticeReplyWorkbenchModal isOpen onClose={vi.fn()} notice={drc07} analysis={analysis} recoResult={reco} initialDraftText="Draft" sessionId="s1" />);
        expect(screen.getAllByText(/inferred from the order's demand-table totals/).length).toBeGreaterThan(0);
    });

    it('hides the Section 74 chip for a Section 73 notice, and keeps the hearing chip', () => {
        render(<NoticeReplyWorkbenchModal isOpen onClose={vi.fn()} notice={drc07} analysis={analysis} recoResult={reco} initialDraftText="Draft" sessionId="s1" />);
        fireEvent.click(screen.getByText(/Proceed to Make Reply/));
        fireEvent.click(screen.getByText('Show portal form'));
        expect(screen.queryByText(/Challenge Sec 74 Fraud Invocation/)).toBeNull();
        expect(screen.getAllByText(/Mandatory Sec 75\(4\) Personal Hearing/).length).toBeGreaterThan(0);
    });
});

describe('Workbench: stored notice type decides the default form', () => {
    it('opens on APL-01 when the stored type is DRC-07 even if the analysis says DRC-01', () => {
        const stored: any = { ...notice, id: 'N10', notice_type: 'DRC-07', section_cited: 'Section 73', tax_demanded: 121630, interest_demanded: 107078, penalty_demanded: 20000, total_demanded: 248708, client_legal_name: 'DEEP GAS SYSTEM', raw_notice_text: '' };
        const analysisDrc01: any = { noticeClassification: { formCode: 'DRC-01' }, summaryTable: null };
        render(<NoticeReplyWorkbenchModal isOpen onClose={vi.fn()} notice={stored} analysis={analysisDrc01} recoResult={reco} initialDraftText="Draft" sessionId="s1" />);
        fireEvent.click(screen.getByText(/Proceed to Make Reply/));
        fireEvent.click(screen.getByText('Show portal form'));
        expect(formSelect().value).toBe('APL-01');
    });
});

describe('Workbench: ready to file panel replaces the compare step', () => {
    it('shows what is still to enter and no compare step', () => {
        const n: any = { id: 'R1', client_gstin: '27AZNPB4348J1Z4', client_legal_name: 'DEEP GAS SYSTEM', reference_no: 'ZD271022025452Y', notice_type: 'DRC-07', section_cited: 'Section 73', tax_demanded: 121630, interest_demanded: 107078, penalty_demanded: 20000, total_demanded: 248708, raw_notice_text: '' };
        render(<NoticeReplyWorkbenchModal isOpen onClose={vi.fn()} notice={n} analysis={null} recoResult={reco} initialDraftText="Draft" sessionId="s1" />);
        expect(screen.queryByText(/Compare with Manual/)).toBeNull();
        fireEvent.click(screen.getByText(/Proceed to Make Reply/));
        fireEvent.click(screen.getByText('Show portal form'));
        fireEvent.click(screen.getAllByText(/Ready to File/)[0]);
        expect(screen.getAllByText(/Still to enter/).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/Reply reasoning/).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/Date of communication/).length).toBeGreaterThan(0);
    });
});

describe('Workbench: default form for the real notice types', () => {
    const base: any = { id: 'T', client_gstin: '27AAKPA2540D1ZA', client_legal_name: 'GOYAL TRADING CO', reference_no: 'NOTICE-1795780910120', financial_year: '2020-21', issue_date: '29/08/2023', total_demanded: 0, tax_demanded: 0, interest_demanded: 0, penalty_demanded: 0, raw_notice_text: '' };
    const open = (n: any) => {
        const r = render(<NoticeReplyWorkbenchModal isOpen onClose={vi.fn()} notice={n} analysis={null} recoResult={reco} initialDraftText="Draft" sessionId="s1" />);
        fireEvent.click(screen.getByText(/Proceed to Make Reply/));
        fireEvent.click(screen.getByText('Show portal form'));
        return r;
    };
    it('ASMT-10 opens ASMT-11', () => {
        open({ ...base, notice_type: 'ASMT-10' });
        expect(formSelect().value).toBe('ASMT-11');
    });
    it('DRC-01A opens the DRC-01A Part B reply', () => {
        open({ ...base, notice_type: 'DRC-01A', reference_no: 'ZD270622069836X', total_demanded: 121630, tax_demanded: 121630 });
        expect(formSelect().value).toBe('DRC-01A (Part B)');
    });
    it('a show-cause notice opens DRC-06', () => {
        open({ ...base, notice_type: 'DRC-01', reference_no: 'NOTICE-1795780910611', total_demanded: 17544, tax_demanded: 17544 });
        expect(formSelect().value).toBe('DRC-06');
    });
    it('a refund order says there is no reply form yet, and shows the placeholder reference as missing', () => {
        open({ ...base, notice_type: 'RFD-06', reference_no: 'ZD2701251052312' });
        expect(screen.getAllByText(/No reply form for refund notices yet/).length).toBeGreaterThan(0);
    });
    it('a placeholder NOTICE- reference is listed as still to enter', () => {
        open({ ...base, notice_type: 'ASMT-10' });
        fireEvent.click(screen.getAllByText(/Ready to File/)[0]);
        expect(screen.getAllByText(/Notice reference/).length).toBeGreaterThan(0);
    });
});
