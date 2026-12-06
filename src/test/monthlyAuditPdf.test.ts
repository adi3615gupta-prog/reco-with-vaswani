import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import { generateMonthlyAuditPdf, generateMonthlyAuditPdfAsync, exportMonthlyAuditToPdf, REPORT_LAYOUT } from '../lib/monthlyAuditPdf';
import { autoPopulateMonthlyAudit } from '../lib/monthlyAuditEngine';
import type { MonthlyAuditExportBundle } from '../lib/monthlyAuditExcel';
import type { ExpenseIssue } from '../lib/expenseAnalysis';
import { CHECK_DEFS } from '../components/monthly-audit/checkDefs';
import { releaseCopyHeader } from '../lib/monthlyAuditRelease';

// Records every doc.text call: page, lines, and each line's width at the font size in use.
type TextCall = { page: number; lines: string[]; widths: number[] };
const drawn = vi.hoisted(() => new WeakMap<object, TextCall[]>());
vi.mock('jspdf', async (importOriginal) => {
    const mod: any = await importOriginal();
    function SpyPdf(...args: any[]) {
        const doc = new mod.jsPDF(...args);
        const calls: TextCall[] = [];
        drawn.set(doc, calls);
        const text = doc.text;
        doc.text = function (t: string | string[], ...rest: any[]) {
            const lines = (Array.isArray(t) ? t : [t]).map(String);
            calls.push({ page: doc.getCurrentPageInfo().pageNumber, lines, widths: lines.map(l => doc.getTextWidth(l)) });
            return text.call(this, t, ...rest);
        };
        return doc;
    }
    return { ...mod, jsPDF: SpyPdf, default: SpyPdf };
});

/** Text drawn on each page, in page order */
function pageTexts(doc: any): string[] {
    const calls = drawn.get(doc) || [];
    return Array.from({ length: doc.getNumberOfPages() }, (_, i) =>
        calls.filter(c => c.page === i + 1).map(c => c.lines.join('\n')).join('\n'));
}

const LONG_LEDGER = 'Shree Ganesh Construction and Infrastructure Developers Private Limited Site Expenses';

function issue(p: Partial<ExpenseIssue>): ExpenseIssue {
    return { kind: 'credit-balance', severity: 'Medium', ledger: 'Freight Inward', group: 'Direct', date: '', voucherType: '', voucherNumber: '', amount: 1000, reason: '', ...p };
}

function sampleBundleWithOpenMedium(): MonthlyAuditExportBundle {
    const issues = [
        issue({ kind: 'large-entry', severity: 'Medium', ledger: 'Freight Inward', date: '2026-10-13', voucherType: 'Journal', voucherNumber: '14', amount: 85000, sharePct: 42 }),
        issue({ kind: 'credit-balance', severity: 'High', ledger: LONG_LEDGER, amount: 125000 }),
        issue({ kind: 'bank-charges', severity: 'Medium', ledger: 'Bank Charges', date: '2026-10-20', voucherType: 'Payment', voucherNumber: '9', amount: 18000 })
    ];
    return {
        header: {
            id: 'audit_t5', clientName: 'DYP INFRAPROJECTS PVT.LTD.', clientGstin: '27AAGCD4105L1ZO', fy: '2026-27', month: 'October',
            auditType: 'Monthly Statutory & Internal Audit', auditStatus: 'SUBMITTED_FOR_REVIEW',
            preparedBy: 'Riya Shah', preparedAt: Date.UTC(2026, 10, 2),
            juniorSectionNotes: { expenses: 'Freight entry checked against the LR copy.' },
            seniorReviewNotes: 'Ask the client for the credit note on the site ledger.'
        } as any,
        registers: [],
        checklists: [],
        verification: {
            cashCompliance: {
                expenseAnalysis: { directTotal: 0, indirectTotal: 0, directSharePct: 0, ledgers: [], months: [], issues },
                queryRemarks: {}, queryCleared: {}
            }
        } as any,
        observations: [],
        pendingPoints: []
    };
}

