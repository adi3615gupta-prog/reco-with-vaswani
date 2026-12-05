// ============================================================
// Ratio analysis (Monthly Audit > Ratios). Independent of other engines.
// Inputs come from Tally ledgers (sign: Dr positive, Cr negative) plus user entries.
// ============================================================

export type Verdict = 'good' | 'caution' | 'bad' | 'na' | 'info';

/** Analyst rule-of-thumb limits. Edit here; nothing else holds these numbers. */
export const RATIO_RULES = {
    current: { good: 1.33, caution: 1.0 },      // higher is better
    dscr: { good: 1.33, caution: 1.2 },         // higher is better
    debtEquity: { good: 2.0, caution: 3.0 },    // lower is better
} as const;

/** Drawing power margins (bank practice, from the bank's DP procedure). */
export const DP_MARGINS = { stock: 0.25, debtors: 0.40 } as const;

export interface RatioInputs {
    currentAssets: number;
    currentLiabilities: number;
    totalDebt: number;
    netWorth: number;
    profitAfterTax: number;
    depreciation: number;
    interest: number;
    principalRepayment: number;
}

export interface DpInputs {
    stock: number;
    creditors: number;
    debtors: number;
}

export interface TallyLedgerLike {
    name: string;
    parent: string;
    signedClosingBalance: number;
}

/** One Tally group and its parent group (from the Tally Group collection). */
export interface TallyGroupLike {
    name: string;
    parent: string;
}

export interface InputSource {
    name: string;
    parent: string;
    amount: number;
}

export type InputKey = keyof RatioInputs;
export type DpKey = keyof DpInputs;


export interface MappedInputs {
    values: RatioInputs;
    sources: Record<InputKey, InputSource[]>;
    dp: DpInputs;
    dpSources: Record<DpKey, InputSource[]>;
}

export interface RatioStep {
    label: string;
    figure: number | null;
    source: string;
}

export interface RatioResult {
    id: 'current' | 'dscr' | 'debtEquity' | 'dp';
    name: string;
    formula: string;
    steps: RatioStep[];
    value: number | null;
    /** 'x' for ratios, 'rupee' for the drawing power amount */
    unit: 'x' | 'rupee';
    verdict: Verdict;
    rule: string;
}

// Tally group names (immediate parent of a ledger)
const CURRENT_ASSET_GROUPS = ['Current Assets', 'Sundry Debtors', 'Cash-in-Hand', 'Bank Accounts', 'Stock-in-Hand', 'Deposits (Asset)', 'Loans & Advances (Asset)'];
const CURRENT_LIABILITY_GROUPS = ['Current Liabilities', 'Sundry Creditors', 'Duties & Taxes', 'Provisions'];
const DEBT_GROUPS = ['Secured Loans', 'Unsecured Loans', 'Bank OD A/c'];
const NET_WORTH_GROUPS = ['Capital Account'];
const INCOME_GROUPS = ['Sales Accounts', 'Direct Incomes', 'Indirect Incomes'];
const EXPENSE_GROUPS = ['Direct Expenses', 'Indirect Expenses', 'Purchase Accounts'];

const EPS = 1e-9;
const sumAmount = (rows: InputSource[]) => rows.reduce((s, r) => s + r.amount, 0);

function verdictHigherIsBetter(value: number, rule: { good: number; caution: number }): Verdict {
    if (value >= rule.good - EPS) return 'good';
    if (value >= rule.caution - EPS) return 'caution';
    return 'bad';
}

/**
 * Drawing power: A = paid stock less margin; B = closing debtors less margin; DP = A + B.
 * Only credit balances count as creditors, and paid stock never goes below zero, so a net debit
 * creditor balance cannot add to stock.
 */
export function computeDrawingPower(dp: DpInputs) {
    const creditorsUsed = Math.max(0, dp.creditors);
    const paidStock = Math.max(0, dp.stock - creditorsUsed);
    const marginA = paidStock * DP_MARGINS.stock;
    const A = paidStock - marginA;
    const debtorsAllowed = Math.max(0, dp.debtors);
    const marginB = debtorsAllowed * DP_MARGINS.debtors;
    const B = debtorsAllowed - marginB;
    return { creditorsUsed, paidStock, marginA, A, debtorsAllowed, marginB, B, total: A + B };
}

