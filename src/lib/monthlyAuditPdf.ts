/**
 * Suite 08: Monthly Audit Executive Client PDF Generator
 * 
 * Generates an executive, audit-grade corporate PDF report for CA internal & statutory audit clients.
 * Designed with Big-4 luxury corporate typography, dual-tier architectural mastheads,
 * institutional metric tiles, structured section banners, zero-overlap financial matrices,
 * and formal CA verification certificate with dual maker-checker seals.
 */

import { jsPDF } from 'jspdf';
import type { MonthlyAuditExportBundle } from './monthlyAuditExcel';
import { loadInterFonts } from './monthlyAuditFont';
import type {
    MonthlyAuditHeader,
    VouchingScopeRegister,
    AuditObservationItem,
    AuditPendingPointItem,
    FullAuditVerificationSnapshot,
    ProfitabilityStatement,
    StandardChecklistItem,
    TdsSectionWorkingRow,
    TdsMatrixTotals,
    AuditExcelAttachment
} from './monthlyAuditEngine';
import {
    DEFAULT_PROFITABILITY_STATEMENT,
    STANDARD_CHECKLIST_MASTER,
    createDefaultTdsSectionMatrix,
    calculateTdsMatrixTotals
} from './monthlyAuditEngine';
import { CHECK_DEFS, type CheckId } from '../components/monthly-audit/checkDefs';
import { buildGlanceCards, cruxLine, formatAsOnDate, openHighQueryCount, REPORT_STATUS_LABEL, type CheckStatusExtras } from './monthlyAuditCrux';
import { expenseQueryKey, type ExpenseIssue } from './expenseAnalysis';

export interface MonthlyAuditPdfOptions {
    customFileName?: string;
    autoDownload?: boolean;
    /** Page-held check inputs (voucher samples, TDS matrix, cash scan) for the glance cards. Required: pass {} only when the page has none */
    checkExtras: CheckStatusExtras;
}

/** A4 portrait report pages: 14 mm margins, 3-column glance grid */
export const REPORT_LAYOUT = {
    margin: 39.69,
    /** Text width inside a glance card */
    cardTextW: 150,
    /** Width of the "What" (crux) text in the detail table */
    cruxColW: 240
};

const REPORT_COLORS = {
    navy: [15, 23, 42],
    slate: [71, 85, 105],
    muted: [100, 116, 139],
    line: [226, 232, 240],
    surface: [248, 250, 252],
    green: [5, 150, 105],
    amber: [217, 119, 6],
    red: [220, 38, 38]
} as const;

export interface MonthlyAuditPdfResult {
    doc: jsPDF;
    fileName: string;
    blob: Blob;
    base64: string;
}

// ─── Formatters & Palette ───────────────────────────────────────────────────