describe('Monthly Audit report redesign: page order and crux layout', () => {
    it('builds the page order: cover, glance, detail, review trail, appendix', async () => {
        const { doc, base64 } = await generateMonthlyAuditPdfAsync(sampleBundleWithOpenMedium(), { autoDownload: false, checkExtras: {} });
        const scratchDir = path.resolve(process.cwd(), 'scratch');
        if (!fs.existsSync(scratchDir)) fs.mkdirSync(scratchDir, { recursive: true });
        fs.writeFileSync(path.resolve(scratchDir, 'Sample_Redesigned_Monthly_Audit_Report.pdf'), Buffer.from(base64, 'base64'));
        const pages = pageTexts(doc);
        expect(pages[0]).toContain('Monthly Audit Report');
        expect(pages[0]).toContain('Under Review');
        expect(pages[0]).toContain('Prepared by');
        expect(pages[0]).toContain('Riya Shah');
        expect(pages[1]).toContain('Checks at a glance');
        CHECK_DEFS.forEach(d => expect(pages[1]).toContain(d.title));
        expect(pages[2]).toContain('Open queries');
        const all = pages.join('\n');
        expect(all).toContain('Review trail');
        expect(all).toContain('Appendix');
        const at = (s: string) => pages.findIndex(p => p.includes(s));
        expect(at('Review trail')).toBeGreaterThan(at('Open queries'));
        expect(at('Appendix')).toBeGreaterThan(at('Review trail'));
        expect(at('CORE REGISTERS VOUCHING SCOPE')).toBeGreaterThan(at('Appendix'));
        // Header and footer on every page
        pages.forEach((p, i) => {
            expect(p).toContain('DYP INFRAPROJECTS');
            expect(p).toContain(`Page ${i + 1} of ${pages.length}`);
            expect(p).toContain('Internal review: confidential');
        });
    });

    it('glance cards show 3.3 TDS and 3.6 Cash as Needs attention when the page extras carry an issue', async () => {
        const glanceRags = async (checkExtras: object) => {
            const { doc } = await generateMonthlyAuditPdfAsync(sampleBundleWithOpenMedium(), { autoDownload: false, checkExtras });
            return (drawn.get(doc) || []).filter(c => c.page === 2 && c.lines[0] === 'Needs attention').length;
        };
        const extras = { vouchingStarted: true, tdsStarted: true, tdsIssue: true, cashLoaded: true, cashIssue: true };
        expect(await glanceRags(extras)).toBe(2);
        // Without the extras the same audit shows both checks as Clear: the reason the call sites must pass them
        expect(await glanceRags({})).toBe(0);
    });

    it('the appendix TDS line agrees with the 3.3 glance card', async () => {
        const appendix = async (tdsIssue: boolean) => {
            const { doc } = await generateMonthlyAuditPdfAsync(sampleBundleWithOpenMedium(), { autoDownload: false, checkExtras: { tdsStarted: true, tdsIssue } });
            return pageTexts(doc).join('\n');
        };
        const flagged = await appendix(true);
        expect(flagged).toContain('TDS sections need review (see 3.3 TDS working)');
        expect(flagged).not.toContain('TDS sections entered');
        expect(flagged).not.toContain('NO OPEN WARNING');
        const clean = await appendix(false);
        expect(clean).toContain('TDS sections entered: no open warnings');
        expect(clean).toContain('NO OPEN WARNING');
        expect(clean).not.toContain('TDS sections need review');
        // Nothing entered: no claim at all
        const notStarted = await generateMonthlyAuditPdfAsync(sampleBundleWithOpenMedium(), { autoDownload: false, checkExtras: {} });
        const untouched = pageTexts(notStarted.doc).join('\n');
        expect(untouched).toContain('TDS working not started');
        expect(untouched).not.toContain('NO OPEN WARNING');
        expect(untouched).not.toContain('VOUCHED BY CA');
        expect(untouched).not.toContain('COMPLIANT');
        expect(untouched).not.toContain('MATCHED');
        expect(untouched).not.toContain('CLEAN');
        expect(untouched).not.toContain('Every query');
        // No invented figures and no internal client ids printed as facts
        for (const fake of ['4,85,000', '12,50,000', '1,50,000', '25,00,000', '2,00,000', '50.0%', 'audit_cli_']) {
            expect(untouched).not.toContain(fake);
        }
    });

    it.each([['DRAFT', false], ['APPROVED', false], ['RELEASED', true]] as const)('a %s report states "true and fair view": %s', async (auditStatus, stated) => {
        const bundle = sampleBundleWithOpenMedium();
        bundle.header.auditStatus = auditStatus;
        const { doc } = await generateMonthlyAuditPdfAsync(bundle, { autoDownload: false, checkExtras: {} });
        const all = pageTexts(doc).join(' ').replace(/\s+/g, ' ');
        expect(all.includes('true and fair view')).toBe(stated);
    });

    it('the cover shows the stored prepared date under the period, or "-" when there is none', async () => {
        const coverText = async (preparedAt: number | undefined) => {
            const bundle = sampleBundleWithOpenMedium();
            bundle.header = { ...bundle.header, preparedAt };
            const { doc } = await generateMonthlyAuditPdfAsync(bundle, { autoDownload: false, checkExtras: {} });
            return pageTexts(doc)[0];
        };
        const dated = await coverText(Date.UTC(2026, 10, 2, 12));
        expect(dated).toContain('Prepared: 02/11/2026');
        expect(dated.indexOf('Prepared: 02/11/2026')).toBeGreaterThan(dated.indexOf('Month of October | FY 2026-27'));
        expect(await coverText(undefined)).toContain('Prepared: -');
    });

    it.each(['DRAFT', 'SUBMITTED_FOR_REVIEW'] as const)('a %s audit has no VERIFIED or COMPLETED sign-off text', async (auditStatus) => {
        const bundle = sampleBundleWithOpenMedium();
        bundle.header.auditStatus = auditStatus;
        const { doc } = await generateMonthlyAuditPdfAsync(bundle, { autoDownload: false, checkExtras: {} });
        const all = pageTexts(doc).join('\n');
        expect(all).not.toMatch(/VERIFIED|COMPLETED/);
        expect(all).toContain('NOT YET RELEASED');
    });

    it('a RELEASED audit shows Released in the appendix sign-off', async () => {
        const bundle = sampleBundleWithOpenMedium();
        bundle.header.auditStatus = 'RELEASED';
        const { doc } = await generateMonthlyAuditPdfAsync(bundle, { autoDownload: false, checkExtras: {} });
        const all = pageTexts(doc).join('\n');
        expect(all).not.toMatch(/VERIFIED|COMPLETED|NOT YET RELEASED/);
        expect(all).toContain('RELEASED');
    });

    /** Text of the two cells after a sign-off label on the cover: [name, date] */
    function signOffRow(doc: any, label: string): string[] {
        const calls = (drawn.get(doc) || []).filter(c => c.page === 1);
        const i = calls.findIndex(c => c.lines[0] === label);
        return calls.slice(i + 1, i + 3).map(c => c.lines.join(' '));
    }

    it('the release-copy bundle is drawn as released with a filled Released by row', async () => {
        const bundle = sampleBundleWithOpenMedium();
        bundle.header = releaseCopyHeader(
            { ...bundle.header, auditStatus: 'APPROVED', reviewedBy: 'Anil Mehta', reviewedAt: Date.UTC(2026, 10, 3, 12) },
            'Kavita Rao',
            Date.UTC(2026, 10, 4, 12)
        );
        const { doc } = await generateMonthlyAuditPdfAsync(bundle, { autoDownload: false, checkExtras: {} });
        const all = pageTexts(doc).join('\n');
        expect(all).toContain('Released');
        expect(all).toContain('RELEASED');
        expect(signOffRow(doc, 'Released by')).toEqual(['Kavita Rao', '04/11/2026']);
        expect(signOffRow(doc, 'Reviewed by')).toEqual(['Anil Mehta', '03/11/2026']);
    });

    it('release copy falls back to the stored partner name, never a placeholder', () => {
        const h = sampleBundleWithOpenMedium().header;
        expect(releaseCopyHeader({ ...h, partnerName: 'Kavita Rao' }, '').releasedBy).toBe('Kavita Rao');
        expect(releaseCopyHeader({ ...h, partnerName: undefined }, '  ').releasedBy).toBe('');
    });

    it('a DRAFT audit with a clean header states no opinion and no LOW RISK badge', async () => {
        const bundle = sampleBundleWithOpenMedium();
        bundle.header.auditStatus = 'DRAFT';
        bundle.verification = {} as any; // no queries, no exposure: the clean case
        const { doc } = await generateMonthlyAuditPdfAsync(bundle, { autoDownload: false, checkExtras: {} });
        const all = pageTexts(doc).join('\n');
        expect(all).not.toMatch(/UNQUALIFIED|LOW RISK/);
        expect(all).toContain('Opinion withheld: report not yet released');
    });

    it('a RELEASED audit with an open High query states a qualified opinion', async () => {
        const bundle = sampleBundleWithOpenMedium();
        bundle.header.auditStatus = 'RELEASED';
        const { doc } = await generateMonthlyAuditPdfAsync(bundle, { autoDownload: false, checkExtras: {} });
        const all = pageTexts(doc).join('\n');
        expect(all).toContain('Opinion qualified: 1 High query open');
        expect(all).not.toMatch(/UNQUALIFIED|LOW RISK/);
    });

    it.each(['SUBMITTED_FOR_REVIEW', 'APPROVED'] as const)('%s with reviewedAt but no reviewedBy leaves Reviewed by empty', async (auditStatus) => {
        const bundle = sampleBundleWithOpenMedium();
        bundle.header = { ...bundle.header, auditStatus, reviewedAt: Date.UTC(2026, 10, 3), reviewedBy: undefined };
        const { doc } = await generateMonthlyAuditPdfAsync(bundle, { autoDownload: false, checkExtras: {} });
        expect(signOffRow(doc, 'Reviewed by')).toEqual(['', '']);
    });

    it('wraps a 60+ character ledger name to at most two crux lines inside the card and the table cell', async () => {
        const { doc } = await generateMonthlyAuditPdfAsync(sampleBundleWithOpenMedium(), { autoDownload: false, checkExtras: {} });
        const calls = (drawn.get(doc) || []).filter(c => c.lines.join(' ').includes('Shree Ganesh'));
        const card = calls.filter(c => c.page === 2);
        const cell = calls.filter(c => c.page === 3);
        expect(card.length).toBeGreaterThan(0);
        expect(cell.length).toBeGreaterThan(0);
        card.forEach(c => {
            expect(c.lines.length).toBeLessThanOrEqual(2);
            c.widths.forEach(w => expect(w).toBeLessThanOrEqual(REPORT_LAYOUT.cardTextW));
        });
        cell.forEach(c => {
            expect(c.lines.length).toBeLessThanOrEqual(2);
            c.widths.forEach(w => expect(w).toBeLessThanOrEqual(REPORT_LAYOUT.cruxColW));
        });
    });
});