/**
 * Maps Tally ledger balances to ratio inputs. A ledger counts under a group when that group is its
 * parent or any ancestor of its parent (custom sub-groups roll up via `groups`, the Tally group tree).
 * Net worth = capital (Dr-positive, so sign is flipped) + current-year profit, as on the balance sheet.
 * Principal repayment is not in Tally, so it comes from the user.
 */
export function mapTallyToInputs(
    ledgers: TallyLedgerLike[],
    userEntries: { principalRepayment?: number; interestLedgerNames?: string[] } = {},
    groups: TallyGroupLike[] = []
): MappedInputs {
    const parentOf = new Map(groups.map(g => [g.name, g.parent] as const));
    const chainOf = (parent: string) => {
        const chain = [parent];
        let p = parent;
        for (let k = 0; k < 10 && parentOf.has(p); k++) {
            p = parentOf.get(p)!;
            chain.push(p);
        }
        return chain;
    };
    const pick = (groupNames: string[], sign: 1 | -1) =>
        ledgers
            .filter(l => chainOf(l.parent).some(c => groupNames.includes(c)))
            .map(l => ({ name: l.name, parent: l.parent, amount: sign * l.signedClosingBalance }));

    const currentAssets = pick(CURRENT_ASSET_GROUPS, 1);
    const currentLiabilities = pick(CURRENT_LIABILITY_GROUPS, -1);
    const debt = pick(DEBT_GROUPS, -1);
    const capital = pick(NET_WORTH_GROUPS, -1);
    const income = pick(INCOME_GROUPS, -1);
    const expenses = pick(EXPENSE_GROUPS, 1);
    const profitRows: InputSource[] = [...income, ...expenses.map(e => ({ ...e, amount: -e.amount }))];
    const netWorth = [...capital, ...profitRows];
    // Loan interest is only the ledgers the user names (any group). Nothing is guessed from the name.
    const wanted = new Set((userEntries.interestLedgerNames ?? []).map(n => n.trim().toLowerCase()).filter(Boolean));
    const interest: InputSource[] = ledgers
        .filter(l => wanted.has(l.name.trim().toLowerCase()))
        .map(l => ({ name: l.name, parent: l.parent, amount: l.signedClosingBalance }));
    const depreciation = expenses.filter(e => /depreciation/i.test(e.name));
    const principal: InputSource[] = [{ name: 'Entered by user', parent: '', amount: userEntries.principalRepayment ?? 0 }];

    const sources: Record<InputKey, InputSource[]> = {
        currentAssets,
        currentLiabilities,
        totalDebt: debt,
        netWorth,
        profitAfterTax: profitRows,
        depreciation,
        interest,
        principalRepayment: principal,
    };

    const values: RatioInputs = {
        currentAssets: sumAmount(currentAssets),
        currentLiabilities: sumAmount(currentLiabilities),
        totalDebt: sumAmount(debt),
        netWorth: sumAmount(netWorth),
        profitAfterTax: sumAmount(profitRows),
        depreciation: sumAmount(depreciation),
        interest: sumAmount(interest),
        principalRepayment: sumAmount(principal),
    };

    const stock = pick(['Stock-in-Hand'], 1);
    const creditors = pick(['Sundry Creditors'], -1);
    const debtors = pick(['Sundry Debtors'], 1);
    const dpSources: Record<DpKey, InputSource[]> = { stock, creditors, debtors };
    const dp: DpInputs = {
        stock: sumAmount(stock),
        creditors: sumAmount(creditors),
        debtors: sumAmount(debtors),
    };

    return { values, sources, dp, dpSources };
}

/** Shows only the Tally group names a figure came from (no individual ledger names). */
const describeSource = (rows: InputSource[]) => {
    if (rows.length === 0) return 'No Tally groups found';
    const groups = [...new Set(rows.map(r => r.parent || 'Entered by user'))];
    return groups.join(', ');
};

