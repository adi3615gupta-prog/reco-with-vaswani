import { describe, it, expect } from 'vitest';
import { computeRatios, computeDrawingPower, mapTallyToInputs, RATIO_RULES, type RatioInputs } from '@/lib/ratioAnalysis';

const inputs = (over: Partial<RatioInputs> = {}): RatioInputs => ({
    currentAssets: 300,
    currentLiabilities: 200,
    totalDebt: 400,
    netWorth: 200,
    profitAfterTax: 100,
    depreciation: 20,
    interest: 30,
    principalRepayment: 50,
    ...over,
});

const byId = (rs: ReturnType<typeof computeRatios>, id: string) => rs.find(r => r.id === id)!;

describe('computeRatios: formulas', () => {
    it('current ratio = current assets / current liabilities', () => {
        const cr = byId(computeRatios(inputs()), 'current');
        expect(cr.value).toBeCloseTo(1.5);
        expect(cr.verdict).toBe('good');
    });

    it('DSCR = (PAT + depreciation + interest) / (interest + principal repayment)', () => {
        const d = byId(computeRatios(inputs()), 'dscr');
        expect(d.value).toBeCloseTo(150 / 80);
        expect(d.verdict).toBe('good');
    });

    it('debt-equity = total debt / net worth', () => {
        const de = byId(computeRatios(inputs()), 'debtEquity');
        expect(de.value).toBeCloseTo(2);
        expect(de.verdict).toBe('good');
    });

    it('every ratio returns the steps used to build it, in order', () => {
        const cr = byId(computeRatios(inputs()), 'current');
        expect(cr.steps.map(s => s.label)).toEqual(['Current assets', 'Current liabilities', 'Result']);
        expect(cr.steps[0].figure).toBe(300);
        expect(cr.steps[1].figure).toBe(200);
    });
});

describe('computeRatios: verdicts and edge cases', () => {
    it('current ratio between caution and good limits is caution, below 1.0 is bad', () => {
        expect(byId(computeRatios(inputs({ currentAssets: 220 })), 'current').verdict).toBe('caution');
        expect(byId(computeRatios(inputs({ currentAssets: 150 })), 'current').verdict).toBe('bad');
    });

    it('DSCR at exactly the good limit is good', () => {
        // (PAT + dep + int) / (int + principal) = 1.33 exactly
        const v = (RATIO_RULES.dscr.good);
        const d = byId(computeRatios(inputs({ profitAfterTax: v * 80 - 30, depreciation: 0, interest: 30, principalRepayment: 50 })), 'dscr');
        expect(d.value).toBeCloseTo(v);
        expect(d.verdict).toBe('good');
    });

    it('zero denominator gives no value and n/a, never Infinity', () => {
        const cr = byId(computeRatios(inputs({ currentLiabilities: 0 })), 'current');
        expect(cr.value).toBeNull();
        expect(cr.verdict).toBe('na');
        const d = byId(computeRatios(inputs({ interest: 0, principalRepayment: 0 })), 'dscr');
        expect(d.verdict).toBe('na');
    });

    it('negative net worth makes debt-equity bad, not a number', () => {
        const de = byId(computeRatios(inputs({ netWorth: -50 })), 'debtEquity');
        expect(de.value).toBeNull();
        expect(de.verdict).toBe('bad');
    });

});

describe('breakdown shows Tally groups only, not ledger names', () => {
    it('each step lists the group names it came from, without ledger names', () => {
        const m = mapTallyToInputs([
            { name: 'Ravi Traders', parent: 'Sundry Debtors', signedClosingBalance: 120 },
            { name: 'HDFC Current', parent: 'Bank Accounts', signedClosingBalance: 80 },
            { name: 'Stock', parent: 'Stock-in-Hand', signedClosingBalance: 100 },
        ], { principalRepayment: 0 });
        const cr = byId(computeRatios(m.values, m.sources, m.dp, m.dpSources), 'current');
        expect(cr.steps[0].source).toBe('Sundry Debtors, Bank Accounts, Stock-in-Hand');
        expect(cr.steps[0].source).not.toContain('Ravi');
    });
});

