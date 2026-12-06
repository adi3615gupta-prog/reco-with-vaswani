import { formatToTallyDate, isPriorFyInvoice, STATE_CODE_MAP } from '@/lib/gstr2bTallyEngine';
import type { MultiEntryVoucher, MasterLedger, MultiEntryLeg } from '@/lib/tallyXmlEngine';

/** One GSTR-1 invoice row (B2B or CDNR) as saved by the GSTR-1 downloader. */
export interface Gstr1Row {
    section: string;
    ctin: string;
    cname?: string;
    inum: string;
    idt: string;
    rt?: number;
    txval: number;
    iamt?: number;
    camt?: number;
    samt?: number;
    csamt?: number;
    val?: number;
    pos?: string;
}

export const OUTPUT_LEDGERS = {
    cgst: 'Output CGST',
    sgst: 'Output SGST',
    igst: 'Output IGST',
    cess: 'Output Cess',
    roundOff: 'Round Off',
} as const;

/** Rate-wise sales ledger, same pattern as the 2B "Purchase @ 18%" ledgers. */
export function salesLedgerName(rate: number): string {
    return rate > 0 ? `Sales @ ${rate}%` : 'Sales Exempted';
}

const money = (v: unknown) => Math.round((Number(v) || 0) * 100) / 100;

export interface ConvertGstr1Options {
    financialYear: string;
    /** Invoice numbers already in Tally for this period (from a Tally export). */
    existingReferences?: Set<string>;
    voucherPrefix?: string;
    startingVoucherNumber?: number;
    /** Party name per GSTIN, taken from Tally's existing ledgers. */
    partyNames?: Map<string, string>;
}

export interface ConvertGstr1Result {
    vouchers: MultiEntryVoucher[];
    masters: MasterLedger[];
    /** Invoices dated before the FY start: not entered, listed in a report. */
    priorFyRows: Gstr1Row[];
    /** Invoices already present in Tally: skipped. */
    duplicateRows: Gstr1Row[];
    /** Invoices whose party has no name anywhere: skipped, never pushed under a GSTIN. */
    noNameRows: Gstr1Row[];
}

/**
 * Converts GSTR-1 B2B invoices to Sales vouchers and CDNR notes to Credit Note vouchers.
 * Sign convention (as in the 2B engine): positive = credit, negative = debit.
 */