/** Computes the ratios with the steps behind each one. Zero denominators give null, never Infinity. */
export function computeRatios(
    inputs: RatioInputs,
    sources?: Partial<Record<InputKey, InputSource[]>>,
    dp: DpInputs = { stock: 0, creditors: 0, debtors: 0 },
    dpSources?: Partial<Record<DpKey, InputSource[]>>
): RatioResult[] {
    const src = (k: InputKey) => describeSource(sources?.[k] ?? []);
    const dsrc = (k: DpKey) => describeSource(dpSources?.[k] ?? []);
    const ratio = (x: number, y: number) => (y === 0 ? null : x / y);

    // 1. Current ratio
    const cr = ratio(inputs.currentAssets, inputs.currentLiabilities);
    const current: RatioResult = {
        id: 'current',
        name: 'Current Ratio (CA)',
        formula: 'Current assets ÷ Current liabilities',
        steps: [
            { label: 'Current assets', figure: inputs.currentAssets, source: src('currentAssets') },
            { label: 'Current liabilities', figure: inputs.currentLiabilities, source: src('currentLiabilities') },
            { label: 'Result', figure: cr, source: '' },
        ],
        value: cr,
        unit: 'x',
        verdict: cr === null ? 'na' : verdictHigherIsBetter(cr, RATIO_RULES.current),
        rule: `Good ≥ ${RATIO_RULES.current.good}x, caution ≥ ${RATIO_RULES.current.caution}x`,
    };

    // 2. DSCR
    const cashAvailable = inputs.profitAfterTax + inputs.depreciation + inputs.interest;
    const debtService = inputs.interest + inputs.principalRepayment;
    const dscrValue = ratio(cashAvailable, debtService);
    const dscr: RatioResult = {
        id: 'dscr',
        name: 'Debt Service Coverage Ratio (DSCR)',
        formula: '(Profit after tax + Depreciation + Interest) ÷ (Interest + Principal repayment)',
        steps: [
            { label: 'Profit after tax', figure: inputs.profitAfterTax, source: src('profitAfterTax') },
            { label: 'Depreciation', figure: inputs.depreciation, source: src('depreciation') },
            { label: 'Interest', figure: inputs.interest, source: src('interest') },
            { label: 'Cash available', figure: cashAvailable, source: '' },
            { label: 'Principal repayment', figure: inputs.principalRepayment, source: src('principalRepayment') },
            { label: 'Debt service (interest + principal)', figure: debtService, source: '' },
            { label: 'Result', figure: dscrValue, source: '' },
        ],
        value: dscrValue,
        unit: 'x',
        verdict: dscrValue === null ? 'na' : verdictHigherIsBetter(dscrValue, RATIO_RULES.dscr),
        rule: `Good ≥ ${RATIO_RULES.dscr.good}x, caution ≥ ${RATIO_RULES.dscr.caution}x`,
    };

    // 3. Debt-equity
    const deValue = inputs.netWorth > 0 ? inputs.totalDebt / inputs.netWorth : null;
    const debtEquity: RatioResult = {
        id: 'debtEquity',
        name: 'Debt-Equity Ratio',
        formula: 'Total debt ÷ Net worth',
        steps: [
            { label: 'Total debt', figure: inputs.totalDebt, source: src('totalDebt') },
            { label: 'Net worth', figure: inputs.netWorth, source: src('netWorth') },
            { label: 'Result', figure: deValue, source: '' },
        ],
        value: deValue,
        unit: 'x',
        verdict: deValue === null
            ? 'bad'
            : deValue <= RATIO_RULES.debtEquity.good + EPS ? 'good'
            : deValue <= RATIO_RULES.debtEquity.caution + EPS ? 'caution'
            : 'bad',
        rule: `Good ≤ ${RATIO_RULES.debtEquity.good}x, caution ≤ ${RATIO_RULES.debtEquity.caution}x (net worth must be positive)`,
    };

    // 4. Drawing power (amount in rupees, not a good/bad ratio)
    const d = computeDrawingPower(dp);
    const drawingPower: RatioResult = {
        id: 'dp',
        name: 'Drawing Power',
        formula: '(Stock − Creditors) less 25% margin  +  Debtors less 40% margin',
        steps: [
            { label: 'Stock', figure: dp.stock, source: dsrc('stock') },
            { label: 'Less: creditors', figure: d.creditorsUsed, source: dsrc('creditors') },
            { label: 'Paid stock', figure: d.paidStock, source: '' },
            { label: 'Less: 25% margin on paid stock (A)', figure: d.marginA, source: '' },
            { label: 'Debtors (closing balance)', figure: dp.debtors, source: dsrc('debtors') },
            { label: 'Less: 40% margin on debtors (B)', figure: d.marginB, source: '' },
            { label: 'Drawing power (A + B)', figure: d.total, source: '' },
        ],
        value: d.total,
        unit: 'rupee',
        verdict: 'info',
        rule: 'Amount available to draw under the working-capital limit (higher is more headroom)',
    };

    return [current, dscr, debtEquity, drawingPower];
}