describe('drawing power (DP) procedure', () => {
    it('A = (stock - creditors) less 25% margin; B = debtors less 40% margin; DP = A + B', () => {
        const dp = computeDrawingPower({ stock: 1000, creditors: 200, debtors: 500 });
        expect(dp.paidStock).toBe(800);
        expect(dp.A).toBeCloseTo(600);   // 800 x 75%
        expect(dp.debtorsAllowed).toBe(500);
        expect(dp.B).toBeCloseTo(300);   // 500 x 60%
        expect(dp.total).toBeCloseTo(900);
    });

    it('a net debit creditor balance does not add to paid stock', () => {
        // No stock; creditors net to a debit of 14,69,949 (negative in the Tally sign used here)
        const dp = computeDrawingPower({ stock: 0, creditors: -1469949, debtors: 28409 });
        expect(dp.paidStock).toBe(0);
        expect(dp.A).toBe(0);
        expect(dp.total).toBeCloseTo(28409 * 0.6);
    });

    it('the Drawing Power card shows the DP amount in rupees with its steps', () => {
        const rs = computeRatios(inputs(), undefined, { stock: 1000, creditors: 200, debtors: 500 });
        const d = byId(rs, 'dp');
        expect(d.name).toBe('Drawing Power');
        expect(d.unit).toBe('rupee');
        expect(d.value).toBeCloseTo(900);
        expect(d.verdict).toBe('info');
        expect(d.steps.map(s => s.label)).toEqual([
            'Stock', 'Less: creditors', 'Paid stock', 'Less: 25% margin on paid stock (A)',
            'Debtors (closing balance)', 'Less: 40% margin on debtors (B)', 'Drawing power (A + B)',
        ]);
    });

    it('maps stock, creditors and closing debtors from Tally', () => {
        const m = mapTallyToInputs([
            { name: 'Godown stock', parent: 'Stock-in-Hand', signedClosingBalance: 1000 },
            { name: 'Vendor A', parent: 'Sundry Creditors', signedClosingBalance: -200 },
            { name: 'Ravi Traders', parent: 'Sundry Debtors', signedClosingBalance: 500 },
        ], { principalRepayment: 0 });
        expect(m.dp).toEqual({ stock: 1000, creditors: 200, debtors: 500 });
        expect(m.dpSources.debtors.map(s => s.name)).toEqual(['Ravi Traders']);
    });
});

describe('custom Tally groups roll up to their primary group', () => {
    const groups = [
        { name: 'Sundry Debtors', parent: 'Current Assets' },
        { name: 'CPO Payout', parent: 'Sundry Debtors' },
        { name: 'Indirect Expenses', parent: 'Primary' },
        { name: 'Salary A/c', parent: 'Indirect Expenses' },
    ];

    it('a ledger under a sub-group of Current Assets counts as a current asset', () => {
        const m = mapTallyToInputs(
            [{ name: 'CPO Vendor', parent: 'CPO Payout', signedClosingBalance: 100 }],
            { principalRepayment: 0 },
            groups
        );
        expect(m.values.currentAssets).toBe(100);
        expect(m.sources.currentAssets[0].parent).toBe('CPO Payout');
    });

    it('a salary ledger under a sub-group of Indirect Expenses counts as an expense', () => {
        const m = mapTallyToInputs(
            [
                { name: 'Sales', parent: 'Sales Accounts', signedClosingBalance: -500 },
                { name: 'Salary', parent: 'Salary A/c', signedClosingBalance: 80 },
            ],
            { principalRepayment: 0 },
            groups
        );
        expect(m.values.profitAfterTax).toBe(420);
    });
});