export function convertGstr1ToTallyVouchers(rows: Gstr1Row[], opt: ConvertGstr1Options): ConvertGstr1Result {
    const vouchers: MultiEntryVoucher[] = [];
    const priorFyRows: Gstr1Row[] = [];
    const duplicateRows: Gstr1Row[] = [];
    const noNameRows: Gstr1Row[] = [];
    const masters = new Map<string, MasterLedger>();
    const existing = new Set([...(opt.existingReferences ?? [])].map(s => s.trim().toUpperCase()));
    const addMaster = (m: MasterLedger) => {
        const key = m.ledgerName.toLowerCase().trim();
        if (!masters.has(key)) masters.set(key, m);
    };

    addMaster({ id: 'm-out-cgst', ledgerName: OUTPUT_LEDGERS.cgst, parentGroup: 'Duties & Taxes', country: 'India', openingBalance: 0 });
    addMaster({ id: 'm-out-sgst', ledgerName: OUTPUT_LEDGERS.sgst, parentGroup: 'Duties & Taxes', country: 'India', openingBalance: 0 });
    addMaster({ id: 'm-out-igst', ledgerName: OUTPUT_LEDGERS.igst, parentGroup: 'Duties & Taxes', country: 'India', openingBalance: 0 });
    addMaster({ id: 'm-out-cess', ledgerName: OUTPUT_LEDGERS.cess, parentGroup: 'Duties & Taxes', country: 'India', openingBalance: 0 });
    addMaster({ id: 'm-ro', ledgerName: OUTPUT_LEDGERS.roundOff, parentGroup: 'Indirect Expenses', country: 'India', openingBalance: 0 });

    const prefix = opt.voucherPrefix ?? 'SAL-';
    let seq = opt.startingVoucherNumber ?? 1;

    for (const row of rows) {
        const inum = String(row.inum || '').trim();
        const ctin = String(row.ctin || '').trim().toUpperCase();
        if (!inum) continue;
        if (isPriorFyInvoice({ idt: row.idt }, opt.financialYear)) {
            priorFyRows.push(row);
            continue;
        }
        if (existing.has(inum.toUpperCase())) {
            duplicateRows.push(row);
            continue;
        }

        const isCreditNote = /cdnr/i.test(row.section || '');
        const sign = isCreditNote ? -1 : 1; // Sales: party debited. Credit note: reversed.
        const txval = money(row.txval);
        const igst = money(row.iamt);
        const cgst = money(row.camt);
        const sgst = money(row.samt);
        const cess = money(row.csamt);
        const total = money(row.val) || money(txval + igst + cgst + sgst + cess);
        const rate = Number(row.rt) || 0;
        const salesName = salesLedgerName(rate);
        const customerName = (row.cname || '').trim() || opt.partyNames?.get(ctin) || '';
        if (!customerName) {
            noNameRows.push(row);
            continue;
        }
        const stateName = STATE_CODE_MAP[ctin.substring(0, 2)] ?? '';

        addMaster({ id: `m-sal-${rate}`, ledgerName: salesName, parentGroup: 'Sales Accounts', country: 'India', openingBalance: 0 });
        addMaster({ id: `m-cust-${ctin}`, ledgerName: customerName, parentGroup: 'Sundry Debtors', gstin: ctin, state: stateName, country: 'India', openingBalance: 0 });

        const legs: MultiEntryLeg[] = [
            { ledgerName: customerName, amount: -sign * total },
            { ledgerName: salesName, amount: sign * txval },
        ];
        if (igst > 0) legs.push({ ledgerName: OUTPUT_LEDGERS.igst, amount: sign * igst });
        if (cgst > 0) legs.push({ ledgerName: OUTPUT_LEDGERS.cgst, amount: sign * cgst });
        if (sgst > 0) legs.push({ ledgerName: OUTPUT_LEDGERS.sgst, amount: sign * sgst });
        if (cess > 0) legs.push({ ledgerName: OUTPUT_LEDGERS.cess, amount: sign * cess });

        const legSum = Math.round(legs.reduce((s, l) => s + l.amount, 0) * 100) / 100;
        if (Math.abs(legSum) > 0.005) {
            legs.push({ ledgerName: OUTPUT_LEDGERS.roundOff, amount: -legSum });
        }

        const date = formatToTallyDate(row.idt, false);
        vouchers.push({
            id: `vch-g1-${ctin}-${inum}`,
            voucherType: isCreditNote ? 'Credit Note' : 'Sales',
            voucherNumber: `${prefix}${String(seq).padStart(4, '0')}`,
            referenceNumber: inum,
            referenceDate: date,
            date,
            narration: `Being ${isCreditNote ? 'credit note' : 'sale'} vide invoice no ${inum} dt ${row.idt} to ${customerName}`,
            legs,
        });
        seq++;
    }

    return { vouchers, masters: [...masters.values()], priorFyRows, duplicateRows, noNameRows };
}

/** Reads the REFERENCE (invoice number) of every voucher in a Tally export, uppercased. */
export function parseExistingReferences(xml: string): Set<string> {
    const refs = new Set<string>();
    const re = /<REFERENCE\b[^>]*>([^<]*)<\/REFERENCE>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml)) !== null) {
        const v = m[1].trim().toUpperCase();
        if (v) refs.add(v);
    }
    return refs;
}

const normGroup = (s: string) =>
    s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Maps a default group name (e.g. "Duties & Taxes") to the name the company actually uses
 * ("Duties and Taxes"). Exact match wins; otherwise a punctuation/case-insensitive match.
 * Returns null when the company has no such group.
 */
export function resolveTallyGroup(wanted: string, tallyGroups: string[]): string | null {
    if (tallyGroups.includes(wanted)) return wanted;
    const target = normGroup(wanted);
    return tallyGroups.find(g => normGroup(g) === target) ?? null;
}