function formatInr(val: number | string | undefined | null): string {
    if (val === undefined || val === null || val === '') return 'Rs. 0.00';
    const num = typeof val === 'string' ? parseFloat(val) : val;
    if (isNaN(num)) return 'Rs. 0.00';
    return `Rs. ${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatInrShort(val: number | string | undefined | null): string {
    if (val === undefined || val === null || val === '') return 'Rs. 0';
    const num = typeof val === 'string' ? parseFloat(val) : val;
    if (isNaN(num)) return 'Rs. 0';
    return `Rs. ${num.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function sanitizeText(str: string | undefined | null): string {
    if (!str) return '';
    return str.replace(/₹/g, 'Rs. ').replace(/[^\x20-\x7E\n\r\t]/g, ' ');
}

function truncateStr(str: string | undefined | null, maxLen: number): string {
    if (!str) return '-';
    const clean = sanitizeText(str).trim();
    if (clean.length <= maxLen) return clean;
    return clean.substring(0, maxLen - 2) + '..';
}

/** Report text in the PDF's character set: ₹ becomes "Rs.", the ellipsis becomes "..." */
function pdfText(str: string | undefined | null): string {
    return sanitizeText(String(str ?? '').replace(/…/g, '...')).replace(/ {2,}/g, ' ');
}

const PALETTE = {
    PRIMARY_NAVY: [15, 23, 42] as [number, number, number],       // Slate 900 (Oxford Navy)
    NAVY_SLATE: [30, 41, 59] as [number, number, number],         // Slate 800
    NAVY_HEADER: [24, 37, 65] as [number, number, number],        // Deep Executive Blue
    ROYAL_INDIGO: [67, 56, 202] as [number, number, number],      // Indigo 700
    INDIGO_LIGHT: [238, 242, 255] as [number, number, number],    // Indigo 50
    EMERALD_GREEN: [16, 185, 129] as [number, number, number],    // Emerald 500
    EMERALD_LIGHT: [236, 253, 245] as [number, number, number],   // Emerald 50
    EMERALD_DARK: [6, 95, 70] as [number, number, number],        // Emerald 800
    AMBER_GOLD: [217, 119, 6] as [number, number, number],        // Amber 600
    AMBER_LIGHT: [254, 243, 199] as [number, number, number],     // Amber 100
    AMBER_DARK: [146, 64, 14] as [number, number, number],        // Amber 800
    ROSE_RED: [225, 29, 72] as [number, number, number],          // Rose 600
    ROSE_LIGHT: [255, 228, 230] as [number, number, number],      // Rose 100
    ROSE_DARK: [159, 18, 57] as [number, number, number],         // Rose 800
    BORDER_LIGHT: [226, 232, 240] as [number, number, number],    // Slate 200
    BORDER_STRONG: [203, 213, 225] as [number, number, number],   // Slate 300
    CARD_BG: [248, 250, 252] as [number, number, number],         // Slate 50
    CARD_BG_ALT: [241, 245, 249] as [number, number, number],     // Slate 100
    TEXT_MUTED: [100, 116, 139] as [number, number, number],      // Slate 500
    TEXT_DARK: [15, 23, 42] as [number, number, number],          // Slate 900
    WHITE: [255, 255, 255] as [number, number, number],
    ACCENT_GOLD: [212, 175, 55] as [number, number, number],      // Imperial Gold
    GOLD_LIGHT: [254, 251, 235] as [number, number, number]       // Ultra Light Gold
};

// ─── Master Generator ────────────────────────────────────────────────────────

export function generateMonthlyAuditPdf(
    bundle: MonthlyAuditExportBundle,
    options: MonthlyAuditPdfOptions
): MonthlyAuditPdfResult {
    return buildMonthlyAuditPdf(bundle, options, null);
}

/** Async entry: loads Inter (falls back to Helvetica when the font files are unavailable). */
export async function generateMonthlyAuditPdfAsync(
    bundle: MonthlyAuditExportBundle,
    options: MonthlyAuditPdfOptions
): Promise<MonthlyAuditPdfResult> {
    return buildMonthlyAuditPdf(bundle, options, await loadInterFonts());
}

function buildMonthlyAuditPdf(
    bundle: MonthlyAuditExportBundle,
    options: MonthlyAuditPdfOptions,
    fonts: { regular: string; bold: string } | null
): MonthlyAuditPdfResult {
    const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'pt',
        format: 'a4'
    });

    if (fonts) {
        try {
            doc.addFileToVFS('Inter-Regular.ttf', fonts.regular);
            doc.addFont('Inter-Regular.ttf', 'Inter', 'normal');
            doc.addFileToVFS('Inter-Bold.ttf', fonts.bold);
            doc.addFont('Inter-Bold.ttf', 'Inter', 'bold');
            // Existing drawing code asks for 'helvetica'; route it to Inter.
            const setFont = doc.setFont.bind(doc);
            doc.setFont = ((name: string, style?: string) =>
                setFont(name === 'helvetica' ? 'Inter' : name, style)) as typeof doc.setFont;
        } catch {
            // Bad font data: keep the default Helvetica so the PDF still builds.
        }
    }

    const pageW = doc.internal.pageSize.getWidth();   // 595.28 pt
    const pageH = doc.internal.pageSize.getHeight();  // 841.89 pt
    const marginX = 36;                               // 0.5 inch margins
    const contentW = pageW - marginX * 2;             // 523.28 pt
    const printableBottom = pageH - 36;               // 805.89 pt

    const header = bundle.header;
    const profit = bundle.profitability || DEFAULT_PROFITABILITY_STATEMENT;

    // Safe Verification Section Accessors with Nullable Defensive Defaults
    const vSales = bundle.verification?.sales || {
        booksTurnover: 0,
        r1Turnover: 0,
        gstr3bTurnover: 0,
        taxBooks: 0,
        taxR1: 0,
        tax3b: 0,
        turnoverDifference: 0,
        taxDifference: 0,
        isDrc01bTriggered: false
    };

    const vPurchase = bundle.verification?.purchase || {
        booksTax: 0,
        twoBTax: 0,
        tax3b: 0,
        eligibleItcClaimable: 0,
        isDrc01cTriggered: false,
        sec16_4_RiskCount: 0,
        sec17_5_BlockedItcAmount: 0
    };

    const vCash = bundle.verification?.cashCompliance || {
        cashDaybookTotal: 0,
        singleDayPaymentsOver10kCount: 0,
        singleDayPaymentsOver10kAmount: 0,
        negativeCashDaysCount: 0,
        closingProvisionsDone: false
    };

    const vLabor = bundle.verification?.labor || {
        grossWages: 0,
        pfEmployeesDeduction: 0,
        pfEmployersContribution: 0,
        isPfDelayedSec36_1_va: false,
        permanentDisallowanceExposure: 0
    };

    const vBank = bundle.verification?.bankLoans || { facilities: [] };
    const vRoc = bundle.verification?.rocLoans || { loans: [] };

    // Firm Titles & Credentials
    const hasCustomFirm = !!(header.firmName && header.firmName.trim() && !header.firmName.includes('Vaswani'));
    const rawFirmTitle = hasCustomFirm ? header.firmName.trim() : '';
    const mainFirmTitle = rawFirmTitle 
        ? rawFirmTitle.split(',')[0].trim().toUpperCase() 
        : 'AUDIT & ASSURANCE SERVICES PRACTICE';
    const firmSubTitle = rawFirmTitle && rawFirmTitle.includes(',')
        ? rawFirmTitle.split(',').slice(1).join(',').trim().toUpperCase()
        : 'INDEPENDENT AUDIT WORKING PAPER & STATUTORY COMPLIANCE REVIEW';

    // Dignified Client & Partner Name Resolution
    const clientLegalName = (header.clientName && header.clientName !== 'Client Entity' && header.clientName !== 'CLIENT' && header.clientName !== 'Selected Client')
        ? header.clientName.trim()
        : 'M/S CLIENT ENTITY';

    // Internal ids (audit_cli_…) are stored in the GSTIN field for clients without a GSTIN; never print them
    const clientGstin = (header.clientGstin && header.clientGstin !== 'Unspecified GSTIN' && !header.clientGstin.startsWith('audit_cli_'))
        ? header.clientGstin.trim()
        : 'Not recorded';

    const partnerSigner = (header.reviewedBy && header.reviewedBy !== 'admin' && !header.reviewedBy.includes('Vaswani'))
        ? header.reviewedBy.trim()
        : (header.auditorName && header.auditorName !== 'admin' && !header.auditorName.includes('Vaswani')
            ? header.auditorName.trim()
            : 'Not recorded');

    const articleAssistant = (header.preparedBy && header.preparedBy !== 'admin' && !header.preparedBy.includes('Vaswani'))
        ? header.preparedBy.trim()
        : 'Not recorded';

    const periodLabel = header.periodMode === 'multiple'
        ? `Period: ${header.selectedMonths?.join(', ') || header.month} | FY ${header.fy}`
        : `Month of ${header.month} | FY ${header.fy}`;

    const cleanRef = (header.engagementRef && !header.engagementRef.startsWith('VAS/') && !header.engagementRef.includes('143892'))
        ? header.engagementRef.trim()
        : `AUD/${header.fy}/${(header.month || 'M')}`;

    // ─── TDS Matrix Extraction & Normalization ─────────────────────────────────
    const rawTdsRows = (bundle.verification as any)?.tdsWorking?.sections
        || (bundle.verification?.journal as any)?.tdsSectionMatrix
        || createDefaultTdsSectionMatrix();

    // Map rows preserving both original property names and display property names
    const normalizedTdsRows: (TdsSectionWorkingRow & {
        sectionCode: string;
        applicableRate: string;
        booksGrossAmount: number;
        booksTdsAmount: number;
        actualLiableAmount: number;
        actualTdsAmount: number;
        returnGrossAmount: number;
        returnTdsAmount: number;
        bookingPendingAmount: number;
        tdsPayableAmount: number;
    })[] = rawTdsRows.map(r => {
        const secCode = (r as any).sectionCode || ((r as any).section ? ((r as any).section.startsWith('Sec') ? (r as any).section : `Sec ${(r as any).section}`) : 'Sec 194');
        const rateLabel = (r as any).applicableRate || ((r as any).rate ? `${(r as any).rate}%` : '2%');
        const nature = (r as any).natureOfPayment || 'Contractual / Service Payment';
        const booksGross = Number((r as any).booksGrossAmount ?? (r as any).booksTaxable ?? 0);
        const booksTds = Number((r as any).booksTdsAmount ?? (r as any).booksTds ?? 0);
        const actualGross = Number((r as any).actualLiableAmount ?? (r as any).actualTaxable ?? 0);
        const actualTds = Number((r as any).actualTdsAmount ?? (r as any).actualTds ?? 0);
        const returnGross = Number((r as any).returnGrossAmount ?? (r as any).returnTaxable ?? 0);
        const returnTds = Number((r as any).returnTdsAmount ?? (r as any).returnTds ?? 0);
        const pendingBooking = Number((r as any).bookingPendingAmount ?? Math.max(0, actualGross - booksGross));
        const tdsPayable = Number((r as any).tdsPayableAmount ?? Math.max(0, actualTds - returnTds));

        return {
            id: r.id || secCode,
            section: (r as any).section || secCode.replace('Sec ', ''),
            sectionCode: secCode,
            natureOfPayment: nature,
            rate: (r as any).rate || parseFloat(rateLabel) || 2,
            applicableRate: rateLabel,
            booksTaxable: booksGross,
            booksTds: booksTds,
            booksGrossAmount: booksGross,
            booksTdsAmount: booksTds,
            actualTaxable: actualGross,
            actualTds: actualTds,
            actualLiableAmount: actualGross,
            actualTdsAmount: actualTds,
            returnTaxable: returnGross,
            returnTds: returnTds,
            returnGrossAmount: returnGross,
            returnTdsAmount: returnTds,
            bookingPendingAmount: pendingBooking,
            tdsPayableAmount: tdsPayable,
            remarks: (r as any).remarks || ''
        };
    });

    const tdsTotals = calculateTdsMatrixTotals(normalizedTdsRows);

    // ─── Financial Exposure & Health Computation ──────────────────────────────
    const salesTaxDiff = vSales.taxDifference || 0;
    const cashDisallowed = vCash.singleDayPaymentsOver10kAmount || 0;
    const tdsPayableAmount = tdsTotals.totalTdsPayable || 0;
    const totalIdentifiedExposure = salesTaxDiff + cashDisallowed + tdsPayableAmount;
    const openHighCount = openHighQueryCount(bundle.verification);
    const isReleased = header.auditStatus === 'RELEASED';
    const isCleanAudit = totalIdentifiedExposure === 0 && !vSales.isDrc01bTriggered && openHighCount === 0;
    // The opinion is stated only on a released report
    const opinionText = !isReleased
        ? 'Opinion withheld: report not yet released'
        : openHighCount > 0
            ? `Opinion qualified: ${openHighCount} High ${openHighCount === 1 ? 'query' : 'queries'} open`
            : 'UNQUALIFIED WITH EMPHASIS OF STATUTORY VARIANCES';

    // Excel Attachment metadata if present in Journal
    const excelAttachment: AuditExcelAttachment | undefined = (bundle.verification?.journal as any)?.excelAttachment;

    // ─── Vector Badge Helper ──────────────────────────────────────────────────

    function drawBadge(
        x: number,
        y: number,
        w: number,
        h: number,
        text: string,
        variant: 'green' | 'amber' | 'rose' | 'indigo' | 'gray' | 'gold'
    ) {
        let bg = PALETTE.CARD_BG;
        let border = PALETTE.BORDER_LIGHT;
        let textCol = PALETTE.TEXT_DARK;

        if (variant === 'green') {
            bg = PALETTE.EMERALD_LIGHT;
            border = [167, 243, 208];
            textCol = PALETTE.EMERALD_DARK;
        } else if (variant === 'amber') {
            bg = PALETTE.AMBER_LIGHT;
            border = [253, 230, 138];
            textCol = PALETTE.AMBER_DARK;
        } else if (variant === 'rose') {
            bg = PALETTE.ROSE_LIGHT;
            border = [254, 205, 211];
            textCol = PALETTE.ROSE_DARK;
        } else if (variant === 'indigo') {
            bg = PALETTE.INDIGO_LIGHT;
            border = [199, 210, 254];
            textCol = PALETTE.ROYAL_INDIGO;
        } else if (variant === 'gold') {
            bg = PALETTE.GOLD_LIGHT;
            border = [245, 218, 138];
            textCol = [138, 98, 12];
        }

        doc.setFillColor(bg[0], bg[1], bg[2]);
        doc.roundedRect(x, y, w, h, 2, 2, 'F');
        doc.setDrawColor(border[0], border[1], border[2]);
        doc.setLineWidth(0.5);
        doc.roundedRect(x, y, w, h, 2, 2, 'S');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(textCol[0], textCol[1], textCol[2]);
        doc.text(text, x + w / 2, y + h / 2 + 2.3, { align: 'center' });
    }

    function fitText(text: string | undefined | null, maxW: number): string {
        if (!text) return '-';
        const clean = sanitizeText(text).trim();
        if (doc.getTextWidth(clean) <= maxW) return clean;
        let t = clean;
        while (t.length > 0 && doc.getTextWidth(t + '..') > maxW) {
            t = t.slice(0, -1);
        }
        return t ? t + '..' : '-';
    }

    // ─── Advanced Corporate Running Header (Pages 2+) ─────────────────────────

    function drawRunningHeader(pageNumber: number) {
        if (pageNumber === 1) return;

        const barH = 22;
        // Deep Oxford Navy Bar
        doc.setFillColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
        doc.rect(marginX, 10, contentW, barH, 'F');

        // Imperial Gold Accent Top Rule
        doc.setFillColor(PALETTE.ACCENT_GOLD[0], PALETTE.ACCENT_GOLD[1], PALETTE.ACCENT_GOLD[2]);
        doc.rect(marginX, 10, contentW, 1.5, 'F');

        // Left Side: Client Legal Name + Audit Working Paper
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(255, 255, 255);
        const displayClient = truncateStr(clientLegalName.toUpperCase(), 45);
        doc.text(displayClient, marginX + 8, 24);

        const clientTextW = doc.getTextWidth(displayClient);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.8);
        doc.setTextColor(PALETTE.ACCENT_GOLD[0], PALETTE.ACCENT_GOLD[1], PALETTE.ACCENT_GOLD[2]);
        doc.text(' | AUDIT WORKING PAPER', marginX + 8 + clientTextW + 4, 24);

        // Right Side: Period & Ref Pill (Right-aligned, strictly separated from left)
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(255, 255, 255);
        doc.text(`${periodLabel}`, pageW - marginX - 8, 24, { align: 'right' });

        // Hairline Divider below Header
        doc.setDrawColor(PALETTE.BORDER_STRONG[0], PALETTE.BORDER_STRONG[1], PALETTE.BORDER_STRONG[2]);
        doc.setLineWidth(0.5);
        doc.line(marginX, 32, pageW - marginX, 32);
    }

    let curY = 10;

    function ensureSpace(neededH: number, onPageBreak?: () => void): boolean {
        if (curY + neededH > printableBottom) {
            doc.addPage();
            drawRunningHeader(doc.getNumberOfPages());
            curY = 40;
            if (onPageBreak) {
                onPageBreak();
            }
            return true;
        }
        return false;
    }

    // ─── Advanced Corporate Section Banner ───────────────────────────────────

    function drawSectionBanner(
        secCode: string,
        title: string,
        standardRef: string = 'AUDIT SECTION',
        neededExtra: number = 22
    ) {
        const bannerH = 17;
        ensureSpace(bannerH + neededExtra);

        // 1. Sleek Card Container
        doc.setFillColor(PALETTE.CARD_BG_ALT[0], PALETTE.CARD_BG_ALT[1], PALETTE.CARD_BG_ALT[2]);
        doc.roundedRect(marginX, curY, contentW, bannerH, 2, 2, 'F');
        doc.setDrawColor(PALETTE.BORDER_LIGHT[0], PALETTE.BORDER_LIGHT[1], PALETTE.BORDER_LIGHT[2]);
        doc.setLineWidth(0.5);
        doc.roundedRect(marginX, curY, contentW, bannerH, 2, 2, 'S');

        // 2. Solid Navy Number Badge
        const badgeW = 28;
        doc.setFillColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
        doc.roundedRect(marginX + 2, curY + 2, badgeW, bannerH - 4, 1.5, 1.5, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(255, 255, 255);
        doc.text(secCode, marginX + 2 + badgeW / 2, curY + 11, { align: 'center' });

        // 3. Section Title
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
        doc.text(title, marginX + badgeW + 8, curY + 11.5);

        // 4. Right: Standard Tag
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text(`[ ${standardRef} ]`, pageW - marginX - 6, curY + 11.5, { align: 'right' });

        curY += bannerH + 5;
    }

    // =========================================================================
    // REPORT PAGES: Cover, Checks at a glance, Detail, Review trail, Appendix
    // =========================================================================

    const M = REPORT_LAYOUT.margin;
    const W = pageW - M * 2;
    const TOP = 52;                 // first content line below the header
    const BOTTOM = pageH - 40;      // last content line above the footer
    const statusLabel = REPORT_STATUS_LABEL[header.auditStatus] || 'Draft';
    const verification = bundle.verification || ({} as FullAuditVerificationSnapshot);
    const cards = buildGlanceCards(verification, options.checkExtras);
    const titleOf = (id: CheckId) => CHECK_DEFS.find(d => d.id === id)?.title || id;
    // Legacy sections print a claim only when the check has data; otherwise they say so
    const isNotStarted = (id: CheckId) => cards.find(c => c.checkId === id)?.rag === 'Not started';
    const NOT_YET = 'Not yet verified';
    const amountOr = (n: number | undefined | null) => (n && n > 0 ? formatInr(n) : NOT_YET);

    // Open queries (3.12 and 3.13), High first then by amount
    const cc = verification.cashCompliance;
    const cleared = cc?.queryCleared || {};
    const remarks = cc?.queryRemarks || {};
    const SEV_RANK = { High: 0, Medium: 1, Low: 2 } as const;
    const openFor = (checkId: CheckId, issues: ExpenseIssue[] | undefined, prefix: 'expense' | 'income') =>
        (issues || [])
            .map(issue => ({ checkId, issue, key: expenseQueryKey(issue, prefix) }))
            .filter(q => !cleared[q.key])
            .sort((a, b) => SEV_RANK[a.issue.severity] - SEV_RANK[b.issue.severity] || b.issue.amount - a.issue.amount);
    const anyQueryRaised = (cc?.expenseAnalysis?.issues?.length || 0) + (cc?.incomeAnalysis?.issues?.length || 0) > 0;
    const openQueries = [
        ...openFor('expenses', cc?.expenseAnalysis?.issues, 'expense'),
        ...openFor('incomes', cc?.incomeAnalysis?.issues, 'income')
    ];

    type Rgb = readonly [number, number, number];
    const setText = (c: Rgb) => doc.setTextColor(c[0], c[1], c[2]);
    const setFill = (c: Rgb) => doc.setFillColor(c[0], c[1], c[2]);
    const setDraw = (c: Rgb) => doc.setDrawColor(c[0], c[1], c[2]);
    const ragColor = (rag: string): Rgb => rag === 'Clear' ? REPORT_COLORS.green : rag === 'Open High' ? REPORT_COLORS.red : rag === 'Not started' ? REPORT_COLORS.muted : REPORT_COLORS.amber;
    const sevColor = (s: string): Rgb => s === 'High' ? REPORT_COLORS.red : REPORT_COLORS.amber;
    const fmtDate = (ts?: number) => (ts ? new Date(ts).toLocaleDateString('en-GB') : '');

    /** Up to two lines that fit maxW: steps the size down a little, then clips the second line */
    function twoLines(text: string, maxW: number, size: number): string[] {
        const clean = pdfText(text);
        for (const s of [size, size - 0.5, size - 1]) {
            doc.setFontSize(s);
            const lines: string[] = doc.splitTextToSize(clean, maxW);
            if (lines.length <= 2) return lines;
        }
        const lines: string[] = doc.splitTextToSize(clean, maxW);
        return [lines[0], fitText(lines.slice(1).join(' '), maxW)];
    }

    function drawReportHeader() {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        setText(REPORT_COLORS.navy);
        doc.text(fitText(clientLegalName, W * 0.6), M, 26);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        setText(REPORT_COLORS.muted);
        doc.text(`Monthly Audit Report | ${pdfText(periodLabel)}`, pageW - M, 26, { align: 'right' });
        setDraw(REPORT_COLORS.line);
        doc.setLineWidth(0.5);
        doc.line(M, 32, pageW - M, 32);
    }

    let y = TOP;
    function newReportPage() {
        doc.addPage();
        drawReportHeader();
        y = TOP;
    }
    function needSpace(h: number, onBreak?: () => void) {
        if (y + h > BOTTOM) {
            newReportPage();
            onBreak?.();
        }
    }
    function pageTitle(title: string, sub: string) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(15);
        setText(REPORT_COLORS.navy);
        doc.text(title, M, y + 12);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        setText(REPORT_COLORS.muted);
        doc.text(sub, M, y + 25);
        y += 38;
    }
    function pill(x: number, py: number, text: string, color: Rgb, align: 'left' | 'right' = 'left') {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        const w = doc.getTextWidth(text) + 12;
        const px = align === 'right' ? x - w : x;
        setFill(color);
        doc.roundedRect(px, py, w, 12, 6, 6, 'F');
        doc.setTextColor(255, 255, 255);
        doc.text(text, px + 6, py + 8.4);
    }
    function subHeading(text: string) {
        needSpace(22);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        setText(REPORT_COLORS.navy);
        doc.text(text, M, y + 10);
        y += 18;
    }
    function paragraph(text: string) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        const lines: string[] = doc.splitTextToSize(pdfText(text), W - 8);
        lines.forEach(line => {
            needSpace(11);
            setText(REPORT_COLORS.slate);
            doc.text(line, M + 4, y + 8);
            y += 11;
        });
        y += 4;
    }

    // ─── Page 1: Cover ───────────────────────────────────────────────────────
    function drawCoverPage() {
        drawReportHeader();
        y = 80;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        setText(REPORT_COLORS.muted);
        doc.text(pdfText(mainFirmTitle), M, y);
        doc.setFontSize(24);
        setText(REPORT_COLORS.navy);
        doc.text('Monthly Audit Report', M, y + 32);
        y += 62;

        doc.setFontSize(14);
        const nameLines: string[] = doc.splitTextToSize(pdfText(clientLegalName), W).slice(0, 2);
        doc.text(nameLines, M, y);
        y += nameLines.length * 17;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        setText(REPORT_COLORS.slate);
        doc.text(`GSTIN: ${clientGstin}`, M, y);
        doc.text(pdfText(periodLabel), M, y + 13);
        doc.text(`Prepared: ${fmtDate(header.preparedAt) || '-'}`, M, y + 26);
        y += 37;
        pill(M, y, statusLabel, statusLabel === 'Released' ? REPORT_COLORS.green : statusLabel === 'Sent back' ? REPORT_COLORS.amber : REPORT_COLORS.navy);
        y += 32;

        // Summary counts
        const clear = cards.filter(c => c.rag === 'Clear').length;
        const notStarted = cards.filter(c => c.rag === 'Not started').length;
        const counts: { label: string; value: number; color: Rgb }[] = [
            { label: 'Checks clear', value: clear, color: REPORT_COLORS.green },
            { label: 'Need attention', value: cards.filter(c => c.rag === 'Needs attention' || c.rag === 'Open High').length, color: REPORT_COLORS.amber },
            { label: 'Not started', value: notStarted, color: REPORT_COLORS.muted },
            { label: 'Open High', value: openHighQueryCount(verification), color: REPORT_COLORS.red }
        ];
        const gap = 8;
        const tileW = (W - gap * 3) / 4;
        counts.forEach((c, i) => {
            const x = M + i * (tileW + gap);
            setFill(REPORT_COLORS.surface);
            doc.roundedRect(x, y, tileW, 52, 3, 3, 'F');
            setFill(c.color);
            doc.rect(x, y, 3, 52, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(20);
            setText(c.value > 0 || c.label === 'Checks clear' ? c.color : REPORT_COLORS.muted);
            doc.text(String(c.value), x + 12, y + 26);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8);
            setText(REPORT_COLORS.slate);
            doc.text(c.label, x + 12, y + 42);
        });
        y += 76;

        // Sign-off block: a step shows only once it is done and the stored name exists
        const st = header.auditStatus;
        const steps = [
            { step: 'Prepared by', done: !!header.preparedAt && ['SUBMITTED_FOR_REVIEW', 'APPROVED', 'RELEASED'].includes(st), name: header.preparedBy, at: header.preparedAt },
            { step: 'Reviewed by', done: !!header.reviewedAt && ['APPROVED', 'RELEASED'].includes(st), name: header.reviewedBy, at: header.reviewedAt },
            { step: 'Released by', done: !!header.releasedAt && st === 'RELEASED', name: header.releasedBy, at: header.releasedAt }
        ].map(s => ({ ...s, done: s.done && !!(s.name || '').trim() }));
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        setText(REPORT_COLORS.navy);
        doc.text('Sign-off', M, y);
        y += 10;
        const colX = [M + 8, M + 120, M + W - 8];
        steps.forEach(s => {
            setDraw(REPORT_COLORS.line);
            doc.setLineWidth(0.5);
            doc.line(M, y, M + W, y);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8.5);
            setText(REPORT_COLORS.muted);
            doc.text(s.step, colX[0], y + 17);
            doc.setFont('helvetica', 'bold');
            setText(REPORT_COLORS.navy);
            doc.text(s.done ? fitText(s.name, 260) : '', colX[1], y + 17);
            doc.setFont('helvetica', 'normal');
            setText(REPORT_COLORS.slate);
            doc.text(s.done ? fmtDate(s.at) : '', colX[2], y + 17, { align: 'right' });
            y += 26;
        });
        doc.line(M, y, M + W, y);
    }

    // ─── Page 2: Checks at a glance ──────────────────────────────────────────
    function drawGlancePage() {
        newReportPage();
        pageTitle('Checks at a glance', 'All 15 verification checks. Green: clear. Amber: needs attention. Red: open High query. Grey: not started.');
        const gap = 8;
        const cardW = (W - gap * 2) / 3;
        const cardH = 104;
        cards.forEach((c, i) => {
            const x = M + (i % 3) * (cardW + gap);
            const cy = y + Math.floor(i / 3) * (cardH + gap);
            const color = ragColor(c.rag);
            setFill(REPORT_COLORS.surface);
            doc.roundedRect(x, cy, cardW, cardH, 3, 3, 'F');
            setFill(color);
            doc.rect(x, cy, cardW, 2.5, 'F');

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8);
            setText(REPORT_COLORS.navy);
            doc.text(fitText(c.title, REPORT_LAYOUT.cardTextW), x + 8, cy + 17);
            pill(x + 8, cy + 25, c.rag, color);

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(12);
            setText(c.keyFigure ? REPORT_COLORS.navy : REPORT_COLORS.muted);
            doc.text(c.keyFigure ? formatInrShort(c.keyFigure) : '-', x + 8, cy + 58);

            doc.setFont('helvetica', 'normal');
            setText(REPORT_COLORS.slate);
            const lines = twoLines(c.crux, REPORT_LAYOUT.cardTextW, 7.5);
            doc.text(lines, x + 8, cy + 76);
        });
        y += 5 * (cardH + gap);
    }

    // ─── Pages 3..n: Detail, one row per open query ──────────────────────────
    const DETAIL_COLS = [
        { label: 'No.', w: 24 },
        { label: 'What', w: REPORT_LAYOUT.cruxColW + 8 },
        { label: 'Amount', w: 72 },
        { label: 'Status', w: 62 },
        { label: 'Reviewer remark', w: 0 }
    ];
    DETAIL_COLS[4].w = W - DETAIL_COLS.slice(0, 4).reduce((s, c) => s + c.w, 0);

    function detailHeaderRow() {
        setFill(REPORT_COLORS.navy);
        doc.rect(M, y, W, 15, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(255, 255, 255);
        let x = M;
        DETAIL_COLS.forEach(c => {
            if (c.label === 'Amount') doc.text(c.label, x + c.w - 4, y + 10, { align: 'right' });
            else doc.text(c.label, x + 4, y + 10);
            x += c.w;
        });
        y += 15;
    }

    function drawDetailPages() {
        newReportPage();
        pageTitle('Open queries', 'Every open query, High first, then by amount. One line on what it is and what to do.');
        if (openQueries.length === 0) {
            paragraph(anyQueryRaised ? 'No open queries. Every query raised in 3.12 and 3.13 is cleared.' : 'No queries raised yet in 3.12 and 3.13.');
            return;
        }
        const checks = CHECK_DEFS.filter(d => openQueries.some(q => q.checkId === d.id));
        checks.forEach(def => {
            const rows = openQueries.filter(q => q.checkId === def.id);
            needSpace(60);
            subHeading(`${def.title} (${rows.length} open)`);
            detailHeaderRow();
            rows.forEach((q, i) => {
                doc.setFont('helvetica', 'normal');
                const what = twoLines(cruxLine(q.issue), REPORT_LAYOUT.cruxColW, 7.5);
                const whatSize = doc.getFontSize();
                doc.setFontSize(7);
                const remark = twoLines(remarks[q.key] || '-', DETAIL_COLS[4].w - 8, 7);
                const rowH = Math.max(what.length, remark.length) * 9 + 8;
                needSpace(rowH, detailHeaderRow);

                if (i % 2 === 1) {
                    setFill(REPORT_COLORS.surface);
                    doc.rect(M, y, W, rowH, 'F');
                }
                let x = M;
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(7.5);
                setText(REPORT_COLORS.muted);
                doc.text(String(i + 1), x + 4, y + 11);
                x += DETAIL_COLS[0].w;
                doc.setFontSize(whatSize);
                setText(REPORT_COLORS.navy);
                doc.text(what, x + 4, y + 11);
                x += DETAIL_COLS[1].w;
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(7.5);
                doc.text(formatInrShort(q.issue.amount), x + DETAIL_COLS[2].w - 4, y + 11, { align: 'right' });
                x += DETAIL_COLS[2].w;
                setText(sevColor(q.issue.severity));
                doc.text(`Open ${q.issue.severity}`, x + 4, y + 11);
                x += DETAIL_COLS[3].w;
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(7);
                setText(REPORT_COLORS.slate);
                doc.text(remark, x + 4, y + 11);

                setDraw(REPORT_COLORS.line);
                doc.setLineWidth(0.4);
                doc.line(M, y + rowH, M + W, y + rowH);
                y += rowH;
            });
            y += 12;
        });
    }

    // ─── Review trail ────────────────────────────────────────────────────────
    function drawReviewTrailPage() {
        newReportPage();
        pageTitle('Review trail', 'Junior notes per check, the senior review notes and the partner release note.');

        subHeading('Junior notes by check');
        const notes = CHECK_DEFS.filter(d => (header.juniorSectionNotes?.[d.id] || '').trim());
        if (notes.length === 0) paragraph('No junior notes recorded.');
        notes.forEach(d => {
            needSpace(24);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8);
            setText(REPORT_COLORS.navy);
            doc.text(d.title, M + 4, y + 8);
            y += 11;
            paragraph(header.juniorSectionNotes![d.id]!);
        });

        subHeading('Senior review notes');
        paragraph(header.seniorReviewNotes?.trim() || 'No senior review notes recorded.');

        subHeading('Partner release note');
        paragraph(header.partnerReleaseNote?.trim() || 'No release note recorded.');

        subHeading(header.auditStatus === 'RELEASED' ? 'Open items not cleared before release' : 'Open items (report not yet released)');
        if (openQueries.length === 0) paragraph(anyQueryRaised ? 'None. Every query raised is cleared.' : 'None. No queries raised yet.');
        openQueries.forEach(q => {
            doc.setFont('helvetica', 'normal');
            const lines = twoLines(cruxLine(q.issue), REPORT_LAYOUT.cruxColW, 7.5);
            const size = doc.getFontSize();
            needSpace(lines.length * 9 + 6);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.5);
            setText(sevColor(q.issue.severity));
            doc.text(q.issue.severity, M + 4, y + 8);
            setText(REPORT_COLORS.muted);
            doc.text(fitText(titleOf(q.checkId), 120), M + 44, y + 8);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(size);
            setText(REPORT_COLORS.navy);
            doc.text(lines, M + W - REPORT_LAYOUT.cruxColW - 4, y + 8);
            y += lines.length * 9 + 6;
        });
    }

    // ─── Appendix divider ────────────────────────────────────────────────────
    function drawAppendixDivider() {
        newReportPage();
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(28);
        setText(REPORT_COLORS.navy);
        doc.text('Appendix', M, pageH / 2 - 10);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        setText(REPORT_COLORS.slate);
        doc.text('Statutory working sections 01 to 12, as prepared in the working paper.', M, pageH / 2 + 12);
    }

    drawCoverPage();
    drawGlancePage();
    drawDetailPages();
    drawReviewTrailPage();
    drawAppendixDivider();

    // Appendix: the existing working sections, unchanged
    doc.addPage();
    drawRunningHeader(doc.getNumberOfPages());
    curY = 40;

    // 4. Executive Audit Health Verdict Banner (Safe Two-Tier Layout)
    const verdictH = 26;
    doc.setFillColor(PALETTE.INDIGO_LIGHT[0], PALETTE.INDIGO_LIGHT[1], PALETTE.INDIGO_LIGHT[2]);
    doc.roundedRect(marginX, curY, contentW, verdictH, 2, 2, 'F');
    doc.setDrawColor(199, 210, 254);
    doc.setLineWidth(0.6);
    doc.roundedRect(marginX, curY, contentW, verdictH, 2, 2, 'S');

    // Line 1: Audit Opinion
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(PALETTE.ROYAL_INDIGO[0], PALETTE.ROYAL_INDIGO[1], PALETTE.ROYAL_INDIGO[2]);
    doc.text('STATUTORY AUDIT OPINION:', marginX + 10, curY + 11);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(PALETTE.TEXT_DARK[0], PALETTE.TEXT_DARK[1], PALETTE.TEXT_DARK[2]);
    doc.text(opinionText, marginX + 125, curY + 11);

    // Line 2: Financial Exposure (Strictly within X = 10 to 420 pt)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(totalIdentifiedExposure > 0 ? PALETTE.ROSE_DARK[0] : PALETTE.EMERALD_DARK[0], totalIdentifiedExposure > 0 ? PALETTE.ROSE_DARK[1] : PALETTE.EMERALD_DARK[1], totalIdentifiedExposure > 0 ? PALETTE.ROSE_DARK[2] : PALETTE.EMERALD_DARK[2]);
    doc.text(`TOTAL AUDIT EXPOSURE: ${formatInr(totalIdentifiedExposure)}`, marginX + 10, curY + 21);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
    doc.text(`(Direct Tax: ${formatInrShort(cashDisallowed + tdsPayableAmount)} | GST DRC-01B: ${formatInrShort(salesTaxDiff)})`, marginX + 215, curY + 21);

    drawBadge(pageW - marginX - 90, curY + 5, 80, 16, !isCleanAudit ? 'ACTION REQUIRED' : isReleased ? 'LOW RISK - SAFE' : 'NOT YET RELEASED', !isCleanAudit ? 'amber' : isReleased ? 'green' : 'gray');

    curY += verdictH + 5;

    // 5. 4 Metric Snapshot Cards
    const cardGap = 6;
    const metricW = (contentW - cardGap * 3) / 4;
    const metricH = 34;

    const salesNotStarted = isNotStarted('gst');
    const cashNotStarted = isNotStarted('cash');
    const metricsData = [
        {
            title: 'TURNOVER VARIANCE',
            val: salesNotStarted ? NOT_YET : formatInrShort(header.turnoverVariance || 0),
            sub: salesNotStarted ? 'Sales check not started' : header.turnoverVariance ? 'Scrutiny Variance' : 'No variance found',
            variant: salesNotStarted ? 'muted' : header.turnoverVariance ? 'rose' : 'green',
            accent: salesNotStarted ? PALETTE.TEXT_MUTED : header.turnoverVariance ? PALETTE.ROSE_RED : PALETTE.EMERALD_GREEN
        },
        {
            title: 'DRC-01B SALES TAX RISK',
            val: salesNotStarted ? NOT_YET : vSales.isDrc01bTriggered ? 'TRIGGERED' : 'NO EXPOSURE',
            sub: salesNotStarted ? 'Sales check not started' : vSales.isDrc01bTriggered ? `Diff: ${formatInrShort(vSales.taxDifference)}` : 'No excess tax found',
            variant: salesNotStarted ? 'muted' : vSales.isDrc01bTriggered ? 'rose' : 'green',
            accent: salesNotStarted ? PALETTE.TEXT_MUTED : vSales.isDrc01bTriggered ? PALETTE.ROSE_RED : PALETTE.EMERALD_GREEN
        },
        {
            title: 'DRC-01C INWARD ITC RISK',
            val: salesNotStarted ? NOT_YET : vPurchase.isDrc01cTriggered ? 'EXCESS CLAIM' : 'NO EXCESS',
            sub: vPurchase.eligibleItcClaimable ? `Eligible: ${formatInrShort(vPurchase.eligibleItcClaimable)}` : 'Eligible ITC not recorded',
            variant: salesNotStarted ? 'muted' : vPurchase.isDrc01cTriggered ? 'rose' : 'green',
            accent: salesNotStarted ? PALETTE.TEXT_MUTED : vPurchase.isDrc01cTriggered ? PALETTE.ROSE_RED : PALETTE.EMERALD_GREEN
        },
        {
            title: 'SEC 40A(3) CASH RISK',
            val: cashNotStarted ? NOT_YET : vCash.singleDayPaymentsOver10kCount > 0 ? 'VIOLATIONS' : 'NO VIOLATION',
            sub: cashNotStarted ? 'Cash book not loaded' : vCash.singleDayPaymentsOver10kAmount > 0 ? `Disallowed: ${formatInrShort(vCash.singleDayPaymentsOver10kAmount)}` : 'No cash payment above Rs. 10,000',
            variant: cashNotStarted ? 'muted' : vCash.singleDayPaymentsOver10kCount > 0 ? 'rose' : 'green',
            accent: cashNotStarted ? PALETTE.TEXT_MUTED : vCash.singleDayPaymentsOver10kCount > 0 ? PALETTE.ROSE_RED : PALETTE.EMERALD_GREEN
        }
    ];

    metricsData.forEach((m, idx) => {
        const mx = marginX + idx * (metricW + cardGap);
        doc.setFillColor(PALETTE.WHITE[0], PALETTE.WHITE[1], PALETTE.WHITE[2]);
        doc.roundedRect(mx, curY, metricW, metricH, 2, 2, 'F');
        doc.setDrawColor(PALETTE.BORDER_STRONG[0], PALETTE.BORDER_STRONG[1], PALETTE.BORDER_STRONG[2]);
        doc.setLineWidth(0.5);
        doc.roundedRect(mx, curY, metricW, metricH, 2, 2, 'S');

        // Top Accent Color Bar
        doc.setFillColor(m.accent[0], m.accent[1], m.accent[2]);
        doc.rect(mx, curY, metricW, 2, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.2);
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text(m.title, mx + 6, curY + 10);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        if (m.variant === 'rose') {
            doc.setTextColor(PALETTE.ROSE_RED[0], PALETTE.ROSE_RED[1], PALETTE.ROSE_RED[2]);
        } else if (m.variant === 'muted') {
            doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        } else if (m.variant === 'amber') {
            doc.setTextColor(PALETTE.AMBER_DARK[0], PALETTE.AMBER_DARK[1], PALETTE.AMBER_DARK[2]);
        } else {
            doc.setTextColor(PALETTE.EMERALD_DARK[0], PALETTE.EMERALD_DARK[1], PALETTE.EMERALD_DARK[2]);
        }
        doc.text(m.val, mx + 6, curY + 22);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.2);
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text(m.sub, mx + 6, curY + 30);
    });

    curY += metricH + 6;

    // 6. Section 01: Core Registers Vouching Scope & Sampling (SA 530)
    drawSectionBanner('01', 'CORE REGISTERS VOUCHING SCOPE & AUDIT SAMPLING', 'SAMPLING RECORD');

    const s1Headers = [
        { label: 'REGISTER / AUDIT AREA', w: 110, align: 'left' },
        { label: 'SAMPLING TECHNIQUE', w: 90, align: 'left' },
        { label: 'SAMPLE %', w: 60, align: 'left' },
        { label: 'VOUCHERS', w: 50, align: 'center' },
        { label: 'AUDITED AMOUNT (RS.)', w: 90, align: 'right' },
        { label: 'AUDIT FINDINGS', w: 123.28, align: 'left' }
    ];

    const s1RowH = 14;
    doc.setFillColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
    doc.rect(marginX, curY, contentW, s1RowH, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);

    let hx = marginX;
    s1Headers.forEach(h => {
        if (h.align === 'right') {
            doc.text(h.label, hx + h.w - 4, curY + 9.5, { align: 'right' });
        } else if (h.align === 'center') {
            doc.text(h.label, hx + h.w / 2, curY + 9.5, { align: 'center' });
        } else {
            doc.text(h.label, hx + 4, curY + 9.5);
        }
        hx += h.w;
    });

    curY += s1RowH;

    // Only the audit's own register data; no sample numbers (phase 51)
    const s1Rows = (bundle.registers || []).map(r => ({
        registerName: r.registerName,
        samplingMethod: r.samplingTechnique || '',
        sampleCoveragePercent: r.sampleChecked || '',
        vouchersAuditedCount: r.totalVouchers,
        auditedAmount: r.auditedAmount,
        findingsSummary: r.remarks || '',
    }));

    s1Rows.forEach((r, idx) => {
        const bg = idx % 2 === 0 ? PALETTE.WHITE : PALETTE.CARD_BG;
        doc.setFillColor(bg[0], bg[1], bg[2]);
        doc.rect(marginX, curY, contentW, s1RowH, 'F');

        doc.setFont('helvetica', idx === 0 ? 'bold' : 'normal');
        doc.setFontSize(6.8);
        doc.setTextColor(PALETTE.TEXT_DARK[0], PALETTE.TEXT_DARK[1], PALETTE.TEXT_DARK[2]);

        let rx = marginX;
        doc.text(truncateStr(r.registerName, 26), rx + 4, curY + 9.5);
        rx += s1Headers[0].w;

        doc.setFont('helvetica', 'normal');
        doc.text(truncateStr(r.samplingMethod, 22), rx + 4, curY + 9.5);
        rx += s1Headers[1].w;

        doc.text(truncateStr(r.sampleCoveragePercent, 18), rx + 4, curY + 9.5);
        rx += s1Headers[2].w;

        doc.text(r.vouchersAuditedCount ? String(r.vouchersAuditedCount) : '-', rx + s1Headers[3].w / 2, curY + 9.5, { align: 'center' });
        rx += s1Headers[3].w;

        doc.setFont('helvetica', 'bold');
        doc.text(r.auditedAmount ? formatInrShort(r.auditedAmount) : '-', rx + s1Headers[4].w - 4, curY + 9.5, { align: 'right' });
        rx += s1Headers[4].w;

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(PALETTE.EMERALD_DARK[0], PALETTE.EMERALD_DARK[1], PALETTE.EMERALD_DARK[2]);
        doc.text(fitText(r.findingsSummary, s1Headers[5].w - 8), rx + 4, curY + 9.5);

        doc.setDrawColor(PALETTE.BORDER_LIGHT[0], PALETTE.BORDER_LIGHT[1], PALETTE.BORDER_LIGHT[2]);
        doc.setLineWidth(0.4);
        doc.line(marginX, curY + s1RowH, pageW - marginX, curY + s1RowH);

        curY += s1RowH;
    });

    curY += 6;

    // 7. Section 02: Outward Supplies & Tax Liability Reconciliation (DRC-01B)
    drawSectionBanner('02', 'OUTWARD SUPPLIES & TAX LIABILITY RECONCILIATION', 'SECTION 3.1 / DRC-01B');

    const s2Headers = [
        { label: 'STATUTORY PARAMETER', w: 150, align: 'left' },
        { label: 'AS PER BOOKS (RS.)', w: 85, align: 'right' },
        { label: 'AS PER GSTR-1 (RS.)', w: 85, align: 'right' },
        { label: 'AS PER GSTR-3B (RS.)', w: 85, align: 'right' },
        { label: 'VARIANCE (RS.)', w: 65, align: 'right' },
        { label: 'STATUS', w: 53.28, align: 'center' }
    ];

    const s2RowH = 14;
    doc.setFillColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
    doc.rect(marginX, curY, contentW, s2RowH, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);

    let s2hx = marginX;
    s2Headers.forEach(h => {
        if (h.align === 'right') {
            doc.text(h.label, s2hx + h.w - 4, curY + 9.5, { align: 'right' });
        } else if (h.align === 'center') {
            doc.text(h.label, s2hx + h.w / 2, curY + 9.5, { align: 'center' });
        } else {
            doc.text(h.label, s2hx + 4, curY + 9.5);
        }
        s2hx += h.w;
    });

    curY += s2RowH;

    const s2Rows = [
        {
            param: 'Taxable Sales Turnover',
            books: vSales.booksTurnover,
            r1: vSales.r1Turnover,
            threeB: vSales.gstr3bTurnover,
            diff: vSales.turnoverDifference,
            status: isNotStarted('gst') ? 'Not started' : vSales.turnoverDifference > 0 ? 'Variance' : 'No variance',
            isRisk: vSales.turnoverDifference > 0
        },
        {
            param: 'Total Tax Liability (CGST+SGST+IGST)',
            books: vSales.taxBooks,
            r1: vSales.taxR1,
            threeB: vSales.tax3b,
            diff: vSales.taxDifference,
            status: vSales.isDrc01bTriggered ? 'DRC-01B Risk' : isNotStarted('gst') ? 'Not started' : 'No excess',
            isRisk: vSales.isDrc01bTriggered
        }
    ];

    s2Rows.forEach((r, idx) => {
        const bg = idx % 2 === 0 ? PALETTE.WHITE : PALETTE.CARD_BG;
        doc.setFillColor(bg[0], bg[1], bg[2]);
        doc.rect(marginX, curY, contentW, s2RowH, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(PALETTE.TEXT_DARK[0], PALETTE.TEXT_DARK[1], PALETTE.TEXT_DARK[2]);

        let rx = marginX;
        doc.text(r.param, rx + 4, curY + 9.5);
        rx += s2Headers[0].w;

        doc.setFont('helvetica', 'normal');
        doc.text(formatInrShort(r.books), rx + s2Headers[1].w - 4, curY + 9.5, { align: 'right' });
        rx += s2Headers[1].w;

        doc.text(formatInrShort(r.r1), rx + s2Headers[2].w - 4, curY + 9.5, { align: 'right' });
        rx += s2Headers[2].w;

        doc.text(formatInrShort(r.threeB), rx + s2Headers[3].w - 4, curY + 9.5, { align: 'right' });
        rx += s2Headers[3].w;

        doc.setFont('helvetica', 'bold');
        if (r.diff > 0) {
            doc.setTextColor(PALETTE.ROSE_RED[0], PALETTE.ROSE_RED[1], PALETTE.ROSE_RED[2]);
        } else {
            doc.setTextColor(PALETTE.EMERALD_DARK[0], PALETTE.EMERALD_DARK[1], PALETTE.EMERALD_DARK[2]);
        }
        doc.text(formatInrShort(r.diff), rx + s2Headers[4].w - 4, curY + 9.5, { align: 'right' });
        rx += s2Headers[4].w;

        if (r.isRisk) {
            doc.setTextColor(PALETTE.ROSE_RED[0], PALETTE.ROSE_RED[1], PALETTE.ROSE_RED[2]);
        } else {
            doc.setTextColor(PALETTE.EMERALD_DARK[0], PALETTE.EMERALD_DARK[1], PALETTE.EMERALD_DARK[2]);
        }
        doc.text(r.status, rx + s2Headers[5].w / 2, curY + 9.5, { align: 'center' });

        doc.setDrawColor(PALETTE.BORDER_LIGHT[0], PALETTE.BORDER_LIGHT[1], PALETTE.BORDER_LIGHT[2]);
        doc.setLineWidth(0.4);
        doc.line(marginX, curY + s2RowH, pageW - marginX, curY + s2RowH);

        curY += s2RowH;
    });

    curY += 6;

    // 8. Section 03: Inward Supplies & Input Tax Credit (ITC) Scrutiny (Rule 88D)
    drawSectionBanner('03', 'INWARD SUPPLIES & INPUT TAX CREDIT (ITC) SCRUTINY', 'SECTION 3.2 / RULE 88D');

    const s3Headers = [
        { label: 'INWARD CREDIT HEAD', w: 150, align: 'left' },
        { label: 'BOOKS ITC (RS.)', w: 85, align: 'right' },
        { label: 'GSTR-2B ITC (RS.)', w: 85, align: 'right' },
        { label: '3B CLAIMED (RS.)', w: 85, align: 'right' },
        { label: 'VARIANCE (RS.)', w: 65, align: 'right' },
        { label: 'RULE 88D ALERT', w: 53.28, align: 'center' }
    ];

    const s3RowH = 14;
    doc.setFillColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
    doc.rect(marginX, curY, contentW, s3RowH, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);

    let s3hx = marginX;
    s3Headers.forEach(h => {
        if (h.align === 'right') {
            doc.text(h.label, s3hx + h.w - 4, curY + 9.5, { align: 'right' });
        } else if (h.align === 'center') {
            doc.text(h.label, s3hx + h.w / 2, curY + 9.5, { align: 'center' });
        } else {
            doc.text(h.label, s3hx + 4, curY + 9.5);
        }
        s3hx += h.w;
    });

    curY += s3RowH;

    const s3Rows = [
        {
            param: 'Total Inward Tax (CGST+SGST+IGST)',
            books: vPurchase.booksTax,
            twoB: vPurchase.twoBTax,
            threeB: vPurchase.tax3b,
            diff: Math.abs(vPurchase.twoBTax - vPurchase.tax3b),
            status: isNotStarted('gst') ? 'Not started' : vPurchase.isDrc01cTriggered ? 'Excess ITC' : 'No excess',
            isRisk: vPurchase.isDrc01cTriggered
        },
        {
            param: 'Eligible Claimable ITC u/s 16',
            books: vPurchase.eligibleItcClaimable,
            twoB: vPurchase.eligibleItcClaimable,
            threeB: vPurchase.eligibleItcClaimable,
            diff: 0,
            status: vPurchase.eligibleItcClaimable ? 'Eligible' : 'Not recorded',
            isRisk: false
        }
    ];

    s3Rows.forEach((r, idx) => {
        const bg = idx % 2 === 0 ? PALETTE.WHITE : PALETTE.CARD_BG;
        doc.setFillColor(bg[0], bg[1], bg[2]);
        doc.rect(marginX, curY, contentW, s3RowH, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(PALETTE.TEXT_DARK[0], PALETTE.TEXT_DARK[1], PALETTE.TEXT_DARK[2]);

        let rx = marginX;
        doc.text(r.param, rx + 4, curY + 9.5);
        rx += s3Headers[0].w;

        doc.setFont('helvetica', 'normal');
        doc.text(formatInrShort(r.books), rx + s3Headers[1].w - 4, curY + 9.5, { align: 'right' });
        rx += s3Headers[1].w;

        doc.text(formatInrShort(r.twoB), rx + s3Headers[2].w - 4, curY + 9.5, { align: 'right' });
        rx += s3Headers[2].w;

        doc.text(formatInrShort(r.threeB), rx + s3Headers[3].w - 4, curY + 9.5, { align: 'right' });
        rx += s3Headers[3].w;

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(PALETTE.EMERALD_DARK[0], PALETTE.EMERALD_DARK[1], PALETTE.EMERALD_DARK[2]);
        doc.text(formatInrShort(r.diff), rx + s3Headers[4].w - 4, curY + 9.5, { align: 'right' });
        rx += s3Headers[4].w;

        doc.text(r.status, rx + s3Headers[5].w / 2, curY + 9.5, { align: 'center' });

        doc.setDrawColor(PALETTE.BORDER_LIGHT[0], PALETTE.BORDER_LIGHT[1], PALETTE.BORDER_LIGHT[2]);
        doc.setLineWidth(0.4);
        doc.line(marginX, curY + s3RowH, pageW - marginX, curY + s3RowH);

        curY += s3RowH;
    });

    // Sub-note for Blocked 17(5) and Time-Barred 16(4)
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
    const blockedTxt = `* Section 17(5) Blocked / Ineligible ITC: ${formatInr(vPurchase.sec17_5_BlockedItcAmount || 0)} | Section 16(4) Time-Barred Invoices at Risk: ${vPurchase.sec16_4_RiskCount || 0} bills`;
    doc.text(blockedTxt, marginX + 4, curY + 9);

    curY += 14;

    // 9. Maker-Checker 4-Eye Review Box
    const signW = (contentW - 8) / 2;
    const signH = 40;

    // Maker Box (Left)
    doc.setFillColor(PALETTE.CARD_BG[0], PALETTE.CARD_BG[1], PALETTE.CARD_BG[2]);
    doc.roundedRect(marginX, curY, signW, signH, 2, 2, 'F');
    doc.setDrawColor(PALETTE.BORDER_LIGHT[0], PALETTE.BORDER_LIGHT[1], PALETTE.BORDER_LIGHT[2]);
    doc.setLineWidth(0.5);
    doc.roundedRect(marginX, curY, signW, signH, 2, 2, 'S');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(PALETTE.ROYAL_INDIGO[0], PALETTE.ROYAL_INDIGO[1], PALETTE.ROYAL_INDIGO[2]);
    doc.text('AUDIT PREPARATION (MAKER REVIEW)', marginX + 8, curY + 11);

    drawBadge(marginX + signW - 75, curY + 4, 70, 12, statusLabel.toUpperCase(), isReleased ? 'green' : 'amber');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
    doc.text(`Prepared By:       ${truncateStr(articleAssistant, 22)}`, marginX + 8, curY + 22);
    doc.text(`Prepared On:       ${header.preparedAt ? new Date(header.preparedAt).toLocaleDateString('en-GB') : 'Not recorded'}`, marginX + 8, curY + 31);

    // Checker Box (Right)
    const checkerX = marginX + signW + 8;
    doc.setFillColor(PALETTE.CARD_BG[0], PALETTE.CARD_BG[1], PALETTE.CARD_BG[2]);
    doc.roundedRect(checkerX, curY, signW, signH, 2, 2, 'F');
    doc.setDrawColor(PALETTE.BORDER_LIGHT[0], PALETTE.BORDER_LIGHT[1], PALETTE.BORDER_LIGHT[2]);
    doc.setLineWidth(0.5);
    doc.roundedRect(checkerX, curY, signW, signH, 2, 2, 'S');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(PALETTE.ROYAL_INDIGO[0], PALETTE.ROYAL_INDIGO[1], PALETTE.ROYAL_INDIGO[2]);
    doc.text('ENGAGEMENT ARTICLE REVIEW (CHECKER)', checkerX + 8, curY + 11);

    drawBadge(checkerX + signW - 75, curY + 4, 70, 12, isReleased ? 'RELEASED' : statusLabel.toUpperCase(), isReleased ? 'green' : 'amber');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
    doc.text(`Reviewed By:       ${truncateStr(partnerSigner, 22)}`, checkerX + 8, curY + 22);
    doc.text(`Status:           ${statusLabel}`, checkerX + 8, curY + 31);

    curY += signH + 6;

    // 10. Executive Audit Summary & Independence Charter
    const charterH = 34;
    doc.setFillColor(PALETTE.CARD_BG_ALT[0], PALETTE.CARD_BG_ALT[1], PALETTE.CARD_BG_ALT[2]);
    doc.roundedRect(marginX, curY, contentW, charterH, 2, 2, 'F');
    doc.setDrawColor(PALETTE.ROYAL_INDIGO[0], PALETTE.ROYAL_INDIGO[1], PALETTE.ROYAL_INDIGO[2]);
    doc.setLineWidth(1.5);
    doc.line(marginX, curY, marginX, curY + charterH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
    doc.text('EXECUTIVE AUDIT SUMMARY & STATUTORY RECONCILIATION CHARTER', marginX + 8, curY + 10);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(PALETTE.TEXT_DARK[0], PALETTE.TEXT_DARK[1], PALETTE.TEXT_DARK[2]);
    const charterTxt = `This working paper documents preliminary and substantive vouching procedures performed for ${truncateStr(clientLegalName, 40)} for ${periodLabel}. Outward supplies (GSTR-1 vs Books), inward ITC (GSTR-2B vs 3B), and Form DRC-01B/C thresholds ${isReleased ? 'have been examined under ICAI SAs' : 'are recorded for review; no opinion is given until release'}. Detailed Section 3.3 TDS workings, cash forensics, labor compliances, and the formal statutory auditor verification certificate are set out on subsequent pages.`;
    doc.text(doc.splitTextToSize(charterTxt, contentW - 16), marginX + 8, curY + 20);

    curY += charterH + 10;

    // =========================================================================
    // PAGE 2: DIRECT TAX, TDS MATRIX & FINANCIAL SCRUTINY
    // =========================================================================

    doc.addPage();
    drawRunningHeader(2);
    curY = 40;

    // Section 04: TDS Working Matrix (Section 3.3 / Form 26Q)
    drawSectionBanner('04', 'TDS WORKING & STATUTORY DEDUCTIONS MATRIX', 'SECTION 3.3 / FORM 26Q');

    const tdsHeaders = [
        { label: 'SECTION & NATURE', w: 130, align: 'left' },
        { label: 'BOOKS (TAX/TDS)', w: 66, align: 'right' },
        { label: 'ACTUAL LIABLE', w: 65, align: 'right' },
        { label: '26Q/24Q RETURN', w: 68, align: 'right' },
        { label: 'BOOKING PENDING', w: 76, align: 'right' },
        { label: 'TDS PAYABLE', w: 66, align: 'right' },
        { label: 'STATUS', w: 52.28, align: 'center' }
    ];

    const tdsRowH = 18;
    // Header Row
    doc.setFillColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
    doc.rect(marginX, curY, contentW, 14, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);

    let thx = marginX;
    tdsHeaders.forEach(h => {
        if (h.align === 'right') {
            doc.text(h.label, thx + h.w - 4, curY + 9.5, { align: 'right' });
        } else if (h.align === 'center') {
            doc.text(h.label, thx + h.w / 2, curY + 9.5, { align: 'center' });
        } else {
            doc.text(h.label, thx + 4, curY + 9.5);
        }
        thx += h.w;
    });

    curY += 14;

    normalizedTdsRows.forEach((r, idx) => {
        const bg = idx % 2 === 0 ? PALETTE.WHITE : PALETTE.CARD_BG;
        doc.setFillColor(bg[0], bg[1], bg[2]);
        doc.rect(marginX, curY, contentW, tdsRowH, 'F');

        let rx = marginX;

        // Col 1: Section & Nature (2 lines)
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
        doc.text(`${r.sectionCode} (${r.applicableRate})`, rx + 4, curY + 7.5);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.2);
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text(fitText(r.natureOfPayment, tdsHeaders[0].w - 8), rx + 4, curY + 15);
        rx += tdsHeaders[0].w;

        // Col 2: Books (Gross + TDS)
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(PALETTE.TEXT_DARK[0], PALETTE.TEXT_DARK[1], PALETTE.TEXT_DARK[2]);
        doc.text(formatInrShort(r.booksGrossAmount), rx + tdsHeaders[1].w - 4, curY + 7.5, { align: 'right' });

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.2);
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text(`TDS: ${formatInrShort(r.booksTdsAmount)}`, rx + tdsHeaders[1].w - 4, curY + 15, { align: 'right' });
        rx += tdsHeaders[1].w;

        // Col 3: Actual Liable
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(PALETTE.TEXT_DARK[0], PALETTE.TEXT_DARK[1], PALETTE.TEXT_DARK[2]);
        doc.text(formatInrShort(r.actualLiableAmount), rx + tdsHeaders[2].w - 4, curY + 7.5, { align: 'right' });

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.2);
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text(`TDS: ${formatInrShort(r.actualTdsAmount)}`, rx + tdsHeaders[2].w - 4, curY + 15, { align: 'right' });
        rx += tdsHeaders[2].w;

        // Col 4: Return Filed
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(PALETTE.TEXT_DARK[0], PALETTE.TEXT_DARK[1], PALETTE.TEXT_DARK[2]);
        doc.text(formatInrShort(r.returnGrossAmount), rx + tdsHeaders[3].w - 4, curY + 7.5, { align: 'right' });

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.2);
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text(`TDS: ${formatInrShort(r.returnTdsAmount)}`, rx + tdsHeaders[3].w - 4, curY + 15, { align: 'right' });
        rx += tdsHeaders[3].w;

        // Col 5: Booking Pending
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        if (r.bookingPendingAmount > 0) {
            doc.setTextColor(PALETTE.AMBER_DARK[0], PALETTE.AMBER_DARK[1], PALETTE.AMBER_DARK[2]);
            doc.text(formatInrShort(r.bookingPendingAmount), rx + tdsHeaders[4].w - 4, curY + 7.5, { align: 'right' });

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(6.2);
            doc.text('Pending Booking', rx + tdsHeaders[4].w - 4, curY + 15, { align: 'right' });
        } else {
            doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
            doc.text('-', rx + tdsHeaders[4].w - 4, curY + 7.5, { align: 'right' });

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(6.2);
            doc.text(isNotStarted('journal') ? 'Not started' : 'No pending', rx + tdsHeaders[4].w - 4, curY + 15, { align: 'right' });
        }
        rx += tdsHeaders[4].w;

        // Col 6: TDS Payable
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        if (r.tdsPayableAmount > 0) {
            doc.setTextColor(PALETTE.ROSE_RED[0], PALETTE.ROSE_RED[1], PALETTE.ROSE_RED[2]);
            doc.text(formatInrShort(r.tdsPayableAmount), rx + tdsHeaders[5].w - 4, curY + 7.5, { align: 'right' });

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(6.2);
            doc.text('Short Deduction', rx + tdsHeaders[5].w - 4, curY + 15, { align: 'right' });
        } else {
            doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
            doc.text('-', rx + tdsHeaders[5].w - 4, curY + 7.5, { align: 'right' });

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(6.2);
            doc.text(isNotStarted('journal') ? 'Not started' : 'No Shortage', rx + tdsHeaders[5].w - 4, curY + 15, { align: 'right' });
        }
        rx += tdsHeaders[5].w;

        // Col 7: Badge
        const tdsRowNA = isNotStarted('journal');
        const badgeVar = tdsRowNA ? 'gray' : r.tdsPayableAmount > 0 ? 'rose' : (r.bookingPendingAmount > 0 ? 'amber' : 'green');
        const badgeLabel = tdsRowNA ? 'NOT STARTED' : r.tdsPayableAmount > 0 ? 'PAYABLE' : (r.bookingPendingAmount > 0 ? 'UNBOOKED' : 'MATCHED');
        drawBadge(rx + 4, curY + 2.5, tdsHeaders[6].w - 8, 13, badgeLabel, badgeVar);

        doc.setDrawColor(PALETTE.BORDER_LIGHT[0], PALETTE.BORDER_LIGHT[1], PALETTE.BORDER_LIGHT[2]);
        doc.setLineWidth(0.4);
        doc.line(marginX, curY + tdsRowH, pageW - marginX, curY + tdsRowH);

        curY += tdsRowH;
    });

    // TDS Total Row
    doc.setFillColor(PALETTE.CARD_BG_ALT[0], PALETTE.CARD_BG_ALT[1], PALETTE.CARD_BG_ALT[2]);
    doc.rect(marginX, curY, contentW, tdsRowH, 'F');

    let trx = marginX;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
    doc.text('TOTAL STATUTORY TDS', trx + 4, curY + 7.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
    doc.text('EXPOSURE & SUMMARY', trx + 4, curY + 15);
    trx += tdsHeaders[0].w;

    // Books Total
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.text(formatInrShort(tdsTotals.totalBooksTaxable), trx + tdsHeaders[1].w - 4, curY + 7.5, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.text(`TDS: ${formatInrShort(tdsTotals.totalBooksTds)}`, trx + tdsHeaders[1].w - 4, curY + 15, { align: 'right' });
    trx += tdsHeaders[1].w;

    // Liable Total
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.text(formatInrShort(tdsTotals.totalActualTaxable), trx + tdsHeaders[2].w - 4, curY + 7.5, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.text(`TDS: ${formatInrShort(tdsTotals.totalActualTds)}`, trx + tdsHeaders[2].w - 4, curY + 15, { align: 'right' });
    trx += tdsHeaders[2].w;

    // Return Total
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.text(formatInrShort(tdsTotals.totalReturnTaxable), trx + tdsHeaders[3].w - 4, curY + 7.5, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.text(`TDS: ${formatInrShort(tdsTotals.totalReturnTds)}`, trx + tdsHeaders[3].w - 4, curY + 15, { align: 'right' });
    trx += tdsHeaders[3].w;

    // Pending Total
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(PALETTE.AMBER_DARK[0], PALETTE.AMBER_DARK[1], PALETTE.AMBER_DARK[2]);
    doc.text(formatInrShort(tdsTotals.totalBookingPending), trx + tdsHeaders[4].w - 4, curY + 7.5, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.text('Total Unbooked', trx + tdsHeaders[4].w - 4, curY + 15, { align: 'right' });
    trx += tdsHeaders[4].w;

    // Payable Total
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(PALETTE.ROSE_RED[0], PALETTE.ROSE_RED[1], PALETTE.ROSE_RED[2]);
    doc.text(formatInrShort(tdsTotals.totalTdsPayable), trx + tdsHeaders[5].w - 4, curY + 7.5, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.text('Total Payable', trx + tdsHeaders[5].w - 4, curY + 15, { align: 'right' });
    trx += tdsHeaders[5].w;

    const tdsTotalNA = isNotStarted('journal');
    drawBadge(trx + 4, curY + 2.5, tdsHeaders[6].w - 8, 13, tdsTotalNA ? 'NOT STARTED' : tdsTotals.totalTdsPayable > 0 ? 'PAYABLE' : 'CLEAN', tdsTotalNA ? 'gray' : tdsTotals.totalTdsPayable > 0 ? 'rose' : 'green');

    curY += tdsRowH + 4;

    // Evidence Attachment Banner
    const attachH = 15;
    doc.setFillColor(PALETTE.CARD_BG_ALT[0], PALETTE.CARD_BG_ALT[1], PALETTE.CARD_BG_ALT[2]);
    doc.roundedRect(marginX, curY, contentW, attachH, 2, 2, 'F');
    doc.setDrawColor(PALETTE.ROYAL_INDIGO[0], PALETTE.ROYAL_INDIGO[1], PALETTE.ROYAL_INDIGO[2]);
    doc.setLineWidth(1.5);
    doc.line(marginX, curY, marginX, curY + attachH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
    const evidenceTitle = excelAttachment?.fileName
        ? `WORKING PAPER EVIDENCE: ${excelAttachment.fileName} (${excelAttachment.sheetNames?.length || 0} Sheets)`
        : 'WORKING PAPER EVIDENCE: no Excel working paper attached';
    doc.text(evidenceTitle, marginX + 8, curY + 6.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
    // Agrees with the 3.3 TDS glance card: no "vouched" claim while a TDS row shows a warning
    const tdsNeedsReview = !!options.checkExtras.tdsIssue;
    const tdsNotStarted = isNotStarted('journal');
    doc.text(tdsNotStarted
        ? 'TDS working not started. Open 3.3 TDS working to begin.'
        : tdsNeedsReview
            ? 'TDS sections need review (see 3.3 TDS working)'
            : 'TDS sections entered: no open warnings (see 3.3 TDS working)', marginX + 8, curY + 12.5);

    if (!tdsNeedsReview && !tdsNotStarted) drawBadge(pageW - marginX - 85, curY + 2, 80, 11, 'NO OPEN WARNING', 'indigo');

    curY += attachH + 4;

    // Statutory Risk Alert Card
    const alertH = 14;
    doc.setFillColor(PALETTE.ROSE_LIGHT[0], PALETTE.ROSE_LIGHT[1], PALETTE.ROSE_LIGHT[2]);
    doc.roundedRect(marginX, curY, contentW, alertH, 2, 2, 'F');
    doc.setDrawColor(254, 205, 211);
    doc.setLineWidth(0.5);
    doc.roundedRect(marginX, curY, contentW, alertH, 2, 2, 'S');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(PALETTE.ROSE_DARK[0], PALETTE.ROSE_DARK[1], PALETTE.ROSE_DARK[2]);
    const alertExposure = tdsTotals.sec40aDisallowance || (tdsTotals.totalBookingPending * 0.3);
    const alertText = `* STATUTORY RISK ALERT: Sec 40(a)(ia) Disallowance Exposure: ${formatInr(alertExposure)} (30% unbooked/unpaid) | Sec 201(1A) Interest at 1.5% p.m.`;
    doc.text(alertText, marginX + 8, curY + 9.5);

    curY += alertH + 6;

    // Sections 05 & 06: Cash Forensics & Labor Compliances Side-by-Side Cards
    const dualCardW = (contentW - 8) / 2;
    const dualCardH = 76;

    // Left Card: Cash Forensics & Sec 40A(3)
    doc.setFillColor(PALETTE.WHITE[0], PALETTE.WHITE[1], PALETTE.WHITE[2]);
    doc.roundedRect(marginX, curY, dualCardW, dualCardH, 2, 2, 'F');
    doc.setDrawColor(PALETTE.BORDER_STRONG[0], PALETTE.BORDER_STRONG[1], PALETTE.BORDER_STRONG[2]);
    doc.setLineWidth(0.5);
    doc.roundedRect(marginX, curY, dualCardW, dualCardH, 2, 2, 'S');

    doc.setFillColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
    doc.rect(marginX, curY, dualCardW, 14, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);
    doc.text('05. CASH DAYBOOK & SEC 40A(3) SCRUTINY', marginX + 6, curY + 9.5);

    const cashNA = isNotStarted('cash');
    const cashRows = [
        { label: 'Audited Cash Outflows:', val: amountOr(vCash.cashDaybookTotal), bold: false, red: false },
        { label: 'Payments > Rs. 10,000 u/s 40A(3):', val: cashNA ? NOT_YET : `${vCash.singleDayPaymentsOver10kCount || 0} Vouchers`, bold: true, red: !cashNA && vCash.singleDayPaymentsOver10kCount > 0 },
        { label: 'Total Disallowance Exposure:', val: cashNA ? NOT_YET : formatInr(vCash.singleDayPaymentsOver10kAmount || 0), bold: true, red: !cashNA && vCash.singleDayPaymentsOver10kAmount > 0 },
        { label: 'Negative Cash Balance Days:', val: cashNA ? NOT_YET : `${vCash.negativeCashDaysCount || 0} Days`, bold: false, red: false },
        { label: 'Closing Provisions Done:', val: cashNA ? NOT_YET : vCash.closingProvisionsDone ? 'Yes' : 'No', bold: false, red: false }
    ];

    let cky = curY + 23;
    cashRows.forEach(cr => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text(cr.label, marginX + 6, cky);

        doc.setFont('helvetica', cr.bold ? 'bold' : 'normal');
        if (cr.red) {
            doc.setTextColor(PALETTE.ROSE_RED[0], PALETTE.ROSE_RED[1], PALETTE.ROSE_RED[2]);
        } else {
            doc.setTextColor(PALETTE.TEXT_DARK[0], PALETTE.TEXT_DARK[1], PALETTE.TEXT_DARK[2]);
        }
        doc.text(cr.val, marginX + dualCardW - 6, cky, { align: 'right' });
        cky += 10.5;
    });

    // Right Card: Labor Compliances & Sec 36(1)(va)
    const rightCardX = marginX + dualCardW + 8;
    doc.setFillColor(PALETTE.WHITE[0], PALETTE.WHITE[1], PALETTE.WHITE[2]);
    doc.roundedRect(rightCardX, curY, dualCardW, dualCardH, 2, 2, 'F');
    doc.setDrawColor(PALETTE.BORDER_STRONG[0], PALETTE.BORDER_STRONG[1], PALETTE.BORDER_STRONG[2]);
    doc.setLineWidth(0.5);
    doc.roundedRect(rightCardX, curY, dualCardW, dualCardH, 2, 2, 'S');

    doc.setFillColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
    doc.rect(rightCardX, curY, dualCardW, 14, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);
    doc.text('06. LABOR COMPLIANCES & SEC 36(1)(va)', rightCardX + 6, curY + 9.5);

    const laborNA = isNotStarted('labor');
    const laborRows = [
        { label: 'Gross Wages Audited:', val: amountOr(vLabor.grossWages), bold: false, red: false },
        { label: 'Employee PF Deduction (12%):', val: amountOr(vLabor.pfEmployeesDeduction), bold: false, red: false },
        { label: 'Employer PF Contribution (12%):', val: amountOr(vLabor.pfEmployersContribution), bold: false, red: false },
        { label: 'PF Deposit Deadline (15th):', val: laborNA ? NOT_YET : vLabor.isPfDelayedSec36_1_va ? 'Delayed (Disallowable)' : 'On Time', bold: true, red: !laborNA && !!vLabor.isPfDelayedSec36_1_va },
        { label: 'Permanent Disallowance Risk:', val: laborNA ? NOT_YET : formatInr(vLabor.permanentDisallowanceExposure || 0), bold: true, red: !laborNA && vLabor.permanentDisallowanceExposure > 0 }
    ];

    let lky = curY + 23;
    laborRows.forEach(lr => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text(lr.label, rightCardX + 6, lky);

        doc.setFont('helvetica', lr.bold ? 'bold' : 'normal');
        if (lr.red) {
            doc.setTextColor(PALETTE.ROSE_RED[0], PALETTE.ROSE_RED[1], PALETTE.ROSE_RED[2]);
        } else {
            doc.setTextColor(PALETTE.TEXT_DARK[0], PALETTE.TEXT_DARK[1], PALETTE.TEXT_DARK[2]);
        }
        doc.text(lr.val, rightCardX + dualCardW - 6, lky, { align: 'right' });
        lky += 10.5;
    });

    curY += dualCardH + 6;

    // Section 07: Banking Channels & Borrowing Limits (Section 3.4)
    drawSectionBanner('07', 'BANKING FACILITIES, BORROWINGS & 26AS/AIS SCRUTINY', 'SECTION 3.4');

    const bankFacilities = vBank.facilities || [];
    if (bankFacilities.length > 0) {
        const bHeaders = [
            { label: 'FACILITY / ACCOUNT TYPE', w: 120, align: 'left' },
            { label: 'FACILITY NAME / BANK ACCOUNT', w: 160, align: 'left' },
            { label: 'CLOSING BALANCE (RS.)', w: 110, align: 'right' },
            { label: 'VERIFICATION STATUS', w: 133.28, align: 'left' }
        ];

        const bRowH = 13.5;
        doc.setFillColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
        doc.rect(marginX, curY, contentW, bRowH, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(255, 255, 255);

        let bhx = marginX;
        bHeaders.forEach(h => {
            if (h.align === 'right') {
                doc.text(h.label, bhx + h.w - 4, curY + 9.5, { align: 'right' });
            } else {
                doc.text(h.label, bhx + 4, curY + 9.5);
            }
            bhx += h.w;
        });

        curY += bRowH;

        bankFacilities.forEach((f, idx) => {
            const bg = idx % 2 === 0 ? PALETTE.WHITE : PALETTE.CARD_BG;
            doc.setFillColor(bg[0], bg[1], bg[2]);
            doc.rect(marginX, curY, contentW, bRowH, 'F');

            let bx = marginX;
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(PALETTE.TEXT_DARK[0], PALETTE.TEXT_DARK[1], PALETTE.TEXT_DARK[2]);
            doc.text(truncateStr(f.facilityType, 22), bx + 4, curY + 9.5);
            bx += bHeaders[0].w;

            doc.setFont('helvetica', 'normal');
            const asOn = formatAsOnDate(f.balanceAsOn);
            doc.text(asOn ? `${truncateStr(f.name, 24)} (as on ${asOn})` : truncateStr(f.name, 32), bx + 4, curY + 9.5);
            bx += bHeaders[1].w;

            doc.setFont('helvetica', 'bold');
            doc.text(formatInr(f.balance), bx + bHeaders[2].w - 4, curY + 9.5, { align: 'right' });
            bx += bHeaders[2].w;

            doc.setFont('helvetica', 'normal');
            doc.setTextColor(PALETTE.EMERALD_DARK[0], PALETTE.EMERALD_DARK[1], PALETTE.EMERALD_DARK[2]);
            doc.text(fitText(f.comment ? `${f.status} (${f.comment})` : f.status, bHeaders[3].w - 8), bx + 4, curY + 9.5);

            doc.setDrawColor(PALETTE.BORDER_LIGHT[0], PALETTE.BORDER_LIGHT[1], PALETTE.BORDER_LIGHT[2]);
            doc.setLineWidth(0.4);
            doc.line(marginX, curY + bRowH, pageW - marginX, curY + bRowH);

            curY += bRowH;
        });
    } else {
        const bankCardH = 20;
        doc.setFillColor(PALETTE.CARD_BG[0], PALETTE.CARD_BG[1], PALETTE.CARD_BG[2]);
        doc.roundedRect(marginX, curY, contentW, bankCardH, 2, 2, 'F');
        doc.setDrawColor(PALETTE.BORDER_LIGHT[0], PALETTE.BORDER_LIGHT[1], PALETTE.BORDER_LIGHT[2]);
        doc.setLineWidth(0.5);
        doc.roundedRect(marginX, curY, contentW, bankCardH, 2, 2, 'S');

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.8);
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text('No bank facility is recorded in this audit yet.', marginX + 8, curY + 12.5);

        drawBadge(pageW - marginX - 85, curY + 3.5, 80, 13, 'NOT STARTED', 'gray');
        curY += bankCardH;
    }

    curY += 6;

    // Section 08: ROC Charges Mapping & Sec 269SS Borrowings (Section 3.5)
    drawSectionBanner('08', 'ROC CHARGES MAPPING & SEC 269SS BORROWINGS', 'SECTION 3.5');

    const rocLoans = vRoc.loans || [];
    if (rocLoans.length > 0) {
        const rHeaders = [
            { label: 'LENDER / FACILITY', w: 120, align: 'left' },
            { label: 'CATEGORY', w: 120, align: 'left' },
            { label: 'SANCTIONED (RS.)', w: 90, align: 'right' },
            { label: 'CHARGE STATUS (CHG-1/4)', w: 110, align: 'left' },
            { label: 'SEC 269SS STATUS', w: 83.28, align: 'center' }
        ];

        const rRowH = 13.5;
        doc.setFillColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
        doc.rect(marginX, curY, contentW, rRowH, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(255, 255, 255);

        let rhx = marginX;
        rHeaders.forEach(h => {
            if (h.align === 'right') {
                doc.text(h.label, rhx + h.w - 4, curY + 9.5, { align: 'right' });
            } else if (h.align === 'center') {
                doc.text(h.label, rhx + h.w / 2, curY + 9.5, { align: 'center' });
            } else {
                doc.text(h.label, rhx + 4, curY + 9.5);
            }
            rhx += h.w;
        });

        curY += rRowH;

        rocLoans.forEach((l, idx) => {
            const bg = idx % 2 === 0 ? PALETTE.WHITE : PALETTE.CARD_BG;
            doc.setFillColor(bg[0], bg[1], bg[2]);
            doc.rect(marginX, curY, contentW, rRowH, 'F');

            let lx = marginX;
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(PALETTE.TEXT_DARK[0], PALETTE.TEXT_DARK[1], PALETTE.TEXT_DARK[2]);
            doc.text(truncateStr(l.lenderName, 22), lx + 4, curY + 9.5);
            lx += rHeaders[0].w;

            doc.setFont('helvetica', 'normal');
            doc.text(truncateStr(l.category, 24), lx + 4, curY + 9.5);
            lx += rHeaders[1].w;

            doc.setFont('helvetica', 'bold');
            doc.text(formatInrShort(l.sanctionedAmount), lx + rHeaders[2].w - 4, curY + 9.5, { align: 'right' });
            lx += rHeaders[2].w;

            doc.setFont('helvetica', 'normal');
            doc.text(fitText(l.chargeStatus, rHeaders[3].w - 8), lx + 4, curY + 9.5);
            lx += rHeaders[3].w;

            doc.setFont('helvetica', 'bold');
            doc.setTextColor(PALETTE.EMERALD_DARK[0], PALETTE.EMERALD_DARK[1], PALETTE.EMERALD_DARK[2]);
            doc.text('Banking Channel', lx + rHeaders[4].w / 2, curY + 9.5, { align: 'center' });

            doc.setDrawColor(PALETTE.BORDER_LIGHT[0], PALETTE.BORDER_LIGHT[1], PALETTE.BORDER_LIGHT[2]);
            doc.setLineWidth(0.4);
            doc.line(marginX, curY + rRowH, pageW - marginX, curY + rRowH);

            curY += rRowH;
        });
    } else {
        const rocCardH = 20;
        doc.setFillColor(PALETTE.CARD_BG[0], PALETTE.CARD_BG[1], PALETTE.CARD_BG[2]);
        doc.roundedRect(marginX, curY, contentW, rocCardH, 2, 2, 'F');
        doc.setDrawColor(PALETTE.BORDER_LIGHT[0], PALETTE.BORDER_LIGHT[1], PALETTE.BORDER_LIGHT[2]);
        doc.setLineWidth(0.5);
        doc.roundedRect(marginX, curY, contentW, rocCardH, 2, 2, 'S');

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.8);
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text('No MCA charge or Sec 269SS loan is recorded in this audit yet.', marginX + 8, curY + 12.5);

        drawBadge(pageW - marginX - 85, curY + 3.5, 80, 13, 'NOT STARTED', 'gray');
        curY += rocCardH;
    }

    curY += 6;

    // Section 09: Operational Profitability & Financial Health Ratios (Schedule III P&L)
    drawSectionBanner('09', 'OPERATIONAL PROFITABILITY & FINANCIAL HEALTH RATIOS', 'SCHEDULE III P&L');

    const profitMetrics = [
        { title: 'OPERATIONAL REVENUE', val: (profit.revenueFromOperations || vSales.booksTurnover) ? formatInrShort(profit.revenueFromOperations || vSales.booksTurnover) : NOT_YET, sub: 'Revenue from Operations' },
        { title: 'EBITDA', val: profit.ebitda ? formatInrShort(profit.ebitda) : NOT_YET, sub: 'From imported P&L' },
        { title: 'EMPLOYEE COST RATIO', val: profit.employeeCostPct ? `${profit.employeeCostPct.toFixed(1)}%` : NOT_YET, sub: 'Employee benefit %' },
        { title: 'PBT NET POSITION', val: profit.profitBeforeTax ? formatInrShort(profit.profitBeforeTax) : NOT_YET, sub: 'Profit before tax' }
    ];

    const pCardGap = 6;
    const pCardW = (contentW - pCardGap * 3) / 4;
    const pCardH = 34;

    profitMetrics.forEach((pm, idx) => {
        const px = marginX + idx * (pCardW + pCardGap);
        doc.setFillColor(PALETTE.WHITE[0], PALETTE.WHITE[1], PALETTE.WHITE[2]);
        doc.roundedRect(px, curY, pCardW, pCardH, 2, 2, 'F');
        doc.setDrawColor(PALETTE.BORDER_STRONG[0], PALETTE.BORDER_STRONG[1], PALETTE.BORDER_STRONG[2]);
        doc.setLineWidth(0.5);
        doc.roundedRect(px, curY, pCardW, pCardH, 2, 2, 'S');

        doc.setFillColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
        doc.rect(px, curY, pCardW, 2, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.2);
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text(pm.title, px + 6, curY + 10);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        if (pm.val.includes('-')) {
            doc.setTextColor(PALETTE.ROSE_RED[0], PALETTE.ROSE_RED[1], PALETTE.ROSE_RED[2]);
        } else {
            doc.setTextColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
        }
        doc.text(pm.val, px + 6, curY + 22);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.2);
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text(pm.sub, px + 6, curY + 30);
    });

    curY += pCardH + 10;

    // =========================================================================
    // PAGE 3: AUDIT EVIDENCE, OBSERVATIONS & AUDITOR'S FORMAL CERTIFICATE
    // =========================================================================

    doc.addPage();
    drawRunningHeader(3);
    curY = 40;

    // Section 10: ICAI SAs Compliance Matrix (16 Master Points)
    drawSectionBanner('10', 'STATUTORY COMPLIANCE & INTERNAL CONTROLS VERIFICATION MATRIX', 'CHECKLIST');

    const saHeaders = [
        { label: 'COMPLIANCE CHECKLIST ITEM', w: 220, align: 'left' },
        { label: 'SAMPLING & SCOPE', w: 100, align: 'left' },
        { label: 'AUDIT STATUS', w: 75, align: 'center' },
        { label: 'VERIFICATION NOTE', w: 128.28, align: 'left' }
    ];

    const saRowH = 13.5;
    doc.setFillColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
    doc.rect(marginX, curY, contentW, saRowH, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);

    let sahx = marginX;
    saHeaders.forEach(h => {
        if (h.align === 'center') {
            doc.text(h.label, sahx + h.w / 2, curY + 9.5, { align: 'center' });
        } else {
            doc.text(h.label, sahx + 4, curY + 9.5);
        }
        sahx += h.w;
    });

    curY += saRowH;

    const checklistItems = (bundle.checklists && bundle.checklists.length > 0)
        ? bundle.checklists
        : STANDARD_CHECKLIST_MASTER;

    checklistItems.forEach((item, idx) => {
        const bg = idx % 2 === 0 ? PALETTE.WHITE : PALETTE.CARD_BG;
        doc.setFillColor(bg[0], bg[1], bg[2]);
        doc.rect(marginX, curY, contentW, saRowH, 'F');

        const titleText = (item as any).itemTitle || (item as any).taskDescription || (item as any).title || 'Compliance Verification Item';
        const scopeText = (item as any).sampleChecked || (item as any).samplingScope || (item as any).category || 'Sample 20%';
        // Nothing is verified until the junior records a status: a missing status is shown as Pending
        const statusText = (item as any).status || 'Pending';
        const rawNote = (item as any).remarks || (item as any).notes || '';
        // The engine's seed remark says the row was prepared, not verified: it is not a verification note
        const notesText = rawNote && rawNote !== 'Pre-populated for verification' ? rawNote : '-';

        let sx = marginX;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(PALETTE.TEXT_DARK[0], PALETTE.TEXT_DARK[1], PALETTE.TEXT_DARK[2]);
        doc.text(fitText(titleText, saHeaders[0].w - 8), sx + 4, curY + 9.5);
        sx += saHeaders[0].w;

        doc.setFont('helvetica', 'normal');
        doc.text(fitText(scopeText, saHeaders[1].w - 8), sx + 4, curY + 9.5);
        sx += saHeaders[1].w;

        doc.setFont('helvetica', 'bold');
        if (statusText === 'Verified' || statusText === 'Compliant') {
            doc.setTextColor(PALETTE.EMERALD_DARK[0], PALETTE.EMERALD_DARK[1], PALETTE.EMERALD_DARK[2]);
        } else if (statusText === 'Discrepancy' || statusText === 'Flagged' || statusText === 'Non-Compliant') {
            doc.setTextColor(PALETTE.ROSE_RED[0], PALETTE.ROSE_RED[1], PALETTE.ROSE_RED[2]);
        } else {
            doc.setTextColor(PALETTE.AMBER_DARK[0], PALETTE.AMBER_DARK[1], PALETTE.AMBER_DARK[2]);
        }
        doc.text(statusText, sx + saHeaders[2].w / 2, curY + 9.5, { align: 'center' });
        sx += saHeaders[2].w;

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text(fitText(notesText, saHeaders[3].w - 8), sx + 4, curY + 9.5);

        doc.setDrawColor(PALETTE.BORDER_LIGHT[0], PALETTE.BORDER_LIGHT[1], PALETTE.BORDER_LIGHT[2]);
        doc.setLineWidth(0.4);
        doc.line(marginX, curY + saRowH, pageW - marginX, curY + saRowH);

        curY += saRowH;
    });

    curY += 6;

    // Section 11: Current Period Audit Observations & Management Responses
    drawSectionBanner('11', 'CURRENT PERIOD AUDIT OBSERVATIONS & MANAGEMENT RESPONSES', 'ACTIONABLE AUDIT TRAIL');

    const obsHeaders = [
        { label: 'SR / AREA', w: 60, align: 'left' },
        { label: 'SEVERITY', w: 55, align: 'center' },
        { label: 'FINDING & AUDITOR RECOMMENDATION', w: 220, align: 'left' },
        { label: 'EXPOSURE (RS.)', w: 75, align: 'right' },
        { label: 'MANAGEMENT ACTION PLAN', w: 113.28, align: 'left' }
    ];

    const obsRowH = 24;
    doc.setFillColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
    doc.rect(marginX, curY, contentW, 14, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);

    let ohx = marginX;
    obsHeaders.forEach(h => {
        if (h.align === 'right') {
            doc.text(h.label, ohx + h.w - 4, curY + 9.5, { align: 'right' });
        } else if (h.align === 'center') {
            doc.text(h.label, ohx + h.w / 2, curY + 9.5, { align: 'center' });
        } else {
            doc.text(h.label, ohx + 4, curY + 9.5);
        }
        ohx += h.w;
    });

    curY += 14;

    const obsItems = bundle.observations || [];
    obsItems.forEach((obs, idx) => {
        const bg = idx % 2 === 0 ? PALETTE.WHITE : PALETTE.CARD_BG;
        doc.setFillColor(bg[0], bg[1], bg[2]);
        doc.rect(marginX, curY, contentW, obsRowH, 'F');

        let ox = marginX;

        // Col 1: Sr & Area
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(PALETTE.TEXT_DARK[0], PALETTE.TEXT_DARK[1], PALETTE.TEXT_DARK[2]);
        doc.text(`${idx + 1}. ${(obs.sectionKey || 'AUDIT').toUpperCase()}`, ox + 4, curY + 10);
        ox += obsHeaders[0].w;

        // Col 2: Severity Badge
        const sevVar = obs.severity === 'Critical' ? 'rose' : (obs.severity === 'High' ? 'amber' : 'green');
        drawBadge(ox + 4, curY + 4, obsHeaders[1].w - 8, 14, (obs.severity || 'MEDIUM').toUpperCase(), sevVar);
        ox += obsHeaders[1].w;

        // Col 3: Finding & Recommendation (2 lines)
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
        doc.text(fitText(obs.title, obsHeaders[2].w - 8), ox + 4, curY + 9);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.2);
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text(fitText(obs.description || obs.auditorRecommendation, obsHeaders[2].w - 8), ox + 4, curY + 18);
        ox += obsHeaders[2].w;

        // Col 4: Exposure
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(PALETTE.ROSE_RED[0], PALETTE.ROSE_RED[1], PALETTE.ROSE_RED[2]);
        doc.text(formatInrShort(obs.financialExposure || 0), ox + obsHeaders[3].w - 4, curY + 11, { align: 'right' });
        ox += obsHeaders[3].w;

        // Col 5: Management Action
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.2);
        doc.setTextColor(PALETTE.ROYAL_INDIGO[0], PALETTE.ROYAL_INDIGO[1], PALETTE.ROYAL_INDIGO[2]);
        doc.text(fitText(obs.managementResponse || 'Action under review', obsHeaders[4].w - 8), ox + 4, curY + 11);

        doc.setDrawColor(PALETTE.BORDER_LIGHT[0], PALETTE.BORDER_LIGHT[1], PALETTE.BORDER_LIGHT[2]);
        doc.setLineWidth(0.4);
        doc.line(marginX, curY + obsRowH, pageW - marginX, curY + obsRowH);

        curY += obsRowH;
    });

    curY += 6;

    // Section 12: Cross-Month Work Pending List (Action Continuity Tracker)
    drawSectionBanner('12', 'CROSS-MONTH WORK PENDING LIST [ ACTION CONTINUITY TRACKER ]', 'AUDIT ACTION PLAN');

    const pendHeaders = [
        { label: 'POINT ID / ORIGIN', w: 90, align: 'left' },
        { label: 'ACTION ITEM / TITLE', w: 150, align: 'left' },
        { label: 'ASSIGNED TO', w: 90, align: 'left' },
        { label: 'TARGET DATE', w: 70, align: 'left' },
        { label: 'STATUS', w: 55, align: 'center' },
        { label: 'RESOLUTION', w: 68.28, align: 'left' }
    ];

    const pendRowH = 14;
    doc.setFillColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
    doc.rect(marginX, curY, contentW, pendRowH, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);

    let phx = marginX;
    pendHeaders.forEach(h => {
        if (h.align === 'center') {
            doc.text(h.label, phx + h.w / 2, curY + 9.5, { align: 'center' });
        } else {
            doc.text(h.label, phx + 4, curY + 9.5);
        }
        phx += h.w;
    });

    curY += pendRowH;

    const pendItems = bundle.pendingPoints || [];
    pendItems.forEach((pt, idx) => {
        const bg = idx % 2 === 0 ? PALETTE.WHITE : PALETTE.CARD_BG;
        doc.setFillColor(bg[0], bg[1], bg[2]);
        doc.rect(marginX, curY, contentW, pendRowH, 'F');

        let px = marginX;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(PALETTE.TEXT_DARK[0], PALETTE.TEXT_DARK[1], PALETTE.TEXT_DARK[2]);
        doc.text(fitText(`${pt.id} (${pt.originMonth || 'Prior'})`, pendHeaders[0].w - 8), px + 4, curY + 9.5);
        px += pendHeaders[0].w;

        doc.setFont('helvetica', 'normal');
        doc.text(fitText(pt.pointTitle, pendHeaders[1].w - 8), px + 4, curY + 9.5);
        px += pendHeaders[1].w;

        doc.text(fitText(pt.assignedTo, pendHeaders[2].w - 8), px + 4, curY + 9.5);
        px += pendHeaders[2].w;

        doc.text(fitText(pt.targetDate, pendHeaders[3].w - 8), px + 4, curY + 9.5);
        px += pendHeaders[3].w;

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(PALETTE.AMBER_DARK[0], PALETTE.AMBER_DARK[1], PALETTE.AMBER_DARK[2]);
        doc.text(pt.status || 'In Progress', px + pendHeaders[4].w / 2, curY + 9.5, { align: 'center' });
        px += pendHeaders[4].w;

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text(fitText(pt.resolutionRemarks || '-', pendHeaders[5].w - 8), px + 4, curY + 9.5);

        doc.setDrawColor(PALETTE.BORDER_LIGHT[0], PALETTE.BORDER_LIGHT[1], PALETTE.BORDER_LIGHT[2]);
        doc.setLineWidth(0.4);
        doc.line(marginX, curY + pendRowH, pageW - marginX, curY + pendRowH);

        curY += pendRowH;
    });

    curY += 8;

    // Section 13: Statutory Auditor's Verification Certificate & Stamp & Dual Signatures
    const certH = 125;
    doc.setFillColor(PALETTE.WHITE[0], PALETTE.WHITE[1], PALETTE.WHITE[2]);
    doc.roundedRect(marginX, curY, contentW, certH, 2, 2, 'F');
    doc.setDrawColor(PALETTE.ACCENT_GOLD[0], PALETTE.ACCENT_GOLD[1], PALETTE.ACCENT_GOLD[2]);
    doc.setLineWidth(0.8);
    doc.roundedRect(marginX, curY, contentW, certH, 2, 2, 'S');

    // Inner hairline frame
    doc.setDrawColor(PALETTE.BORDER_LIGHT[0], PALETTE.BORDER_LIGHT[1], PALETTE.BORDER_LIGHT[2]);
    doc.setLineWidth(0.4);
    doc.roundedRect(marginX + 2, curY + 2, contentW - 4, certH - 4, 1.5, 1.5, 'S');

    // Certificate Header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
    doc.text('13. STATUTORY AUDITOR\'S INDEPENDENT VERIFICATION CERTIFICATE', marginX + 10, curY + 13);

    // Certificate Body (Computed dynamic Y offsets preventing ANY collision)
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(PALETTE.TEXT_DARK[0], PALETTE.TEXT_DARK[1], PALETTE.TEXT_DARK[2]);
    const certText1 = isReleased
        ? `We have examined the Books of Account, GST Returns (GSTR-1/2B/3B), TDS Statements (Form 26Q/24Q), Bank Statements, and Tally Prime General Ledgers of ${truncateStr(clientLegalName, 36)} (GSTIN: ${clientGstin}) for ${periodLabel}.`
        : `Not issued: this working paper for ${truncateStr(clientLegalName, 36)} (${periodLabel}) is ${statusLabel.toLowerCase()} and has not been released.`;
    const lines1 = doc.splitTextToSize(certText1, 340);
    doc.text(lines1, marginX + 10, curY + 23);

    const nextTextY = curY + 23 + lines1.length * 8.5 + 4;
    // The true-and-fair statement is made only on a released report (same condition as the seal)
    const certText2 = isReleased
        ? 'The audit was conducted under Standards on Auditing (SAs) issued by ICAI. Reconciliations and statutory compliance statuses reflected herein present a true and fair view of the verified records.'
        : 'The audit was conducted under Standards on Auditing (SAs) issued by ICAI. No view is expressed until the report is released.';
    const lines2 = doc.splitTextToSize(certText2, 340);
    doc.text(lines2, marginX + 10, nextTextY);

    // Official Auditor's Practice Stamp (Box on the right)
    const sealX = pageW - marginX - 145;
    const sealY = curY + 10;
    const sealW = 135;
    const sealH = 38;

    doc.setFillColor(PALETTE.CARD_BG_ALT[0], PALETTE.CARD_BG_ALT[1], PALETTE.CARD_BG_ALT[2]);
    doc.roundedRect(sealX, sealY, sealW, sealH, 2, 2, 'F');
    doc.setDrawColor(PALETTE.ROYAL_INDIGO[0], PALETTE.ROYAL_INDIGO[1], PALETTE.ROYAL_INDIGO[2]);
    doc.setLineWidth(0.8);
    doc.roundedRect(sealX, sealY, sealW, sealH, 2, 2, 'S');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(PALETTE.ROYAL_INDIGO[0], PALETTE.ROYAL_INDIGO[1], PALETTE.ROYAL_INDIGO[2]);
    doc.text('AUDIT & ASSURANCE', sealX + sealW / 2, sealY + 11, { align: 'center' });
    doc.text('SERVICES PRACTICE', sealX + sealW / 2, sealY + 20, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(PALETTE.EMERALD_DARK[0], PALETTE.EMERALD_DARK[1], PALETTE.EMERALD_DARK[2]);
    doc.text('STATUTORY & INTERNAL AUDIT', sealX + sealW / 2, sealY + 28, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    if (!isReleased) doc.setTextColor(PALETTE.ROSE_DARK[0], PALETTE.ROSE_DARK[1], PALETTE.ROSE_DARK[2]);
    doc.text(isReleased ? 'RELEASED' : 'NOT YET RELEASED', sealX + sealW / 2, sealY + 35, { align: 'center' });

    // Dual Signatures at Bottom of Certificate (Clear buffer above and below)
    const sigY = Math.max(nextTextY + lines2.length * 8.5 + 10, curY + 70);

    // Maker Signature (Left)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
    doc.text('INTERNAL AUDITOR / ARTICLE ASSISTANT', marginX + 10, sigY);

    doc.setDrawColor(PALETTE.BORDER_STRONG[0], PALETTE.BORDER_STRONG[1], PALETTE.BORDER_STRONG[2]);
    doc.setLineWidth(0.5);
    doc.line(marginX + 10, sigY + 13, marginX + 170, sigY + 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
    doc.text(`Prepared By: ${articleAssistant}`, marginX + 10, sigY + 22);
    doc.text('Date: Current Audit Period', marginX + 10, sigY + 30);
    doc.text(`Status: ${statusLabel}`, marginX + 10, sigY + 38);

    // Checker Signature (Right)
    const rightSigX = marginX + 260;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
    doc.text('FOR AUDIT & ASSURANCE PRACTICE', rightSigX, sigY);
    doc.text('ENGAGEMENT ARTICLE REVIEW', rightSigX, sigY + 8);

    doc.setDrawColor(PALETTE.BORDER_STRONG[0], PALETTE.BORDER_STRONG[1], PALETTE.BORDER_STRONG[2]);
    doc.setLineWidth(0.5);
    doc.line(rightSigX, sigY + 13, rightSigX + 180, sigY + 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
    doc.text(`Engagement Lead: ${partnerSigner}`, rightSigX, sigY + 22);
    doc.text('Role: Lead Engagement Reviewer', rightSigX, sigY + 30);
    doc.text(`Engagement Ref: ${cleanRef}`, rightSigX, sigY + 38);

    curY += certH + 10;

    // ─── Two-pass footer on every page: "Page x of y" needs the final count ───
    const totalPages = doc.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i);

        doc.setDrawColor(PALETTE.BORDER_LIGHT[0], PALETTE.BORDER_LIGHT[1], PALETTE.BORDER_LIGHT[2]);
        doc.setLineWidth(0.4);
        doc.line(marginX, pageH - 23, pageW - marginX, pageH - 23);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.8);
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text('Internal review: confidential', marginX, pageH - 11);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(PALETTE.PRIMARY_NAVY[0], PALETTE.PRIMARY_NAVY[1], PALETTE.PRIMARY_NAVY[2]);
        doc.text(`${truncateStr(clientLegalName, 48)} | FY ${header.fy}`, pageW / 2, pageH - 11, { align: 'center' });

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(PALETTE.TEXT_MUTED[0], PALETTE.TEXT_MUTED[1], PALETTE.TEXT_MUTED[2]);
        doc.text(`Page ${i} of ${totalPages}`, pageW - marginX, pageH - 11, { align: 'right' });
    }

    // ─── Filename & Serialization ────────────────────────────────────────────
    const safeClient = clientLegalName.replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeMonth = (header.month || 'AUDIT').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeFy = (header.fy || 'FY').replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileName = options?.customFileName || `Monthly_Audit_Report_${safeClient}_${safeMonth}_${safeFy}.pdf`;

    if (options?.autoDownload !== false) {
        doc.save(fileName);
    }

    const blob = doc.output('blob');
    const dataUri = doc.output('datauristring');
    const base64 = dataUri.includes('base64,') ? dataUri.split('base64,')[1] : dataUri.split(',')[1] || '';

    return {
        doc,
        fileName,
        blob,
        base64
    };
}

/**
 * Convenience wrapper matching standard export function naming convention.
 * Directly triggers PDF generation and client download.
 */
export function exportMonthlyAuditToPdf(
    bundle: MonthlyAuditExportBundle,
    options: MonthlyAuditPdfOptions
): MonthlyAuditPdfResult {
    return generateMonthlyAuditPdf(bundle, options);
}

/** Async counterpart of exportMonthlyAuditToPdf: uses Inter when available. */
export function exportMonthlyAuditToPdfAsync(
    bundle: MonthlyAuditExportBundle,
    options: MonthlyAuditPdfOptions
): Promise<MonthlyAuditPdfResult> {
    return generateMonthlyAuditPdfAsync(bundle, options);
}