describe('DSCR interest comes only from the loan-interest ledgers the user names', () => {
    const ledgers = [
        { name: 'GST Interest', parent: 'Indirect Expenses', signedClosingBalance: 4259 },
        { name: 'Interest on Tds', parent: 'Indirect Expenses', signedClosingBalance: 6281 },
        { name: 'HDFC Term Loan Interest', parent: 'Indirect Expenses', signedClosingBalance: 30 },
        { name: 'ICICI OD Interest', parent: 'Indirect Expenses', signedClosingBalance: 20 },
    ];

    it('no loan-interest ledger named means zero interest, GST and TDS interest are never counted', () => {
        const m = mapTallyToInputs(ledgers, { principalRepayment: 0 });
        expect(m.values.interest).toBe(0);
    });

    it('sums every ledger named, in any group', () => {
        const m = mapTallyToInputs(ledgers, { principalRepayment: 0, interestLedgerNames: ['HDFC Term Loan Interest', 'ICICI OD Interest'] });
        expect(m.values.interest).toBe(50);
        expect(m.sources.interest.map(s => s.name)).toEqual(['HDFC Term Loan Interest', 'ICICI OD Interest']);
    });

    it('matches names ignoring case and surrounding spaces', () => {
        const m = mapTallyToInputs(ledgers, { principalRepayment: 0, interestLedgerNames: ['  hdfc term loan interest '] });
        expect(m.values.interest).toBe(30);
    });
});

describe('net worth = capital plus current-year profit', () => {
    it('a debit (deficit) capital balance with a loss gives negative net worth', () => {
        const m = mapTallyToInputs([
            { name: 'Reserves', parent: 'Capital Account', signedClosingBalance: 500 },
            { name: 'Sales', parent: 'Sales Accounts', signedClosingBalance: -100 },
            { name: 'Purchases', parent: 'Purchase Accounts', signedClosingBalance: 250 },
        ], { principalRepayment: 0 });
        // capital -500 (deficit), profit 100 - 250 = -150
        expect(m.values.netWorth).toBe(-650);
    });
});

describe('mapTallyToInputs: Tally ledgers to ratio inputs', () => {
    const ledgers = [
        { name: 'Ravi Traders', parent: 'Sundry Debtors', signedClosingBalance: 120 },
        { name: 'HDFC Current', parent: 'Bank Accounts', signedClosingBalance: 80 },
        { name: 'Stock', parent: 'Stock-in-Hand', signedClosingBalance: 100 },
        { name: 'Vendor A', parent: 'Sundry Creditors', signedClosingBalance: -90 },
        { name: 'Term Loan', parent: 'Secured Loans', signedClosingBalance: -300 },
        { name: 'Share Capital', parent: 'Capital Account', signedClosingBalance: -200 },
        { name: 'Sales', parent: 'Sales Accounts', signedClosingBalance: -500 },
        { name: 'Purchases', parent: 'Purchase Accounts', signedClosingBalance: 250 },
        { name: 'Bank Interest Paid', parent: 'Indirect Expenses', signedClosingBalance: 30 },
        { name: 'Depreciation', parent: 'Indirect Expenses', signedClosingBalance: 20 },
        { name: 'Salary', parent: 'Indirect Expenses', signedClosingBalance: 80 },
    ];

    it('sums current assets and current liabilities from their Tally groups', () => {
        const m = mapTallyToInputs(ledgers, { principalRepayment: 50 });
        expect(m.values.currentAssets).toBe(300);
        expect(m.values.currentLiabilities).toBe(90);
    });

    it('takes debt and capital from Tally, and profit from income minus expenses', () => {
        const m = mapTallyToInputs(ledgers, { principalRepayment: 50, interestLedgerNames: ['Bank Interest Paid'] });
        expect(m.values.totalDebt).toBe(300);
        // capital 200 + current-year profit 120
        expect(m.values.netWorth).toBe(320);
        // income 500 - (250 + 30 + 20 + 80) = 120
        expect(m.values.profitAfterTax).toBe(120);
        expect(m.values.interest).toBe(30);
        expect(m.values.depreciation).toBe(20);
    });

    it('records which Tally ledgers each figure came from', () => {
        const m = mapTallyToInputs(ledgers, { principalRepayment: 50 });
        const names = m.sources.currentAssets.map(s => s.name);
        expect(names).toEqual(['Ravi Traders', 'HDFC Current', 'Stock']);
    });

    it('principal repayment is not in Tally, so it comes from the user input', () => {
        const m = mapTallyToInputs(ledgers, { principalRepayment: 50 });
        expect(m.values.principalRepayment).toBe(50);
        expect(m.sources.principalRepayment).toEqual([{ name: 'Entered by user', parent: '', amount: 50 }]);
    });
});
