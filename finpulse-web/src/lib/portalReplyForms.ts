/**
 * Portal-form builders for GST notice replies.
 *
 * The portal (and the replies filed by practitioners in the GST & VAT scrutiny folder)
 * takes a short structured form plus an uploaded PDF pack. These builders produce:
 *   - the form fields in the order the portal shows them,
 *   - the attachment list ("Documents uploaded"),
 *   - a covering letter and an annexure index for the upload pack.
 *
 * Pure functions, no I/O.
 */

export interface PortalAttachment {
    name: string;
    purpose: string;
    required: boolean;
}

export interface AdmittedRow {
    taxPeriod: string;
    act: string;
    tax: number;
    interest: number;
    penalty: number;
    admitted: boolean;
}

export interface PortalCommon {
    gstin: string;
    legalName: string;
    noticeRef: string;
    noticeDate: string;
    financialYear: string;
    signatory: string;
    designation: string;
}

const money = (n: number) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

/** Parse dd/mm/yyyy or yyyy-mm-dd. Returns null if unparseable. */
export function parseNoticeDate(s: string | undefined | null): Date | null {
    if (!s) return null;
    const dmy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s.trim());
    if (dmy) return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
    const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s.trim());
    if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return null;
}

function fmtDate(d: Date): string {
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${d.getFullYear()}`;
}

function addMonths(d: Date, months: number): Date {
    const r = new Date(d.getTime());
    r.setMonth(r.getMonth() + months);
    return r;
}

/**
 * Appeal limitation under S.107(1) and S.107(4): 3 months from communication,
 * with a further 1 month on condonation. Communication date, not order date.
 */
export function appealDeadlines(communicationDate: string): {
    communicated: string;
    threeMonthEnd: string;
    outerLimit: string;
} | null {
    const d = parseNoticeDate(communicationDate);
    if (!d) return null;
    return {
        communicated: fmtDate(d),
        threeMonthEnd: fmtDate(addMonths(d, 3)),
        outerLimit: fmtDate(addMonths(d, 4)),
    };
}

/** Limitation status for an appeal filed on `filedOn` against an order communicated on `communicationDate`. */
export function appealLimitationStatus(communicationDate: string, filedOn: string): 'WITHIN_LIMIT' | 'CONDONATION_ONLY' | 'TIME_BARRED' | 'UNKNOWN' {
    const c = parseNoticeDate(communicationDate);
    const f = parseNoticeDate(filedOn);
    if (!c || !f) return 'UNKNOWN';
    if (f <= addMonths(c, 3)) return 'WITHIN_LIMIT';
    if (f <= addMonths(c, 4)) return 'CONDONATION_ONLY';
    return 'TIME_BARRED';
}

/** Fields the portal ASMT-11 form asks for, in order. */
export function buildAsmt11PortalForm(
    c: PortalCommon,
    input: { replyText: string; admitted: AdmittedRow[]; taxPeriod: string }
): string {
    const rows = input.admitted.length
        ? input.admitted.map((r, i) =>
            `  ${i + 1}. ${r.taxPeriod} | ${r.act} | Tax ${money(r.tax)} | Interest ${money(r.interest)} | Penalty ${money(r.penalty)} | ${r.admitted ? 'Admitted & paid' : 'Disputed'}`
        ).join('\n')
        : '  NA';
    return [
        'FORM GST ASMT-11 [See Rule 99(2)]',
        'Reply to notice issued under section 61 intimating discrepancies in the return',
        `Date: ${new Date().toLocaleDateString('en-GB')}   ARN: (generated on filing)`,
        '',
        `1. GSTIN: ${c.gstin}`,
        `2. Name: ${c.legalName}`,
        `3. Detail of notice: Reference No.: ${c.noticeRef}   Date: ${c.noticeDate}`,
        `4. Tax period: ${input.taxPeriod || c.financialYear}`,
        '5. Reply to the discrepancies:',
        input.replyText,
        '6. Amount admitted and paid, if any:',
        rows,
        '7. Verification:',
        'I hereby solemnly affirm and declare that the information given hereinabove is true and correct',
        'to the best of my/our knowledge and belief and nothing has been concealed therefrom.',
        `Signature of Authorized Signatory`,
        `Name: ${c.signatory}   Designation / Status: ${c.designation}   Date: ${new Date().toLocaleDateString('en-GB')}`,
    ].join('\n');
}

/** DRC-06 portal form: SCN block, short reply text, documents uploaded. */
export function buildDrc06PortalForm(
    c: PortalCommon,
    input: { replyText: string; drc03Paid: boolean; attachments: PortalAttachment[] }
): string {
    const reply = input.drc03Paid
        ? `${input.replyText}\nWe have attached our reply along with the DRC-03 copy. Kindly acknowledge the same.`
        : `${input.replyText}\nWe have attached our reply along with the supporting documents. Kindly acknowledge the same.`;
    return [
        'Form GST DRC-06 [See Rule 142(4)]',
        `Reply to the Show Cause Notice    Date: ${new Date().toLocaleDateString('en-GB')}`,
        'ARN: (generated on filing)',
        `1. GSTIN: ${c.gstin}`,
        `2. Name: ${c.legalName}`,
        `3. Details of Show Cause Notice: Reference No. ${c.noticeRef}   Date of issue ${c.noticeDate}`,
        `4. Financial Year: ${c.financialYear}`,
        '5. Reply:',
        reply,
        '6. Documents uploaded:',
        ...input.attachments.map((a, i) => `   ${i + 1}. ${a.name}`),
    ].join('\n');
}

/** DRC-01A Part B: reply to pre-SCN intimation. Rule 142(2A) per the folder's form header. */
export function buildDrc01aPartBForm(
    c: PortalCommon,
    input: { intimationId: string; caseRef: string; replyText: string; drc03Paid: boolean; attachments: PortalAttachment[] }
): string {
    return [
        'GST DRC-01A - Part B',
        'Reply to the communication for payment before issue of Show Cause Notice [See Rule 142(2A)]',
        `No.: (generated)   Date: ${new Date().toLocaleDateString('en-GB')}`,
        `GSTIN: ${c.gstin}   Legal name: ${c.legalName}`,
        `Intimation ID: ${input.intimationId || c.noticeRef}   Case Proceeding Reference: ${input.caseRef || 'NA'}`,
        `Sub.: Submissions in response to liability intimated under Section 73(5)/74(5) for ${c.financialYear}`,
        'Reply:',
        input.replyText,
        input.drc03Paid ? 'Voluntary payment made through DRC-03 is enclosed.' : 'No payment is made against this intimation.',
        'Documents enclosed:',
        ...input.attachments.map((a, i) => `   ${i + 1}. ${a.name}`),
        `Authorised signatory: ${c.signatory}, ${c.designation}`,
    ].join('\n');
}

/** Reply to a notice seeking additional information (the RO_REPLY format in the folder). */
export function buildAdditionalInfoReplyForm(
    c: PortalCommon,
    input: { replyText: string; attachments: PortalAttachment[]; tradeName?: string }
): string {
    return [
        'Reply to notice seeking additional information',
        'ARN: (generated on filing)',
        `1. GSTIN/ID: ${c.gstin}`,
        `2. Legal name: ${c.legalName}`,
        `3. Trade name, if any: ${input.tradeName || c.legalName}`,
        `4. Details of notice: Notice No.: ${c.noticeRef}   Notice date: ${c.noticeDate}`,
        '5. Reply:',
        input.replyText,
        '6. Documents filed:',
        ...input.attachments.map((a, i) => `   ${i + 1}. ${a.name}`),
    ].join('\n');
}

/** Covering letter that goes on top of every upload pack. */
export function buildCoveringLetter(
    c: PortalCommon,
    input: { formName: string; attachments: PortalAttachment[]; officer: string }
): string {
    return [
        `To,`,
        input.officer,
        '',
        `Subject: Submission in ${input.formName} against notice Ref ${c.noticeRef} dated ${c.noticeDate} for ${c.financialYear}`,
        `GSTIN: ${c.gstin}   Legal Name: ${c.legalName}`,
        '',
        'Respected Sir/Madam,',
        `We are submitting our reply to the above notice on the portal. The reply and the supporting documents listed in the enclosed index are attached.`,
        'We request you to kindly consider the submission and acknowledge the same.',
        '',
        'Yours faithfully,',
        `For ${c.legalName}`,
        `${c.signatory}`,
        `${c.designation}`,
        '',
        'Enclosures: as per index of documents.',
    ].join('\n');
}

/** Index of documents for the upload pack: one row per annexure. */
export function buildAnnexureIndex(c: PortalCommon, attachments: PortalAttachment[]): string {
    const head = `INDEX OF DOCUMENTS: ${c.legalName} (${c.gstin}) | Notice ${c.noticeRef} dated ${c.noticeDate}`;
    const rows = attachments.map((a, i) => `${String(i + 1).padStart(2, '0')}  ${a.name}  |  ${a.purpose}${a.required ? '' : '  (if applicable)'}`);
    return [head, 'No.  Document  |  Purpose', ...rows].join('\n');
}

/** Standard attachment lists per form, with the purpose of each. */
export function attachmentsFor(formKey: 'ASMT_11' | 'DRC_06' | 'DRC_01A_PART_B' | 'DRC_01B_PART_B' | 'RO_REPLY' | 'APL_01', opts: {
    financialYears: string[];
    drc03Paid: boolean;
    /** Attach bank statements only when the signatory confirms they are in the pack. */
    bankIncluded?: boolean;
}): PortalAttachment[] {
    const fyList = opts.financialYears.length ? opts.financialYears.join(', ') : 'relevant FY';
    switch (formKey) {
        case 'ASMT_11':
            return [
                { name: 'Annexure-A Reconciliation (GSTR-2A/2B vs GSTR-3B vs books)', purpose: `Invoice-wise reconciliation for ${fyList}`, required: true },
                { name: 'Annexure-B Invoices and bank proof', purpose: 'Supplier invoices and payment evidence', required: true },
                { name: 'Annexure-C GSTR-2B extract', purpose: 'Subsequent reporting by suppliers', required: false },
                { name: 'DRC-03 copy', purpose: 'Payment, if any', required: false },
            ].filter(a => a.required || opts.drc03Paid);
        case 'DRC_06':
            return [
                { name: 'Covering Letter.pdf', purpose: 'Reply in detail', required: true },
                { name: 'Reconciliation and invoices', purpose: 'Evidence for the disputed ITC/tax', required: true },
                { name: 'Bank statements', purpose: 'Proof of payment to suppliers', required: false },
                { name: 'DRC-03 copy', purpose: 'Payment made against the SCN', required: false },
            ].filter(a => a.required || (a.name.startsWith('Bank') && opts.bankIncluded) || (a.name.startsWith('DRC-03') && opts.drc03Paid));
        case 'DRC_01A_PART_B':
            return [
                ...opts.financialYears.map(fy => ({ name: `Electronic Credit Ledger FY ${fy}`, purpose: 'ITC balance for the period', required: true })),
                { name: 'DRC-03 voluntary payment copy', purpose: 'Payment, if any', required: false },
                { name: 'GSTR-3B filing copy', purpose: 'Return filed for the period', required: true },
            ].filter(a => a.required || opts.drc03Paid);
        case 'DRC_01B_PART_B':
            return [
                { name: 'GSTR-1 vs GSTR-3B reconciliation', purpose: 'Shows the excess outward tax and its cause', required: true },
                { name: 'Credit notes and amendments (if any)', purpose: 'Corrections already made in GSTR-1', required: false },
                { name: 'GSTR-1 and GSTR-3B filing copies', purpose: 'Return filed for the period', required: true },
                { name: 'DRC-03 copy', purpose: 'Payment, if any', required: false },
            ].filter(a => a.required || opts.drc03Paid || a.name.startsWith('Credit'));
        case 'RO_REPLY':
            return [
                { name: 'Requested information', purpose: 'Documents asked for in the notice', required: true },
                { name: 'Covering letter', purpose: 'Index and explanation', required: true },
            ];
        case 'APL_01':
            return [
                { name: 'Order appealed against (DRC-07)', purpose: 'Impugned order', required: true },
                { name: 'Pre-deposit challan (DRC-03)', purpose: 'Pre-deposit under S.107(6)', required: true },
                { name: 'Authority letter', purpose: 'Representative authority', required: true },
                { name: 'Reconciliation and documents', purpose: 'Grounds of appeal', required: true },
            ];
    }
}

/** Notification 22/2024-CT Annexure A: year-wise demand, split into S.16(5) and S.16(6) portions. */
export interface RectificationRow {
    fy: string;
    portion: '16(5)' | '16(6)';
    igst: number;
    cgst: number;
    sgst: number;
    cess: number;
    interest: number;
    penalty: number;
}

export function buildNotif22AnnexureA(c: PortalCommon & { orderRef: string; orderDate: string }, rows: RectificationRow[]): string {
    const lines: string[] = [
        'Annexure A: Proforma for special rectification of order (Notification No. 22/2024-CT, s.148)',
        `1. GSTIN: ${c.gstin}   Legal name: ${c.legalName}`,
        `   Order reference: ${c.orderRef}   Order date: ${c.orderDate}`,
        '2. Demand confirmed in the order (Rs.)',
        'FY | IGST | CGST | SGST | Cess | Total tax | Interest | Penalty',
    ];
    const totals = (rs: RectificationRow[]) => rs.reduce((t, r) => ({
        igst: t.igst + r.igst, cgst: t.cgst + r.cgst, sgst: t.sgst + r.sgst, cess: t.cess + r.cess,
        interest: t.interest + r.interest, penalty: t.penalty + r.penalty,
    }), { igst: 0, cgst: 0, sgst: 0, cess: 0, interest: 0, penalty: 0 });
    const line = (fy: string, r: { igst: number; cgst: number; sgst: number; cess: number; interest: number; penalty: number }) => {
        const tax = r.igst + r.cgst + r.sgst + r.cess;
        return `${fy} | ${money(r.igst)} | ${money(r.cgst)} | ${money(r.sgst)} | ${money(r.cess)} | ${money(tax)} | ${money(r.interest)} | ${money(r.penalty)}`;
    };
    const all = totals(rows);
    lines.push(line('Total', all));

    const s165 = rows.filter(r => r.portion === '16(5)');
    const s166 = rows.filter(r => r.portion === '16(6)');
    lines.push('3(a) Portion eligible under S.16(5):');
    s165.forEach(r => lines.push(line(r.fy, r)));
    lines.push(`   Subtotal: ${s165.length ? line('Total', totals(s165)) : 'NIL'}`);
    lines.push('3(b) Portion eligible under S.16(6):');
    s166.forEach(r => lines.push(line(r.fy, r)));
    lines.push(`   Subtotal: ${s166.length ? line('Total', totals(s166)) : 'NIL'}`);
    lines.push('4. Declaration: no appeal under s.107 or s.112 is pending against the order.');
    lines.push(`5. Verification: ${c.signatory}, ${c.designation}`);
    return lines.join('\n');
}

/** One row of the APL-01 "amount under dispute" table, per head. */
export interface Apl01AmountRow {
    head: 'Central tax' | 'State/UT tax' | 'Integrated tax' | 'Cess';
    tax: number;
    interest: number;
    penalty: number;
    fees: number;
    others: number;
}

export interface Apl01Input {
    authorisedRep?: string;
    address?: string;
    communicationDate: string;
    periodOfDispute?: string;
    briefIssue: string;
    amountRows: Apl01AmountRow[];
    wishToBeHeard: boolean;
    preDepositRef?: string;
    preDepositAmount?: number;
}

/** GST APL-01 in the field order of the folder's filed appeals (items 1 to 14). */
export function buildApl01Form(c: PortalCommon & { orderRef: string; orderDate: string; officer?: string }, a: Apl01Input): string {
    // c.officer is the officer who passed the order (item 6).
    const sum = (f: keyof Omit<Apl01AmountRow, 'head'>) => a.amountRows.reduce((t, r) => t + r[f], 0);
    const rows = a.amountRows.length
        ? a.amountRows.map(r => `   ${r.head}: tax ${money(r.tax)} | interest ${money(r.interest)} | penalty ${money(r.penalty)} | fees ${money(r.fees)} | others ${money(r.others)}`)
        : ['   NOT ENTERED'];
    const total = sum('tax') + sum('interest') + sum('penalty') + sum('fees') + sum('others');
    return [
        'FORM GST APL-01 [Rule 108 of CGST Rules, 2017] - APPEAL TO APPELLATE AUTHORITY',
        `1. GSTIN: ${c.gstin}`,
        `2. Legal name of the appellant: ${c.legalName}`,
        `3. Authorised signatory: ${c.signatory}, ${c.designation}`,
        `4. Address: ${a.address || 'NOT ENTERED'}`,
        `5. Order no. and date: ${c.orderRef} dated ${c.orderDate}`,
        `6. Designation and address of officer passing the order: ${c.officer || 'NOT ENTERED'}`,
        `7. Date of communication of the order appealed against: ${a.communicationDate || 'NOT ENTERED'}`,
        `8. Name of the authorised representative: ${a.authorisedRep || 'NOT ENTERED'}`,
        `9. Details of the case under dispute: ${a.briefIssue}`,
        `   Period of dispute: ${a.periodOfDispute || 'NA'}`,
        '   Amount under dispute (Rs.):',
        ...rows,
        `   Total under dispute: ${money(total)}`,
        '10. Whether the appellant wishes to be heard in person: ' + (a.wishToBeHeard ? 'Yes' : 'No'),
        '11. Statement of facts: Enclosed separately',
        '12. Grounds of appeal: Enclosed separately',
        '13. Prayer: Enclosed separately',
        '14. Pre-deposit: ' + (a.preDepositRef ? `challan ${a.preDepositRef}` : 'NOT ENTERED') + (a.preDepositAmount !== undefined ? `, amount Rs. ${money(a.preDepositAmount)}` : ''),
    ].join('\n');
}

/** DRC-01B Part B: reply to a Rule 88C intimation (GSTR-1 exceeds GSTR-3B). Same portal shape as DRC-01A Part B. */
export function buildDrc01bPartBForm(
    c: PortalCommon,
    input: { intimationId: string; caseRef: string; replyText: string; drc03Paid: boolean; attachments: PortalAttachment[] }
): string {
    return [
        'GST DRC-01B - Part B',
        'Reply to the intimation of excess tax reported in GSTR-1 over GSTR-3B [See Rule 88C]',
        `Date: ${new Date().toLocaleDateString('en-GB')}`,
        `GSTIN: ${c.gstin}   Legal name: ${c.legalName}`,
        `Intimation ID: ${input.intimationId || c.noticeRef}   Case Proceeding Reference: ${input.caseRef || 'NA'}`,
        `Sub.: Reply to intimation for ${c.financialYear}`,
        'Reply:',
        input.replyText,
        input.drc03Paid ? 'Payment made through DRC-03 is enclosed.' : 'No payment is made against this intimation.',
        'Documents enclosed:',
        ...input.attachments.map((a, i) => `   ${i + 1}. ${a.name}`),
        `Authorised signatory: ${c.signatory}, ${c.designation}`,
    ].join('\n');
}
