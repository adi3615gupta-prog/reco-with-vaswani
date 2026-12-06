import { describe, it, expect } from 'vitest';
import { cruxLine, buildGlanceCards, openHighQueryCount, computeCheckStatus, REPORT_STATUS_LABEL, formatAsOnDate } from '../lib/monthlyAuditCrux';
import { CHECK_DEFS } from '../components/monthly-audit/checkDefs';
import type { FullAuditVerificationSnapshot } from '../lib/monthlyAuditEngine';
import type { ExpenseIssue } from '../lib/expenseAnalysis';

// Minimal snapshot: only the parts the rules read. Same nesting as the engine's snapshot.
function emptyVerificationSnapshot(): FullAuditVerificationSnapshot {
    return {
        sales: { monthlyMatrix: [] },
        purchase: {},
        bankLoans: { facilities: [] },
        rocLoans: {},
        cashCompliance: { partyLedgers: [], capitalLedgers: [], provisionLedgers: [] },
        labor: {}
    } as unknown as FullAuditVerificationSnapshot;
}

const NO_EXTRAS = {};

const duplicateIssue = (over: Partial<ExpenseIssue> = {}): ExpenseIssue => ({
    kind: 'duplicate', severity: 'High', ledger: 'Site Labour', group: 'Direct', date: '2026-10-13',
    voucherType: 'Journal', voucherNumber: '1493', amount: 80000, reason: '', earlierVoucher: 'Journal #1470', ...over
});

function snapshotWithOpenHighDuplicate(over: Partial<ExpenseIssue> = {}): FullAuditVerificationSnapshot {
    const snap = emptyVerificationSnapshot();
    snap.cashCompliance.expenseAnalysis = {
        directTotal: 0, indirectTotal: 0, directSharePct: 0, months: [],
        ledgers: [{ name: 'Site Labour', group: 'Direct', debit: 80000, credit: 0, net: 80000, voucherCount: 2, monthsActive: 1, sharePct: 100, issueCount: 1 }],
        issues: [duplicateIssue(over)]
    };
    return snap;
}

describe('monthly audit crux rules', () => {
    it('every query kind gives one line under 120 characters that ends with an action', () => {
        const line = cruxLine(duplicateIssue());
        expect(line.length).toBeLessThan(120);
        expect(line).toMatch(/\.$/);
        const kinds: ExpenseIssue['kind'][] = ['classification', 'credit-balance', 'duplicate', 'large-entry', 'year-end', 'bank-charges', 'insurance-prepaid', 'depreciation-missing', 'possible-capex', 'rcm-check', 'debit-balance'];
        for (const kind of kinds) {
            const l = cruxLine(duplicateIssue({ kind, ledger: 'A very long ledger name that goes on and on and on forever', sharePct: 42, groupTotal: 1000000, latePct: 60 }));
            expect(l.length, kind).toBeLessThan(120);
            expect(l, kind).toMatch(/\.$/);
        }
    });

    it('a 60-character group name is shortened so the line stays under 120 characters', () => {
        const group = 'G'.repeat(60) as unknown as ExpenseIssue['group'];
        for (const kind of ['large-entry', 'classification'] as const) {
            const l = cruxLine(duplicateIssue({ kind, group, ledger: 'L'.repeat(60), sharePct: 42 }));
            expect(l.length, kind).toBeLessThan(120);
            expect(l, kind).toMatch(/\.$/);
        }
    });

    it('buildGlanceCards always returns one card per CHECK_DEFS entry', () => {
        const cards = buildGlanceCards(emptyVerificationSnapshot(), NO_EXTRAS);
        expect(cards).toHaveLength(CHECK_DEFS.length);
        expect(cards.map(c => c.checkId)).toEqual(CHECK_DEFS.map(d => d.id));
    });

    it('an open High query makes its check Open High, never Clear', () => {
        const cards = buildGlanceCards(snapshotWithOpenHighDuplicate(), NO_EXTRAS);
        expect(cards.find(c => c.checkId === 'expenses')!.rag).toBe('Open High');
    });

    it('maps stored statuses to report labels', () => {
        expect(REPORT_STATUS_LABEL.SUBMITTED_FOR_REVIEW).toBe('Under Review');
        expect(REPORT_STATUS_LABEL.REVISION_REQUESTED).toBe('Sent back');
    });

    it('a check nobody has started is Not started, never Clear', () => {
        const card = buildGlanceCards(emptyVerificationSnapshot(), NO_EXTRAS).find(c => c.checkId === 'incomes')!;
        expect(card.rag).toBe('Not started');
        expect(card.keyFigure).toBeNull();
        const gst = buildGlanceCards(emptyVerificationSnapshot(), NO_EXTRAS).find(c => c.checkId === 'gst')!;
        expect(gst.rag).toBe('Not started');
    });

    it('a started check with no open queries is Clear', () => {
        const card = buildGlanceCards(emptyVerificationSnapshot(), { ...NO_EXTRAS, cashLoaded: true }).find(c => c.checkId === 'cash')!;
        expect(card.rag).toBe('Clear');
    });

    it('an open High query with amount 0 is still Open High, key figure null', () => {
        const card = buildGlanceCards(snapshotWithOpenHighDuplicate({ amount: 0 }), NO_EXTRAS).find(c => c.checkId === 'expenses')!;
        expect(card.rag).toBe('Open High');
        expect(card.keyFigure).toBeNull();
    });

    it('a cleared High query is not counted as open', () => {
        const snap = snapshotWithOpenHighDuplicate();
        expect(openHighQueryCount(snap)).toBe(1);
        snap.cashCompliance.queryCleared = { 'expense|duplicate|SITE LABOUR|2026-10-13|Journal|1493|80000': true };
        expect(openHighQueryCount(snap)).toBe(0);
        expect(buildGlanceCards(snap, NO_EXTRAS).find(c => c.checkId === 'expenses')!.rag).toBe('Clear');
    });

    it('the Verification tab status for 3.12 and 3.13 ignores cleared High queries', () => {
        const snap = snapshotWithOpenHighDuplicate();
        snap.cashCompliance.incomeAnalysis = {
            ...snap.cashCompliance.expenseAnalysis!,
            issues: [duplicateIssue({ ledger: 'Rent Received', voucherNumber: '77' })]
        };
        expect(computeCheckStatus(snap, NO_EXTRAS).expenses).toBe('issue');
        expect(computeCheckStatus(snap, NO_EXTRAS).incomes).toBe('issue');
        snap.cashCompliance.queryCleared = {
            'expense|duplicate|SITE LABOUR|2026-10-13|Journal|1493|80000': true,
            'income|duplicate|RENT RECEIVED|2026-10-13|Journal|77|80000': true
        };
        const status = computeCheckStatus(snap, NO_EXTRAS);
        expect(status.expenses).toBe('started');
        expect(status.incomes).toBe('started');
    });
});

describe('bank balance as-on date', () => {
    it('formats a stored yyyy-mm-dd date as dd-mm-yyyy and leaves a missing date empty', () => {
        expect(formatAsOnDate('2026-11-05')).toBe('05-11-2026');
        expect(formatAsOnDate(undefined)).toBe('');
        expect(formatAsOnDate('')).toBe('');
    });
});
