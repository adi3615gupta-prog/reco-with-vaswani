import { describe, it, expect } from 'vitest';
import { convertGstr1ToTallyVouchers, parseExistingReferences, salesLedgerName, resolveTallyGroup, type Gstr1Row } from '@/lib/gstr1TallyEngine';

const b2b = (over: Partial<Gstr1Row> = {}): Gstr1Row => ({
    section: 'B2B',
    ctin: '27AAAAA0000A1Z5',
    cname: 'Buyer One',
    inum: 'SI-101',
    idt: '15-02-2026',
    rt: 18,
    txval: 1000,
    iamt: 0,
    camt: 90,
    samt: 90,
    csamt: 0,
    val: 1180,
    pos: '27',
    ...over,
});

const sumLegs = (legs: { amount: number }[]) => Math.round(legs.reduce((s, l) => s + l.amount, 0) * 100) / 100;

describe('GSTR-1 to Tally: B2B sales', () => {
    it('makes a Sales voucher with the customer debited and sales and output tax credited', () => {
        const r = convertGstr1ToTallyVouchers([b2b()], { financialYear: '2025-26' });
        expect(r.vouchers).toHaveLength(1);
        const v = r.vouchers[0];
        expect(v.voucherType).toBe('Sales');
        expect(v.referenceNumber).toBe('SI-101');
        const byName = Object.fromEntries(v.legs.map(l => [l.ledgerName, l.amount]));
        expect(byName['Buyer One']).toBe(-1180);
        expect(byName['Sales @ 18%']).toBe(1000);
        expect(byName['Output CGST']).toBe(90);
        expect(byName['Output SGST']).toBe(90);
        expect(sumLegs(v.legs)).toBe(0);
    });

    it('registers the rate-wise sales ledger and the customer under Sundry Debtors', () => {
        const r = convertGstr1ToTallyVouchers([b2b()], { financialYear: '2025-26' });
        const sales = r.masters.find(m => m.ledgerName === 'Sales @ 18%');
        const cust = r.masters.find(m => m.ledgerName === 'Buyer One');
        expect(sales?.parentGroup).toBe('Sales Accounts');
        expect(cust?.parentGroup).toBe('Sundry Debtors');
        expect(cust?.gstin).toBe('27AAAAA0000A1Z5');
    });

    it('uses the rate in the sales ledger name and "Sales Exempted" for nil rate', () => {
        expect(salesLedgerName(5)).toBe('Sales @ 5%');
        expect(salesLedgerName(0)).toBe('Sales Exempted');
    });
});

describe('GSTR-1 to Tally: CDNR credit notes', () => {
    it('makes a Credit Note voucher with the signs reversed', () => {
        const r = convertGstr1ToTallyVouchers([b2b({ section: 'CDNR', inum: 'CN-7' })], { financialYear: '2025-26' });
        const v = r.vouchers[0];
        expect(v.voucherType).toBe('Credit Note');
        const byName = Object.fromEntries(v.legs.map(l => [l.ledgerName, l.amount]));
        expect(byName['Buyer One']).toBe(1180);
        expect(byName['Sales @ 18%']).toBe(-1000);
        expect(byName['Output CGST']).toBe(-90);
        expect(sumLegs(v.legs)).toBe(0);
    });
});

describe('GSTR-1 to Tally: prior FY and duplicates', () => {
    it('keeps prior-FY invoices out of the vouchers and returns them for the report', () => {
        const r = convertGstr1ToTallyVouchers(
            [b2b({ inum: 'OLD-1', idt: '10-03-2025' }), b2b({ inum: 'NEW-1' })],
            { financialYear: '2025-26' }
        );
        expect(r.vouchers.map(v => v.referenceNumber)).toEqual(['NEW-1']);
        expect(r.priorFyRows.map(x => x.inum)).toEqual(['OLD-1']);
    });

    it('skips invoices whose reference already exists in Tally and reports them', () => {
        const r = convertGstr1ToTallyVouchers(
            [b2b({ inum: 'SI-101' }), b2b({ inum: 'SI-102' })],
            { financialYear: '2025-26', existingReferences: new Set(['SI-101']) }
        );
        expect(r.vouchers.map(v => v.referenceNumber)).toEqual(['SI-102']);
        expect(r.duplicateRows.map(x => x.inum)).toEqual(['SI-101']);
    });

    it('reads REFERENCE values from a Tally export, uppercased', () => {
        const xml = `<ENVELOPE><VOUCHER><REFERENCE>si-101</REFERENCE></VOUCHER><VOUCHER><REFERENCE>CN-7</REFERENCE></VOUCHER></ENVELOPE>`;
        expect([...parseExistingReferences(xml)].sort()).toEqual(['CN-7', 'SI-101']);
    });
});

describe('Tally group resolution', () => {
    it('maps "Duties & Taxes" to the group name the company actually has', () => {
        expect(resolveTallyGroup('Duties & Taxes', ['Duties and Taxes', 'Sundry Debtors'])).toBe('Duties and Taxes');
    });
    it('prefers an exact match', () => {
        expect(resolveTallyGroup('Duties & Taxes', ['Duties & Taxes', 'Duties and Taxes'])).toBe('Duties & Taxes');
    });
    it('returns null when the group is absent', () => {
        expect(resolveTallyGroup('Duties & Taxes', ['Sundry Debtors'])).toBeNull();
    });
});

describe('GSTR-1 party names', () => {
    it('uses the party name Tally already has for the GSTIN', () => {
        const r = convertGstr1ToTallyVouchers(
            [b2b({ cname: '', ctin: '27AADCB2923M1ZL' })],
            { financialYear: '2025-26', partyNames: new Map([['27AADCB2923M1ZL', 'BAJAJ AUTO LTD']]) }
        );
        expect(r.vouchers[0].legs.map(l => l.ledgerName)).toContain('BAJAJ AUTO LTD');
        expect(r.masters.map(m => m.ledgerName)).not.toContain('27AADCB2923M1ZL');
    });
    it('skips a row with no party name anywhere instead of using the GSTIN', () => {
        const r = convertGstr1ToTallyVouchers(
            [b2b({ cname: '', ctin: '29AALCT0864B1ZA', inum: 'X-1' })],
            { financialYear: '2025-26' }
        );
        expect(r.vouchers).toHaveLength(0);
        expect(r.noNameRows.map(x => x.inum)).toEqual(['X-1']);
    });
});