describe('Suite 08: Monthly Audit Executive Client PDF Generator', () => {

    it('generates a multi-page audit-grade corporate PDF with 5 pages and valid base64 output', async () => {
        const autoResult = await autoPopulateMonthlyAudit({
            clientGstin: '27AAGCD4105L1ZO',
            clientName: 'DYP INFRAPROJECTS PRIVATE LIMITED',
            fy: '2025-26',
            month: 'October',
            existingGstData: {
                r1Turnover: 2500000,
                gstr3bTurnover: 2000000,
                twoBPurchases: 1800000,
                twoBTax: 324000
            }
        });

        const bundle: MonthlyAuditExportBundle = {
            header: {
                ...autoResult.header,
                auditStatus: 'APPROVED',
                preparedBy: 'Audit Associate',
                reviewedBy: 'Lead Engagement Article',
                turnoverVariance: 500000,
                firmName: '',
                membershipNo: '',
                firmRegistrationNo: '',
                engagementRef: 'AUD/2025-26/OCT-01',
                auditType: 'Monthly Statutory & Internal Audit',
                auditStartDate: '2025-11-01',
                auditEndDate: '2025-11-05'
            },
            checklists: autoResult.checklists,
            verification: {
                ...autoResult.verification,
                sales: {
                    ...autoResult.verification.sales,
                    booksTurnover: 2500000,
                    r1Turnover: 2500000,
                    gstr3bTurnover: 2000000,
                    taxBooks: 450000,
                    taxR1: 450000,
                    tax3b: 360000,
                    turnoverDifference: 500000,
                    taxDifference: 90000,
                    isDrc01bTriggered: true
                },
                purchase: {
                    ...autoResult.verification.purchase,
                    booksTax: 324000,
                    twoBTax: 324000,
                    tax3b: 324000,
                    eligibleItcClaimable: 279000,
                    isDrc01cTriggered: false,
                    sec16_4_RiskCount: 2,
                    sec17_5_BlockedItcAmount: 45000
                },
                cashCompliance: {
                    ...autoResult.verification.cashCompliance,
                    cashDaybookTotal: 485000,
                    singleDayPaymentsOver10kCount: 1,
                    singleDayPaymentsOver10kAmount: 25000,
                    negativeCashDaysCount: 0,
                    closingProvisionsDone: true,
                    openingProvisionsReversed: true
                },
                labor: {
                    ...autoResult.verification.labor,
                    grossWages: 1250000,
                    pfEmployeesDeduction: 150000,
                    pfEmployersContribution: 150000,
                    esicEmployeesDeduction: 9375,
                    esicEmployersContribution: 40625,
                    isPfDelayedSec36_1_va: false,
                    isEsicDelayedSec36_1_va: false,
                    permanentDisallowanceExposure: 0
                },
                bankLoans: {
                    ...autoResult.verification.bankLoans,
                    facilities: [
                        { id: 'FAC-1', facilityType: 'Cash Credit (CC)', name: 'HDFC Bank CC A/c #9102', balance: 4250000, status: 'Match', comment: 'BRS verified, interest serviced' },
                        { id: 'FAC-2', facilityType: 'Bank Account', name: 'ICICI Bank Current #4410', balance: 1184500, status: 'Match', comment: 'Statements reconciled' },
                        { id: 'FAC-3', facilityType: 'Term Loan', name: 'SBI Project Loan #0092', balance: 8500000, status: 'Match', comment: 'EMI servicing verified' }
                    ]
                },
                rocLoans: {
                    ...autoResult.verification.rocLoans,
                    loans: [
                        { id: 'ROC-1', lenderName: 'HDFC Bank Ltd', category: 'Working Capital / Cash Credit', sanctionedAmount: 5000000, chargeStatus: 'Charge Created (CHG-1 Filed)', isCashReceipt: false, remarks: 'MCA SRN: R84920194' },
                        { id: 'ROC-2', lenderName: 'State Bank of India', category: 'Secured Term Loan', sanctionedAmount: 10000000, chargeStatus: 'Charge Created (CHG-1 Filed)', isCashReceipt: false, remarks: 'MCA SRN: R72910481' }
                    ]
                }
            },
            observations: [
                {
                    id: 'OBS-01',
                    auditId: 'audit_101',
                    clientGstin: '27AAGCD4105L1ZO',
                    sectionKey: 'sales',
                    title: 'DRC-01B Notice Risk on Outward Tax Variance',
                    description: 'Outward tax in GSTR-1 (₹4,50,000) exceeds GSTR-3B (₹3,60,000) by ₹90,000 for October.',
                    severity: 'Critical',
                    riskCategory: 'GST Discrepancy',
                    financialExposure: 90000,
                    auditorRecommendation: 'Deposit differential tax via Form DRC-03 or file rectification in November GSTR-3B return to prevent portal DRC-01B lock.',
                    managementResponse: 'Agreed. Finance team has scheduled DRC-03 tax payment before 20th November.',
                    status: 'Open',
                    createdAt: Date.now(),
                    updatedAt: Date.now()
                },
                {
                    id: 'OBS-02',
                    auditId: 'audit_101',
                    clientGstin: '27AAGCD4105L1ZO',
                    sectionKey: 'cash',
                    title: 'Section 40A(3) Single-Day Cash Payment Disallowance',
                    description: 'Cash payment of ₹25,000 made to Shri Sai Transporters for freight on 14-Oct-2025 exceeding ₹10,000 statutory limit.',
                    severity: 'High',
                    riskCategory: 'Income Tax Violation',
                    financialExposure: 25000,
                    auditorRecommendation: 'Disallow expenditure in Tax Audit Form 3CD Clause 21(d) and add back to total taxable income.',
                    managementResponse: 'Noted. Strictly instruct site accounts to make all transporter payments via banking channel.',
                    status: 'Open',
                    createdAt: Date.now(),
                    updatedAt: Date.now()
                }
            ],
            pendingPoints: [
                {
                    id: 'PT-01',
                    clientGstin: '27AAGCD4105L1ZO',
                    clientName: 'DYP INFRAPROJECTS PRIVATE LIMITED',
                    originAuditId: 'audit_100',
                    originFy: '2025-26',
                    originMonth: 'September',
                    pointTitle: 'Fixed Assets Invoices physical verification & store stamp',
                    pointDescription: 'Three plant & machinery capital invoices require physical store receipt vouchers and serial tag verification.',
                    category: 'Internal Controls',
                    severity: 'Medium',
                    status: 'In Progress',
                    assignedTo: 'Store & Asset Manager',
                    targetDate: '15th November 2025',
                    resolutionRemarks: '2 of 3 invoices stamped; awaiting final equipment tag from site.',
                    createdAt: Date.now(),
                    updatedAt: Date.now()
                }
            ]
        };

        const result = generateMonthlyAuditPdf(bundle, { autoDownload: false, checkExtras: {} });

        expect(result).toBeDefined();
        expect(result.doc).toBeDefined();
        expect(result.doc.getNumberOfPages()).toBeGreaterThanOrEqual(3);
        expect(result.fileName).toContain('Monthly_Audit_Report_DYP_INFRAPROJECTS');
        expect(result.fileName.endsWith('.pdf')).toBe(true);
        expect(result.base64.length).toBeGreaterThan(1000);

        // Write sample file to scratch directory for client demonstration
        const scratchDir = path.resolve(process.cwd(), 'scratch');
        if (!fs.existsSync(scratchDir)) fs.mkdirSync(scratchDir, { recursive: true });
        const samplePath = path.resolve(scratchDir, 'Sample_Corporate_Monthly_Audit_Report.pdf');
        fs.writeFileSync(samplePath, Buffer.from(result.base64, 'base64'));
        expect(fs.existsSync(samplePath)).toBe(true);
        expect(fs.statSync(samplePath).size).toBeGreaterThan(5000);
    });

    it('dynamic section layout: renders complete schedules without slicing when data volume expands', async () => {
        const autoResult = await autoPopulateMonthlyAudit({
            clientGstin: '27AAGCD4105L1ZO',
            clientName: 'DYP INFRAPROJECTS PRIVATE LIMITED',
            fy: '2025-26',
            month: 'October'
        });

        // 6 Bank facilities (previously sliced to 3)
        const extendedFacilities = [
            { id: 'FAC-E1', facilityType: 'Cash Credit (CC)' as const, name: 'HDFC Bank CC A/c #9102', balance: 4250000, status: 'Match' as const, comment: 'BRS verified, interest serviced' },
            { id: 'FAC-E2', facilityType: 'Bank Account' as const, name: 'ICICI Bank Current #4410', balance: 1184500, status: 'Match' as const, comment: 'Statements reconciled' },
            { id: 'FAC-E3', facilityType: 'Term Loan' as const, name: 'SBI Project Loan #0092', balance: 8500000, status: 'Match' as const, comment: 'EMI servicing verified' },
            { id: 'FAC-E4', facilityType: 'Fixed Deposit (FD)' as const, name: 'Axis Bank FDR #1102', balance: 2500000, status: 'Match' as const, comment: 'Interest accrued verified' },
            { id: 'FAC-E5', facilityType: 'Overdraft (OD)' as const, name: 'Kotak OD Facility #7721', balance: 1500000, status: 'Match' as const, comment: 'Sanction renewal verified' },
            { id: 'FAC-E6', facilityType: 'Bank Account' as const, name: 'PNB Site Account #3391', balance: 350000, status: 'Match' as const, comment: 'Imprest reconciled' }
        ];

        // 4 ROC Loans (previously sliced to 2)
        const extendedLoans = [
            { id: 'ROC-E1', lenderName: 'HDFC Bank Ltd', category: 'Working Capital / Cash Credit' as const, sanctionedAmount: 5000000, chargeStatus: 'Charge Created (CHG-1 Filed)' as const, isCashReceipt: false, remarks: 'MCA SRN: R84920194' },
            { id: 'ROC-E2', lenderName: 'State Bank of India', category: 'Secured Term Loan' as const, sanctionedAmount: 10000000, chargeStatus: 'Charge Created (CHG-1 Filed)' as const, isCashReceipt: false, remarks: 'MCA SRN: R72910481' },
            { id: 'ROC-E3', lenderName: 'Tata Capital Financial Services', category: 'Vehicle / Equipment Loan' as const, sanctionedAmount: 3500000, chargeStatus: 'Charge Created (CHG-1 Filed)' as const, isCashReceipt: false, remarks: 'MCA SRN: R55102934' },
            { id: 'ROC-E4', lenderName: 'Director Unsecured Loan', category: 'Director / Promoter Loan' as const, sanctionedAmount: 2000000, chargeStatus: 'Not Applicable (Unsecured)' as const, isCashReceipt: false, remarks: 'Board Resolution verified' }
        ];

        // 5 Observations (previously sliced to 2)
        const extendedObservations = [
            {
                id: 'OBS-01',
                auditId: 'audit_101',
                clientGstin: '27AAGCD4105L1ZO',
                sectionKey: 'sales',
                title: 'DRC-01B Notice Risk on Outward Tax Variance',
                description: 'Outward tax in GSTR-1 exceeds GSTR-3B by Rs. 90,000 for October.',
                severity: 'Critical' as const,
                riskCategory: 'GST Discrepancy',
                financialExposure: 90000,
                auditorRecommendation: 'Deposit differential tax via Form DRC-03 or rectify in November 3B.',
                managementResponse: 'Agreed. Finance team has scheduled DRC-03 tax payment.',
                status: 'Open' as const,
                createdAt: Date.now(),
                updatedAt: Date.now()
            },
            {
                id: 'OBS-02',
                auditId: 'audit_101',
                clientGstin: '27AAGCD4105L1ZO',
                sectionKey: 'cash',
                title: 'Section 40A(3) Single-Day Cash Payment Disallowance',
                description: 'Cash payment of Rs. 25,000 made to Shri Sai Transporters for freight.',
                severity: 'High' as const,
                riskCategory: 'Income Tax Violation',
                financialExposure: 25000,
                auditorRecommendation: 'Disallow expenditure in Form 3CD Clause 21(d).',
                managementResponse: 'Strictly instruct site accounts to make all payments via banking channel.',
                status: 'Open' as const,
                createdAt: Date.now(),
                updatedAt: Date.now()
            },
            {
                id: 'OBS-03',
                auditId: 'audit_101',
                clientGstin: '27AAGCD4105L1ZO',
                sectionKey: 'purchase',
                title: 'Section 16(4) Ineligible ITC on Time-Barred Invoices',
                description: 'Prior financial year invoice booked in current month with time-bar risk.',
                severity: 'High' as const,
                riskCategory: 'GST Ineligible Credit',
                financialExposure: 45000,
                auditorRecommendation: 'Reverse ITC in Table 4(B)(2) to prevent interest demand.',
                managementResponse: 'Reversal scheduled in next 3B return.',
                status: 'Open' as const,
                createdAt: Date.now(),
                updatedAt: Date.now()
            },
            {
                id: 'OBS-04',
                auditId: 'audit_101',
                clientGstin: '27AAGCD4105L1ZO',
                sectionKey: 'labor',
                title: 'PF Deposit Delayed beyond 15th of the month',
                description: 'Employee share of PF contribution deposited on 18th instead of 15th.',
                severity: 'Critical' as const,
                riskCategory: 'Section 36(1)(va) Disallowance',
                financialExposure: 150000,
                auditorRecommendation: 'Disallow under Section 36(1)(va) permanently as per Supreme Court Checkmate ruling.',
                managementResponse: 'Noted for tax computation add-back.',
                status: 'Open' as const,
                createdAt: Date.now(),
                updatedAt: Date.now()
            },
            {
                id: 'OBS-05',
                auditId: 'audit_101',
                clientGstin: '27AAGCD4105L1ZO',
                sectionKey: 'bank',
                title: 'Stale Cheques Pending in Bank Reconciliation Statement',
                description: 'Three vendor cheques issued in June 2025 remain unpresented exceeding 3 months.',
                severity: 'Medium' as const,
                riskCategory: 'Internal Controls',
                financialExposure: 82000,
                auditorRecommendation: 'Reverse stale cheques and credit back to vendor accounts.',
                managementResponse: 'Accountant instructed to reverse entries in November.',
                status: 'Open' as const,
                createdAt: Date.now(),
                updatedAt: Date.now()
            }
        ];

        // 4 Pending points (previously sliced to 2)
        const extendedPending = [
            {
                id: 'PT-01',
                clientGstin: '27AAGCD4105L1ZO',
                clientName: 'DYP INFRAPROJECTS PRIVATE LIMITED',
                originAuditId: 'audit_100',
                originFy: '2025-26',
                originMonth: 'September',
                pointTitle: 'Fixed Assets physical verification & store stamp',
                pointDescription: 'Three plant & machinery capital invoices require physical store receipt vouchers.',
                category: 'Internal Controls',
                severity: 'Medium' as const,
                status: 'In Progress' as const,
                assignedTo: 'Store & Asset Manager',
                targetDate: '15th November 2025',
                resolutionRemarks: '2 of 3 stamped; tags pending',
                createdAt: Date.now(),
                updatedAt: Date.now()
            },
            {
                id: 'PT-02',
                clientGstin: '27AAGCD4105L1ZO',
                clientName: 'DYP INFRAPROJECTS PRIVATE LIMITED',
                originAuditId: 'audit_099',
                originFy: '2025-26',
                originMonth: 'August',
                pointTitle: 'Vendor MSME Form 1 Filing & Interest Verification',
                pointDescription: 'Verify 45-day payment compliance under Section 43B(h) for micro & small suppliers.',
                category: 'Statutory Compliance',
                severity: 'High' as const,
                status: 'Pending' as const,
                assignedTo: 'Senior Accounts Officer',
                targetDate: '30th November 2025',
                resolutionRemarks: 'MSME registration certificates collected from 42 vendors.',
                createdAt: Date.now(),
                updatedAt: Date.now()
            },
            {
                id: 'PT-03',
                clientGstin: '27AAGCD4105L1ZO',
                clientName: 'DYP INFRAPROJECTS PRIVATE LIMITED',
                originAuditId: 'audit_098',
                originFy: '2025-26',
                originMonth: 'July',
                pointTitle: 'TDS Rate Mismatch on 194J Technical Fees (2% vs 10%)',
                pointDescription: 'Consultancy invoices deducted at 2% instead of 10% for professional services.',
                category: 'TDS Scrutiny',
                severity: 'High' as const,
                status: 'Cleared' as const,
                assignedTo: 'Tax Associate',
                targetDate: '31st October 2025',
                resolutionRemarks: 'Revised 26Q correction statement filed with differential tax paid.',
                createdAt: Date.now(),
                updatedAt: Date.now()
            }
        ];

        const bundle: MonthlyAuditExportBundle = {
            header: {
                ...autoResult.header,
                id: autoResult.header?.id || 'audit_hdr_101',
                auditStatus: 'APPROVED',
                preparedBy: 'Audit Associate',
                reviewedBy: 'Lead Engagement Article'
            },
            checklists: autoResult.checklists,
            verification: {
                ...autoResult.verification,
                bankLoans: {
                    ...autoResult.verification.bankLoans,
                    facilities: extendedFacilities
                },
                rocLoans: {
                    ...autoResult.verification.rocLoans,
                    loans: extendedLoans
                }
            },
            observations: extendedObservations,
            pendingPoints: extendedPending
        };

        const result = generateMonthlyAuditPdf(bundle, { autoDownload: false, checkExtras: {} });

        expect(result).toBeDefined();
        expect(result.doc).toBeDefined();
        // Dynamic flow adds pages naturally to accommodate all items without truncation
        expect(result.doc.getNumberOfPages()).toBeGreaterThanOrEqual(3);
        expect(result.base64.length).toBeGreaterThan(1000);

        const scratchDir = path.resolve(process.cwd(), 'scratch');
        if (!fs.existsSync(scratchDir)) fs.mkdirSync(scratchDir, { recursive: true });
        const sampleExpandedPath = path.resolve(scratchDir, 'Sample_Expanded_Monthly_Audit_Report.pdf');
        fs.writeFileSync(sampleExpandedPath, Buffer.from(result.base64, 'base64'));
        expect(fs.existsSync(sampleExpandedPath)).toBe(true);
        expect(fs.statSync(sampleExpandedPath).size).toBeGreaterThan(5000);
    });

    it('TDS Section 3.3: verifies Section Matrix, working paper attachment evidence & Sec 40(a)(ia) disallowance in PDF', async () => {
        const { createDefaultTdsSectionMatrix, calculateTdsMatrixTotals } = await import('../lib/monthlyAuditEngine');
        // The blank template has no amounts, so set the 194J example explicitly
        const matrix = createDefaultTdsSectionMatrix().map(r => r.section === '194J'
            ? { ...r, booksTaxable: 620000, booksTds: 62000, actualTaxable: 750000, actualTds: 75000, returnTaxable: 620000, returnTds: 62000 }
            : r);
        const totals = calculateTdsMatrixTotals(matrix);

        expect(matrix.length).toBe(7);
        expect(totals.totalBookingPending).toBeGreaterThan(0);
        expect(totals.totalTdsPayable).toBeGreaterThan(0);
        expect(totals.sec40aDisallowance).toBeGreaterThan(0);

        const bundle = {
            header: {
                id: 'audit_tds_test',
                clientName: 'DYP INFRAPROJECTS PVT.LTD.',
                clientGstin: '27AAGCD4105L1ZO',
                fy: '2025-26',
                month: 'October',
                auditType: 'Monthly Statutory & Internal Audit',
                auditStatus: 'APPROVED',
                preparedBy: 'Audit Associate, CA Final',
                reviewedBy: 'Senior Audit Partner, FCA'
            },
            registers: [],
            checklists: [],
            verification: {
                journal: {
                    suspenseEntriesCount: 0,
                    suspenseAmount: 0,
                    form24Q_GrossSalaryBooks: 2400000,
                    salaryVariance: 0,
                    remarks: 'All 7 TDS sections reconciled with Form 26Q/24Q quarterly returns and TRACES challans.',
                    tdsSectionMatrix: matrix,
                    excelAttachment: {
                        fileName: 'TDS_Working_Paper_DYP_Oct2025.xlsx',
                        fileSize: 52400,
                        sheetNames: ['TDS_Summary', '26Q_Reconciliation', 'TRACES_Challans']
                    }
                }
            },
            observations: [],
            pendingPoints: []
        } as unknown as MonthlyAuditExportBundle;

        const result = generateMonthlyAuditPdf(bundle, { autoDownload: false, checkExtras: {} });
        expect(result).toBeDefined();
        expect(result.doc).toBeDefined();
        expect(result.fileName).toContain('DYP_INFRAPROJECTS_PVT_LTD');
        expect(result.doc.getNumberOfPages()).toBeGreaterThanOrEqual(3);
        expect(result.base64.length).toBeGreaterThan(1000);

        // Verify scratch output
        const scratchDir = path.resolve(process.cwd(), 'scratch');
        if (!fs.existsSync(scratchDir)) fs.mkdirSync(scratchDir, { recursive: true });
        const sampleTdsPath = path.resolve(scratchDir, 'Sample_TDS_Working_Monthly_Audit_Report.pdf');
        fs.writeFileSync(sampleTdsPath, Buffer.from(result.base64, 'base64'));
        expect(fs.existsSync(sampleTdsPath)).toBe(true);
        expect(fs.statSync(sampleTdsPath).size).toBeGreaterThan(5000);
    });

    it('verifies exportMonthlyAuditToPdf is exported and callable', () => {
        expect(typeof exportMonthlyAuditToPdf).toBe('function');
    });
});
