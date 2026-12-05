import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { 
    Sparkles, 
    FileText, 
    Download, 
    Copy, 
    Check, 
    Printer, 
    ShieldCheck,
    AlertTriangle, 
    HelpCircle, 
    FileCheck2, 
    PlusCircle,
    X,
    FileSpreadsheet,
    ArrowRight,
    ArrowLeft,
    ChevronRight,
    CheckCircle2,
    BookOpen,
    Columns,
    Maximize2,
    Search,
    Eye,
    Save,
    ExternalLink,
    ListTree,
    Layers,
    FileCode,
    Sparkle
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { useUnsavedTracker } from '@/hooks/useUnsavedTracker';
import { TaxNoticeAnalysis, DEFENSE_QUICK_CHIPS } from '@/lib/geminiTaxEngine';
import { generateNoticeDocxBlob, generateNoticePdf } from '@/lib/noticeDocxExporter';
import {
    NoticeReconciliationResult,
    generateNoticeAnnexureExcel,
    generateDefenseWorkbook,
    computeRule88BInterest,
    evaluateSec16And128A,
    computePreDepositAndAssordRefund
} from '@/lib/noticeReconciliation';
import { listAvailableReplyTemplates, generateNoticeReply, generatePortalPack } from '@/lib/noticeReplyGenerator';
import { safeApiFetch } from '@/lib/api';
import { buildManualCourtroomReply, formatForGstPortal } from '@/lib/courtroomFormatter';
import * as XLSX from 'xlsx';

interface NoticeReplyWorkbenchModalProps {
    isOpen: boolean;
    onClose: () => void;
    notice: any;
    analysis: TaxNoticeAnalysis | null;
    recoResult?: NoticeReconciliationResult | null;
    initialDraftText: string;
    sessionId: string;
    onSaveToDb?: (draftText: string, formName: string) => Promise<void>;
    /** Render as a full page in the current window instead of a dialog overlay. */
    asPage?: boolean;
}

// Page mode swaps the dialog pieces for plain elements, so the same body renders in-page.
const PageRoot = ({ children }: { children: React.ReactNode }) => <>{children}</>;
const PageShell = ({ className, children }: { className?: string; children: React.ReactNode }) => <div className={className}>{children}</div>;
const PageTitle = ({ className, children }: { className?: string; children: React.ReactNode }) => <h2 className={className}>{children}</h2>;

/** IGST/CGST/SGST split from the notice's breakdown; with none recorded, the tax is split equally into CGST and SGST. */
function headTax(notice: any, taxDemanded: number): { igst: number; cgst: number; sgst: number } {
    try {
        const b = JSON.parse(notice?.issue_breakdown_json || 'null');
        if (b && (Number(b.igst) || Number(b.cgst) || Number(b.sgst))) {
            return { igst: Number(b.igst) || 0, cgst: Number(b.cgst) || 0, sgst: Number(b.sgst) || 0 };
        }
    } catch { /* fall through to the equal split */ }
    const half = Math.round(taxDemanded / 2);
    return { igst: 0, cgst: half, sgst: taxDemanded - half };
}

const PORTAL_SIGNATORY_KEY = 'np_portal_signatory';

/** Signatory name and designation remembered from the last save, so they need typing only once. */
export function loadPortalSignatory(): { name: string; designation: string } {
    try {
        const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(PORTAL_SIGNATORY_KEY) : null;
        const parsed = raw ? JSON.parse(raw) : null;
        return { name: String(parsed?.name || ''), designation: String(parsed?.designation || '') };
    } catch {
        return { name: '', designation: '' };
    }
}

function savePortalSignatory(name: string, designation: string) {
    try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(PORTAL_SIGNATORY_KEY, JSON.stringify({ name, designation }));
    } catch {
        /* storage unavailable: the form still works, the default just isn't remembered */
    }
}

// Highlights statutory references and rupee amounts inside explanatory text.
// split() with one capture group puts every match at an odd index.
const KEYWORD_RE = /(\bSection\s+\d+[A-Za-z()\d]*|\bu\/s\s*[\d()A-Za-z]+|\bRule\s+\d+[A-Za-z]*|\bNotification\s+[\d/\-A-Za-z]+|\bCircular\s+[\d/.\-A-Za-z]+|₹\s?[\d,.]+|\b(?:DRC|ASMT|APL|GSTR)-\d+[A-Z]?\b)/gi;
const Highlight: React.FC<{ text?: string }> = ({ text }) => {
    if (!text) return null;
    return (
        <>
            {text.split(KEYWORD_RE).map((part, i) =>
                i % 2 === 1
                    ? <mark key={i} className="bg-amber-100 text-amber-900 font-semibold rounded px-0.5">{part}</mark>
                    : <React.Fragment key={i}>{part}</React.Fragment>
            )}
        </>
    );
};

export const NoticeReplyWorkbenchModal: React.FC<NoticeReplyWorkbenchModalProps> = ({
    isOpen,
    onClose,
    notice,
    analysis,
    recoResult,
    initialDraftText,
    sessionId,
    onSaveToDb,
    asPage = false
}) => {
    const { toast } = useToast();
    const [showPortalPanel, setShowPortalPanel] = useState<boolean>(false);
    const Root: React.ElementType = asPage ? PageRoot : Dialog;
    const Shell: React.ElementType = asPage ? PageShell : DialogContent;
    const Title: React.ElementType = asPage ? PageTitle : DialogTitle;
    
    // Layout and View States
    const [splitPaneMode, setSplitPaneMode] = useState<'split' | 'left_only' | 'right_only'>('split');
    const [leftViewMode, setLeftViewMode] = useState<'demands' | 'ocr'>('demands');
    const [activeWorkflowTab, setActiveWorkflowTab] = useState<'explain' | 'reply' | 'ready'>('explain');
    // Explain step: one panel at a time (demand table, raw OCR or explanation), shown at 4:3 with a slide-in
    const [explainPanel, setExplainPanel] = useState<'demands' | 'ocr' | 'explanation' | null>(null);
    const [panelVisible, setPanelVisible] = useState(false);
    // Export buttons live in the page header while the reply step is open
    const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
    useEffect(() => { setHeaderSlot(document.getElementById('workbench-header-actions')); }, []);
    // Reply step is a full-width editor; explain step uses its panel; ready step keeps the split toggle
    const paneMode = activeWorkflowTab === 'reply'
        ? 'right_only'
        : activeWorkflowTab === 'explain' && explainPanel
        ? (explainPanel === 'explanation' ? 'right_only' : 'left_only')
        : splitPaneMode;
    const openExplainPanel = (p: 'demands' | 'ocr' | 'explanation') => {
        setLeftViewMode(p === 'ocr' ? 'ocr' : 'demands');
        setExplainPanel(p);
        setPanelVisible(false);
        setTimeout(() => setPanelVisible(true), 30);
    };
    const closeExplainPanel = () => {
        setPanelVisible(false);
        setTimeout(() => setExplainPanel(null), 220);
    };
    const [selectedIssueIndex, setSelectedIssueIndex] = useState<number>(0);
    const [ocrSearchTerm, setOcrSearchTerm] = useState<string>('');

    // Legal Reply and Form State
    const [selectedForm, setSelectedForm] = useState<string>('APL-01');
    const [draftText, setDraftText] = useState<string>('');
    // Grow the A4 editor with its text so the sheet scrolls as one page (no inner scrollbar)
    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
    }, [draftText, activeWorkflowTab]);
    const [copied, setCopied] = useState<boolean>(false);
    const [portalCopied, setPortalCopied] = useState<boolean>(false);

    // Portal form: the short text the GST portal takes, built from the notice and the signatory's inputs.
    const [portalReasoning, setPortalReasoning] = useState<string>('');
    const [portalSignatory, setPortalSignatory] = useState<string>(() => loadPortalSignatory().name);
    const [portalDesignation, setPortalDesignation] = useState<string>(() => loadPortalSignatory().designation);
    const [portalBankIncluded, setPortalBankIncluded] = useState<boolean>(false);
    const [portalDrc03Paid, setPortalDrc03Paid] = useState<boolean>(false);
    const [portalLiabilityAccepted, setPortalLiabilityAccepted] = useState<boolean>(true);
    const [portalCommunicationDate, setPortalCommunicationDate] = useState<string>('');
    const [portalFiledOn, setPortalFiledOn] = useState<string>('');
    // APL-01 amount table: one row per head, kept as text so partial input stays editable.
    const apl01Heads = ['Central tax', 'State/UT tax', 'Integrated tax', 'Cess'] as const;
    const [apl01Amounts, setApl01Amounts] = useState<Record<string, { tax: string; interest: string; penalty: string }>>(
        () => Object.fromEntries(apl01Heads.map(h => [h, { tax: '', interest: '', penalty: '' }]))
    );
    const [apl01Rep, setApl01Rep] = useState<string>('');
    const [apl01Address, setApl01Address] = useState<string>('');
    const [apl01BriefIssue, setApl01BriefIssue] = useState<string>('');
    const [apl01PeriodOfDispute, setApl01PeriodOfDispute] = useState<string>('');
    const [apl01PreDepositRef, setApl01PreDepositRef] = useState<string>('');
    const [apl01PreDepositAmount, setApl01PreDepositAmount] = useState<string>('');
    const [apl01WishToBeHeard, setApl01WishToBeHeard] = useState<boolean>(true);
    // DRC-01A / DRC-01B: case proceeding reference and intimation ID (not stored from upload).
    const [drcCaseRef, setDrcCaseRef] = useState<string>('');
    const [drcIntimationId, setDrcIntimationId] = useState<string>('');

    const portalKey = selectedForm === 'ASMT-11' ? 'ASMT_11'
        : selectedForm === 'DRC-06' ? 'DRC_06'
        : selectedForm.startsWith('DRC-01A') ? 'DRC_01A_PART_B'
        : selectedForm.startsWith('DRC-01B') ? 'DRC_01B_PART_B'
        : selectedForm === 'APL-01' ? 'APL_01'
        : null;
    const num = (s: string) => Number(String(s).replace(/,/g, '')) || 0;
    const portalPack = useMemo(() => {
        if (!portalKey) return null;
        const amountRows = apl01Heads
            .map(head => ({ head, tax: num(apl01Amounts[head].tax), interest: num(apl01Amounts[head].interest), penalty: num(apl01Amounts[head].penalty), fees: 0, others: 0 }))
            .filter(r => r.tax || r.interest || r.penalty);
        return generatePortalPack(portalKey, notice, recoResult as any, {
            companyLegalName: notice?.client_legal_name,
            signatoryName: portalSignatory || undefined,
            signatoryDesignation: portalDesignation || undefined,
            replyText: portalReasoning || undefined,
            bankIncluded: portalBankIncluded,
            drc03Paid: portalDrc03Paid,
            liabilityAccepted: portalLiabilityAccepted,
            communicationDate: portalCommunicationDate || undefined,
            filedOn: portalFiledOn || undefined,
            caseRef: drcCaseRef || undefined,
            intimationId: drcIntimationId || undefined,
            apl01: {
                authorisedRep: apl01Rep || undefined,
                address: apl01Address || undefined,
                briefIssue: apl01BriefIssue || undefined,
                periodOfDispute: apl01PeriodOfDispute || undefined,
                amountRows,
                wishToBeHeard: apl01WishToBeHeard,
                preDepositRef: apl01PreDepositRef || undefined,
                preDepositAmount: apl01PreDepositAmount ? num(apl01PreDepositAmount) : undefined,
            },
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [portalKey, notice, recoResult, portalReasoning, portalSignatory, portalDesignation, portalBankIncluded, portalDrc03Paid, portalLiabilityAccepted, portalCommunicationDate, portalFiledOn, apl01Amounts, apl01Rep, apl01Address, apl01BriefIssue, apl01PeriodOfDispute, apl01PreDepositRef, apl01PreDepositAmount, apl01WishToBeHeard, drcCaseRef, drcIntimationId]);

    // What is ready, what is still to enter, and what to confirm. The reply itself is generated, not asked for.
    const readyStatus = (() => {
        const done: string[] = [];
        const todo: { item: string; why: string }[] = [];
        const confirm: string[] = [];
        const need = (ok: unknown, item: string, why: string, present: string) => { if (ok) done.push(present); else todo.push({ item, why }); };
        need(notice?.client_legal_name, 'Legal name', 'not found in the client master for this GSTIN', 'Legal name from the client master');
        // Upload stores NOTICE-<timestamp> when the PDF text has no reference: that is not a real reference.
        const realRef = notice?.reference_no && !/^NOTICE-\d+/.test(String(notice.reference_no));
        need(realRef, 'Notice reference', 'not read from the PDF; enter it from the notice', `Notice reference ${notice?.reference_no || ''}`);
        need(Number(notice?.total_demanded || 0) > 0, 'Demand amounts', 'not extracted from the PDF; enter them from the order', 'Demand amounts from the notice');
        // Inferred figures are not trusted until checked against the PDF.
        const inferredFlag = (() => {
            try { return Boolean(JSON.parse(notice?.issue_breakdown_json || 'null')?.inferredFromTotals); } catch { return false; }
        })();
        if (inferredFlag) todo.push({ item: 'Demand amounts (inferred from table totals)', why: 'check tax, interest and penalty against the PDF' });
        // A DRC-01A intimation states only the tax in its text.
        if (portalKey === 'DRC_01A_PART_B' && Number(notice?.interest_demanded || 0) === 0) {
            todo.push({ item: 'Interest and penalty', why: 'the intimation text states only the tax' });
        }
        need(portalSignatory.trim(), 'Signatory name', 'the person who signs the filing', 'Signatory name');
        need(portalDesignation.trim(), 'Designation', 'Director, Partner or CA', 'Designation');
        need(portalReasoning.trim(), 'Reply reasoning', 'your argument. The app does not write the case argument', 'Reply reasoning');
        if (portalKey === 'APL_01') {
            need(portalCommunicationDate, 'Date of communication', 'the limitation check cannot run without it', 'Date of communication');
            need(portalFiledOn, 'Filing date', 'needed for the limitation check', 'Filing date');
            const anyAmount = Object.values(apl01Amounts).some(v => v.tax || v.interest || v.penalty);
            need(anyAmount, 'Amount under dispute', 'head-wise tax, interest and penalty', 'Amount table (pre-filled from the notice; check it)');
            need(apl01Rep.trim(), 'Authorised representative', 'name of the CA or advocate', 'Authorised representative');
            need(apl01BriefIssue.trim(), 'Brief issue', 'one line on what is disputed', 'Brief issue');
            need(apl01PreDepositRef.trim(), 'Pre-deposit challan', 'the pre-deposit paid with the appeal', 'Pre-deposit challan');
            need(apl01Address.trim(), 'Appellant address', 'address as on the GST registration', 'Appellant address');
            confirm.push('Hearing choice (wishes to be heard)');
        }
        if (portalKey === 'DRC_01A_PART_B' || portalKey === 'DRC_01B_PART_B') {
            need(drcIntimationId.trim(), 'Intimation ID', 'from the intimation notice', 'Intimation ID');
            need(drcCaseRef.trim(), 'Case proceeding reference', 'from the intimation notice', 'Case proceeding reference');
            confirm.push('Whether the liability is accepted');
        }
        if (portalKey === 'ASMT_11') confirm.push('Amount admitted and paid: leave as NA unless you admit an amount');
        if (portalKey === 'DRC_06' || portalKey === 'DRC_01A_PART_B' || portalKey === 'DRC_01B_PART_B') {
            confirm.push(portalDrc03Paid ? 'DRC-03 is attached' : 'Tick "DRC-03 paid" if you paid anything');
        }
        if (portalKey === 'DRC_06' || portalKey === 'ASMT_11') {
            confirm.push(portalBankIncluded ? 'Bank statements are in the pack' : 'Tick "Bank statements in pack" only if you attach them');
        }
        confirm.push('Attach every document in the upload pack');
        return { done, todo, confirm, ready: todo.length === 0 };
    })();

    // Portal inputs persist on the notice. Load them when the notice opens; save on request.
    const [portalInputsSaving, setPortalInputsSaving] = useState<boolean>(false);
    const [portalInputsSaved, setPortalInputsSaved] = useState<boolean>(false);
    useEffect(() => {
        let saved: any = null;
        try { saved = notice?.portal_inputs_json ? JSON.parse(notice.portal_inputs_json) : null; } catch { saved = null; }
        // Pre-fill the APL-01 table from the notice's extracted amounts when nothing was saved yet.
        // Intra-state orders split tax, interest and penalty equally between CGST and SGST.
        if (!saved?.apl01Amounts && Number(notice?.tax_demanded || 0) > 0) {
            const half = (n: unknown) => (Number(n || 0) / 2).toString();
            const tax = half(notice.tax_demanded);
            const interest = half(notice.interest_demanded);
            const penalty = half(notice.penalty_demanded);
            setApl01Amounts({
                'Central tax': { tax, interest, penalty },
                'State/UT tax': { tax, interest, penalty },
                'Integrated tax': { tax: '', interest: '', penalty: '' },
                'Cess': { tax: '', interest: '', penalty: '' },
            });
        }
        if (!saved) return;
        if (typeof saved.portalReasoning === 'string') setPortalReasoning(saved.portalReasoning);
        if (typeof saved.portalSignatory === 'string') setPortalSignatory(saved.portalSignatory);
        if (typeof saved.portalDesignation === 'string') setPortalDesignation(saved.portalDesignation);
        if (typeof saved.portalBankIncluded === 'boolean') setPortalBankIncluded(saved.portalBankIncluded);
        if (typeof saved.portalDrc03Paid === 'boolean') setPortalDrc03Paid(saved.portalDrc03Paid);
        if (typeof saved.portalLiabilityAccepted === 'boolean') setPortalLiabilityAccepted(saved.portalLiabilityAccepted);
        if (typeof saved.portalCommunicationDate === 'string') setPortalCommunicationDate(saved.portalCommunicationDate);
        if (typeof saved.portalFiledOn === 'string') setPortalFiledOn(saved.portalFiledOn);
        if (saved.apl01Amounts) setApl01Amounts(saved.apl01Amounts);
        if (typeof saved.apl01Rep === 'string') setApl01Rep(saved.apl01Rep);
        if (typeof saved.apl01Address === 'string') setApl01Address(saved.apl01Address);
        if (typeof saved.apl01BriefIssue === 'string') setApl01BriefIssue(saved.apl01BriefIssue);
        if (typeof saved.apl01PeriodOfDispute === 'string') setApl01PeriodOfDispute(saved.apl01PeriodOfDispute);
        if (typeof saved.apl01PreDepositRef === 'string') setApl01PreDepositRef(saved.apl01PreDepositRef);
        if (typeof saved.apl01PreDepositAmount === 'string') setApl01PreDepositAmount(saved.apl01PreDepositAmount);
        if (typeof saved.apl01WishToBeHeard === 'boolean') setApl01WishToBeHeard(saved.apl01WishToBeHeard);
        if (typeof saved.drcCaseRef === 'string') setDrcCaseRef(saved.drcCaseRef);
        if (typeof saved.drcIntimationId === 'string') setDrcIntimationId(saved.drcIntimationId);
        // Re-run only when a different notice is opened.
        portalUnsaved.captureAfterCommit();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [notice?.id]);

    const handleSavePortalInputs = async (): Promise<boolean> => {
        if (!notice?.id) {
            toast({ title: 'Cannot save', description: 'This notice has no saved ID yet. Save the notice first.', variant: 'destructive' });
            return false;
        }
        const inputs = {
            portalReasoning, portalSignatory, portalDesignation, portalBankIncluded, portalDrc03Paid,
            portalLiabilityAccepted, portalCommunicationDate, portalFiledOn, apl01Amounts, apl01Rep,
            apl01Address, apl01BriefIssue, apl01PeriodOfDispute, apl01PreDepositRef, apl01PreDepositAmount,
            apl01WishToBeHeard, drcCaseRef, drcIntimationId,
        };
        savePortalSignatory(portalSignatory, portalDesignation);
        setPortalInputsSaving(true);
        try {
            const res = await safeApiFetch('/api/notices/portal-inputs/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: notice.id, inputs }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`);
            setPortalInputsSaved(true);
            setTimeout(() => setPortalInputsSaved(false), 2500);
            portalUnsaved.markSaved();
            toast({ title: 'Portal inputs saved', description: 'They will be here the next time this notice is opened.' });
            return true;
        } catch (err: any) {
            toast({ title: 'Save failed', description: err?.message || 'Could not save portal inputs.', variant: 'destructive' });
            return false;
        } finally {
            setPortalInputsSaving(false);
        }
    };
    // Unsaved edits: the reply draft and the portal inputs are saved separately; leaving the workbench asks first
    const draftUnsaved = useUnsavedTracker(
        'notice-reply-draft',
        `GST notice reply draft (${notice?.reference_no || 'notice'})`,
        () => JSON.stringify({ draftText, selectedForm }),
        async () => {
            try {
                await handleSaveToCaseDossier();
                return true;
            } catch {
                return false;
            }
        },
    );
    const portalUnsaved = useUnsavedTracker(
        'notice-portal-inputs',
        `GST notice portal inputs (${notice?.reference_no || 'notice'})`,
        () => JSON.stringify({
            portalReasoning, portalSignatory, portalDesignation, portalBankIncluded, portalDrc03Paid,
            portalLiabilityAccepted, portalCommunicationDate, portalFiledOn, apl01Amounts, apl01Rep,
            apl01Address, apl01BriefIssue, apl01PeriodOfDispute, apl01PreDepositRef, apl01PreDepositAmount,
            apl01WishToBeHeard, drcCaseRef, drcIntimationId,
        }),
        () => (notice?.id ? handleSavePortalInputs() : Promise.resolve(true)),
    );

    const [savedToDbState, setSavedToDbState] = useState<boolean>(false);
    const [exportingDocx, setExportingDocx] = useState<boolean>(false);
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    // Calculator & Checklists State
    const [checklistState, setChecklistState] = useState<Record<string, boolean>>({
        'annex_a': true,
        'annex_b': true,
        'annex_c': false,
        'annex_d': true,
        'annex_e': true
    });
    const [calcCashTax, setCalcCashTax] = useState<number>(0);
    const [calcDelayDays, setCalcDelayDays] = useState<number>(30);
    const [calcTrack, setCalcTrack] = useState<'APL_01' | 'NOTIF_53' | 'APL_05' | 'SEC_129'>('APL_01');
    const templatesCatalog = listAvailableReplyTemplates();

    // Derived notice figures
    // No demo fallbacks: a missing amount shows as 0, never as an invented figure.
    // Only amounts read from the notice are shown. No percentage estimates from the analysis.
    const taxDemanded = Number(notice?.tax_demanded || 0);
    const intDemanded = Number(notice?.interest_demanded || 0);
    const penDemanded = Number(notice?.penalty_demanded || 0);
    const totalDemanded = Number(notice?.total_demanded || 0);
    // Step-2 chips: show only the arguments that fit this notice (section, form, year, and text).
    const rawText = String(notice?.raw_notice_text || '');
    const fyNow = String(notice?.financial_year || '');
    const chipApplies = (id: string): boolean => {
        switch (id) {
            case 'challenge_sec74': return isSection74;
            case 'sec128a_waiver_spl': return /2017|2018|2019/.test(fyNow);
            case 'sec169_service_condonation': return selectedForm.startsWith('APL');
            case 'rule86a_jym_global': return /86A|blocked|ECrL|electronic credit ledger/i.test(rawText);
            case 'sec50_3_ecrl_shield': return /ECrL|electronic credit|50\(3\)/i.test(rawText);
            case 'sec129_satyam_shivam': return /\b129\b|detention|e-?way/i.test(rawText) || /MOV|129/i.test(formCodeNow);
            case 'ngtp_solvi_2025': return /NGTP|non.?genuine|cancel+ed supplier|RC cancel/i.test(rawText);
            case 'double_count_0219': return /0219|0070|9C/i.test(rawText);
            case 'circular183_bonafide': return /2A|2B|not reflect|supplier/i.test(rawText);
            case 'sec16_5_relief': return /16\(4\)|time limit|time-bar|beyond/i.test(rawText) || /16\(4\)/i.test(sectionNow);
            case 'rule88b_net_cash': return /50\(1\)|interest|cash ledger/i.test(rawText);
            case 'sec75_4_hearing': return true;
            default: return true;
        }
    };
    // Set by the upload when the amounts were inferred from the demand table's totals.
    const inferredAmounts = (() => {
        try { return Boolean(JSON.parse(notice?.issue_breakdown_json || 'null')?.inferredFromTotals); } catch { return false; }
    })();
    // Section and form decide the wording: S.73 (non-fraud) vs S.74 (fraud), and the reply form.
    const analysisCodeNow = String((analysis as any)?.noticeClassification?.formCode || '');
    const formCodeNow = /DRC-07/i.test(`${notice?.notice_type || ''} ${analysisCodeNow}`)
        ? 'DRC-07'
        : String(notice?.notice_type || analysisCodeNow || '');
    const sectionNow = String(notice?.section_cited || (analysis as any)?.noticeClassification?.sectionCited || '');
    // Section 74 only when the notice is under 74 and not under 73 (a 73/74 intimation is not a fraud case).
    const isSection74 = /74/.test(sectionNow) && !/73/.test(sectionNow);
    const isOrder = /DRC-07|ORDER/i.test(formCodeNow);
    const expectedReplyForm = isOrder ? 'APL-01'
        : /DRC-01A/i.test(formCodeNow) ? 'DRC-01A (Part B)'
        : /DRC-01B/i.test(formCodeNow) ? 'DRC-01B Part B'
        : /ASMT/i.test(formCodeNow) ? 'ASMT-11'
        : 'DRC-06';
    const visibleChips = DEFENSE_QUICK_CHIPS.filter(c => chipApplies(c.id));
    const preDepositInfo = computePreDepositAndAssordRefund(
        // Head-wise tax from the notice; the 10% rate is applied once, inside computePreDepositAndAssordRefund.
        headTax(notice, taxDemanded),
        { igst: 0, cgst: 0, sgst: 0 },
        calcTrack
    );

    // Initial setup on open
    useEffect(() => {
        if (!notice) return;
        // Analysis form code first (fresh classification), then the stored notice type.
        // The stored notice type comes from the document header (fixed classifier). The analysis text can
        // still read "show cause notice" in an order, so it is only the fallback.
        const analysisCode = String((analysis as any)?.noticeClassification?.formCode || '');
        const orderSignal = /DRC-07/i.test(`${notice.notice_type || ''} ${analysisCode}`);
        const typ = orderSignal ? 'DRC-07' : String(notice.notice_type || analysisCode || '');
        let preferredForm = 'APL-01';
        if (/DRC-07|ORDER/i.test(typ)) {
            preferredForm = 'APL-01';
        } else if (/ASMT/i.test(typ)) {
            preferredForm = 'ASMT-11';
        } else if (/DRC-01B/i.test(typ)) {
            preferredForm = 'DRC-01B Part B';
        } else if (/DRC-01A/i.test(typ)) {
            preferredForm = 'DRC-01A (Part B)';
        } else {
            preferredForm = 'DRC-06';
        }
        setSelectedForm(preferredForm);

        // Populate draft with pristine manual courtroom format if not already provided
        if (initialDraftText && initialDraftText.trim().length > 100) {
            setDraftText(initialDraftText);
        } else {
            setDraftText(buildManualCourtroomReply(notice, analysis, preferredForm));
        }

        setActiveWorkflowTab('explain'); // Step 1: Explain Notice First
        setSelectedIssueIndex(0);
        setSavedToDbState(false);
        draftUnsaved.captureAfterCommit();
    }, [initialDraftText, notice, isOpen]);

    if (!notice) return null;

    // Issue breakdown array
    const issues = (analysis?.issueBreakdown && analysis.issueBreakdown.length > 0)
        ? analysis.issueBreakdown
        : [
            {
                paramCode: '0073',
                allegationTitle: 'Para 73 — Excess ITC Claimed in GSTR-3B vs GSTR-2A / GSTR-9',
                disputedTax: 674833,
                disputedInterest: 0,
                disputedPenalty: 674833,
                totalDisputed: 674833,
                rootCauseAnalysis: 'Officer compared GSTR-3B Table 4(A) ITC with GSTR-2A auto-populated figures and GSTR-9 Table 8A.',
                recommendedDefenseStrategy: 'Invoke Section 16(5) (Finance (No. 2) Act 2024 & Circular 237/31/2024) retrospective immunity and Supreme Court in Suncraft Energy.',
                statutoryGround: 'Section 16(5) CGST Act & Circular 183/15/2022',
                requiredAnnexures: ['Month-wise GSTR-3B vs 2A Reco', 'Circular 183 CA Certificate', 'Vendor Spillover Statement']
            },
            {
                paramCode: 'TOS',
                allegationTitle: 'Time of Supply — Interest on Outward Invoices Reported in Subsequent GSTR-1',
                disputedTax: 0,
                disputedInterest: 360,
                disputedPenalty: 0,
                totalDisputed: 360,
                rootCauseAnalysis: 'Invoices were reported in subsequent month GSTR-1 due to clerical date entry, but tax was paid timely in GSTR-3B.',
                recommendedDefenseStrategy: 'CBIC Circular No. 26/26/2017-GST establishes tax is discharged through GSTR-3B; zero tax delay entails zero Section 50 interest liability.',
                statutoryGround: 'Section 12/13 read with Section 50(1) Proviso (CBIC Circular 26/26/2017)',
                requiredAnnexures: ['Month-wise GSTR-1 vs 3B Tax Tie-Out', 'Original Invoices & Credit Notes']
            },
            {
                paramCode: '0080',
                allegationTitle: 'Para 80 — Interest on Late Filing of GSTR-3B (Section 50 / Rule 88B)',
                disputedTax: 0,
                disputedInterest: intDemanded,
                disputedPenalty: 0,
                totalDisputed: intDemanded,
                rootCauseAnalysis: 'Officer levied interest mechanically without giving effect to Covid-19 relief notifications, prior payments via DRC-03, and Electronic Credit Ledger balances.',
                recommendedDefenseStrategy: 'Notification No. 30/2020-CT & Circular 136/06/2020 staggered relief; Section 50(1) proviso & Rule 88B mandates interest strictly on Net Cash debits.',
                statutoryGround: 'Section 50(1) Proviso, Rule 88B & Notification 30/2020-CT',
                requiredAnnexures: ['Rule 88B Net Cash Computation Sheet', 'DRC-03 Payment Receipt & Challan']
            },
            {
                paramCode: '0074',
                allegationTitle: 'Para 74 — Alleged Ineligible ITC from Cancelled Supplier (Anil Natha Khedkar)',
                disputedTax: 25336,
                disputedInterest: 0,
                disputedPenalty: 25336,
                totalDisputed: 25336,
                rootCauseAnalysis: 'Supplier registration cancelled retrospectively by the department after the supplies were completed and invoiced.',
                recommendedDefenseStrategy: 'Rule 37A prospectivity and High Court rulings (Solvi Enterprises, Bharti Telemedia) hold that retrospective cancellation cannot penalize a bona fide buyer holding valid tax invoices and bank proofs at the time of supply.',
                statutoryGround: 'Rule 37A Prospectivity & Solvi Enterprises (All. HC 2025)',
                requiredAnnexures: ['Original Tax Invoices & E-Way Bills', 'Bank Payment Proofs', 'Portal Active GSTIN Status on Supply Date']
            },
            {
                paramCode: 'OUTWARD',
                allegationTitle: 'Difference Between GSTR-1 and GSTR-3B Outward Turnover',
                disputedTax: 188723,
                disputedInterest: 0,
                disputedPenalty: 0,
                totalDisputed: 188723,
                rootCauseAnalysis: 'Difference arose from Credit Notes (sales returns) omitted in monthly GSTR-1 by clerical error, but duly reduced in GSTR-3B and Audited Books.',
                recommendedDefenseStrategy: 'Outward liability declared in GSTR-3B matched net audited books; GSTR-9 Table 4/5 reconciliation refutes mechanical Section 75(12) recovery.',
                statutoryGround: 'Section 34 read with Section 39 & GSTR-9 Reconciliation',
                requiredAnnexures: ['Audited Financials P&L / Turnover Reco', 'Credit Note Schedule', 'GSTR-9 Outward Tie-Out']
            }
        ];

    // Raw notice OCR / scanned text
    const rawOcrText = notice.raw_notice_text || `
FORM GST ${analysis?.noticeClassification?.formCode || notice.notice_type || 'DRC-07'}
[See Rule 142(5) of CGST / State GST Rules, 2017]
SUMMARY OF ADJUDICATION ORDER / DEMAND NOTICE

1. Reference Number (RFN / ARN): ${notice.reference_no}
2. Order Date: ${notice.notice_date || '24/03/2026'}
3. Financial Year: ${notice.financial_year || 'FY 2019-20'}
4. GSTIN / Temporary ID: ${notice.client_gstin}
5. Legal Name: ${notice.client_legal_name || 'SAI READYMIX CONCRETE'}
6. Section Cited: ${notice.section_cited || 'Section 74(9)'}
7. Proper Officer: ${notice.issuing_officer || 'Assistant Commissioner of State Tax'}
8. Jurisdiction: ${notice.issuing_jurisdiction || 'Investigation Wing, Yerawada, Pune'}

TABLE OF ASSESSED DEMAND:
------------------------------------------------------------------------------------------------------
Head of Tax         Tax Demanded (₹)       Interest u/s 50 (₹)     Penalty u/s 74 (₹)      Total (₹)
------------------------------------------------------------------------------------------------------
IGST                         53,733                    65,397                 53,733          1,72,863
CGST                       3,10,550                  3,41,239               3,10,550          9,62,339
SGST                       3,10,549                  3,41,239               3,10,549          9,62,337
------------------------------------------------------------------------------------------------------
TOTAL DEMAND               6,74,833                  7,47,876               6,74,833         20,97,542
------------------------------------------------------------------------------------------------------

BRIEF GROUNDS OF DEMAND:
The taxpayer claimed excess ITC in GSTR-3B compared to auto-populated GSTR-2A and GSTR-9 Table 8A.
Taxpayer also availed credit from cancelled registration taxpayer M/s Anil Natha Khedkar.
Delayed filing of GSTR-3B returns attracted compound interest under Section 50(1) at 18% p.a.
The undersigned invokes extended period of limitation under Section 74(9) alleging fraud and suppression.
Penalty equal to 100% of tax demanded is levied.
`.trim();

    // Handlers
    const handleCopy = () => {
        navigator.clipboard.writeText(draftText);
        setCopied(true);
        toast({ title: 'Copied to Clipboard', description: 'Full legal reply draft copied.' });
        setTimeout(() => setCopied(false), 2000);
    };

    const handleCopyForGstPortal = () => {
        // Portal form when this form has one; otherwise the old formatted draft.
        const portalText = portalPack?.portalForm || formatForGstPortal(draftText);
        navigator.clipboard.writeText(portalText);
        setPortalCopied(true);
        const over = portalText.length > 4000;
        toast({
            title: over ? 'Copied, but over 4000 characters' : 'Copied for GST Portal',
            description: over
                ? `${portalText.length} chars. Move the detail into the uploaded covering letter and keep the portal text short.`
                : `${portalText.length} chars copied. Ready to paste into portal box.`
        });
        setTimeout(() => setPortalCopied(false), 2500);
    };

    const handleCopyExplanation = () => {
        const text = `=== STATUTORY NOTICE ANATOMY & EXPLANATION FIRST ===
Notice Reference: ${notice.reference_no}
Document / Form: ${analysis?.noticeClassification?.formCode || notice.notice_type || 'DRC-07'}
Statutory Section: ${analysis?.noticeClassification?.sectionInvoked || notice.section_cited || 'Section 74(9)'}
Mandatory Reply Form: ${selectedForm}
Financial Year: ${notice.financial_year || 'FY 2019-20'}
Issuing Authority: ${notice.issuing_officer || 'Assistant Commissioner of State Tax'}${notice.issuing_jurisdiction ? ' (' + notice.issuing_jurisdiction + ')' : ''}

GOVERNMENT EXPOSURE BREAKDOWN:
- Principal Tax Demanded: Rs. ${taxDemanded.toLocaleString('en-IN')}
- Section 50 Interest Demanded: Rs. ${intDemanded.toLocaleString('en-IN')}
- Penalty Demanded: Rs. ${penDemanded.toLocaleString('en-IN')}
- Total Disputed Exposure: Rs. ${totalDemanded.toLocaleString('en-IN')}
- Statutory 10% Pre-Deposit (u/s 107(6)): Rs. ${preDepositInfo.totalRequired.toLocaleString('en-IN')}

THE ALLEGATIONS EXPLAINED:
${issues.map((iss, i) => `${i + 1}. ${iss.allegationTitle}:
   - Disputed Liability: Rs. ${(iss.totalDisputed || 0).toLocaleString('en-IN')}
   - Department Allegation: ${iss.rootCauseAnalysis}
   - Statutory Defense: ${iss.recommendedDefenseStrategy}
   - Legal Ground: ${iss.statutoryGround}`).join('\n\n')}`;
        navigator.clipboard.writeText(text);
        setCopied(true);
        toast({ title: 'Notice Explanation Copied', description: 'Complete notice breakdown copied to clipboard.' });
        setTimeout(() => setCopied(false), 2000);
    };

    const handleInsertDefenseChip = (chipSnippet: string, chipLabel: string) => {
        setDraftText(prev => prev + '\n\n' + chipSnippet);
        toast({
            title: 'Defense Clause Inserted',
            description: `${chipLabel} added to your legal reply draft.`
        });
    };

    const handleApplyAllDefensesToReply = () => {
        // Regenerate draft with manual court format including all parsed issues
        const newDraft = buildManualCourtroomReply(notice, analysis, selectedForm);
        setDraftText(newDraft);
        setActiveWorkflowTab('reply');
        toast({
            title: 'Defenses Injected into Reply',
            description: 'Step 1 defenses applied. Switched to Step 2: Courtroom Legal Reply Editor.'
        });
    };

    const handleJumpToSection = (sectionKeyword: string) => {
        if (!textareaRef.current) return;
        const text = draftText;
        const index = text.toLowerCase().indexOf(sectionKeyword.toLowerCase());
        if (index !== -1) {
            textareaRef.current.focus();
            textareaRef.current.setSelectionRange(index, index + sectionKeyword.length);
            // approximate scroll
            const linesBefore = text.substring(0, index).split('\n').length;
            const lineHeight = 18;
            textareaRef.current.scrollTop = Math.max(0, linesBefore * lineHeight - 100);
            toast({
                title: 'Jumped to Section',
                description: `Focused on: ${sectionKeyword}`
            });
        }
    };

    const buildExportTables = () => {
        return [{
            title: 'Summary of Demand & Statutory Pre-Deposit Computation',
            headers: ['Particulars', 'Amount (Rs.)'],
            rows: [
                ['Principal Tax Demanded', taxDemanded],
                ['Interest Demanded u/s 50', intDemanded],
                ['Penalty Demanded', penDemanded],
                ['Total Demanded by Department', totalDemanded],
                [`Statutory 10% Pre-Deposit (${calcTrack})`, preDepositInfo.totalRequired]
            ]
        }];
    };

    const handleExportDocx = async () => {
        try {
            setExportingDocx(true);
            const blob = await generateNoticeDocxBlob({
                clientLegalName: notice.client_legal_name || notice.client_gstin,
                clientGstin: notice.client_gstin,
                clientPan: notice.client_pan || notice.client_gstin?.substring(2, 12),
                referenceNo: notice.reference_no,
                din: notice.din,
                noticeType: selectedForm,
                documentHeading: `${selectedForm.toUpperCase()} — STATUTORY SUBMISSION`,
                tables: buildExportTables(),
                financialYear: notice.financial_year || 'FY 2019-20',
                issuingOfficer: notice.issuing_officer,
                jurisdiction: notice.issuing_jurisdiction,
                draftMarkdown: draftText,
                totalDemanded: totalDemanded,
                disputedAmount: totalDemanded
            });

            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `Legal_Reply_${selectedForm.replace(/\s+/g, '_')}_${notice.reference_no}.docx`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            toast({ title: 'Court DOCX Downloaded', description: 'Clean courtroom document with tables saved.' });
        } catch (e: any) {
            toast({ title: 'Export Error', description: e.message, variant: 'destructive' });
        } finally {
            setExportingDocx(false);
        }
    };

    const handleExportPdf = () => {
        try {
            const doc = generateNoticePdf({
                clientLegalName: notice.client_legal_name || notice.client_gstin,
                clientGstin: notice.client_gstin,
                clientPan: notice.client_pan || notice.client_gstin?.substring(2, 12),
                referenceNo: notice.reference_no,
                din: notice.din,
                noticeType: selectedForm,
                documentHeading: `${selectedForm.toUpperCase()} — STATUTORY SUBMISSION`,
                tables: buildExportTables(),
                financialYear: notice.financial_year || 'FY 2019-20',
                issuingOfficer: notice.issuing_officer,
                jurisdiction: notice.issuing_jurisdiction,
                draftMarkdown: draftText,
                totalDemanded: totalDemanded,
                disputedAmount: totalDemanded
            });

            doc.save(`Legal_Reply_${selectedForm.replace(/\s+/g, '_')}_${notice.reference_no}.pdf`);
            toast({ title: 'Court PDF Downloaded', description: 'Saved court-formatted PDF with letterhead layout.' });
        } catch (e: any) {
            toast({ title: 'PDF Error', description: e.message, variant: 'destructive' });
        }
    };

    const handleExportZeroMergeExcel = () => {
        if (recoResult) {
            const wb = generateNoticeAnnexureExcel(recoResult, {
                companyName: notice.client_legal_name || notice.client_gstin,
                officerName: notice.issuing_officer
            });
            XLSX.writeFile(wb, `ZeroMerge_Annexure_${notice.reference_no}.xlsx`);
            toast({ title: 'Zero-Merge Excel Saved', description: 'Zero merged cells compliant for audit defense.' });
            return;
        }
        const wb = generateDefenseWorkbook({
            clientName: notice.client_legal_name || notice.client_gstin,
            gstin: notice.client_gstin,
            financialYear: notice.financial_year || 'FY 2019-20',
            caseRef: notice.reference_no,
            issues: issues.map(iss => ({
                paramCode: iss.paramCode || 'GEN',
                issueTitle: iss.allegationTitle,
                taxDemanded: iss.totalDisputed || 0,
                interestDemanded: 0,
                penaltyDemanded: 0,
                strategy: iss.recommendedDefenseStrategy
            }))
        });
        XLSX.writeFile(wb, `ZeroMerge_Defense_Workbook_${notice.reference_no}.xlsx`);
        toast({ title: '7-Tab Zero-Merge Workbook Saved', description: 'All worksheets zero-merge compliant.' });
    };

    const handleSaveToCaseDossier = async () => {
        if (onSaveToDb) {
            await onSaveToDb(draftText, selectedForm);
            draftUnsaved.markSaved();
            setSavedToDbState(true);
            toast({ title: 'Saved to Case Dossier', description: 'Reply draft and explanation persisted to database.' });
        }
    };

    // Export actions: one renderer for the toolbar (steps 1 and 3) and the reply-step rail
    const renderExportGroup = (rail: boolean) => (
        <div className={rail ? "flex flex-col gap-2" : "ml-auto flex flex-wrap items-center gap-1.5"}>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={handleCopyForGstPortal}
                            title="Formats clean plain-text for 4000-character portal box"
                            className="h-8 text-xs font-bold border-amber-300 bg-amber-50/80 hover:bg-amber-100 text-amber-900"
                        >
                            {portalCopied ? <Check className="w-3.5 h-3.5 text-emerald-700 mr-1" /> : <Copy className="w-3.5 h-3.5 mr-1" />}
                            <span>Copy for portal</span>
                        </Button>
                        <Button
                            size="sm"
                            disabled={exportingDocx}
                            onClick={handleExportDocx}
                            className="h-8 text-xs bg-blue-600 hover:bg-blue-700 text-white font-bold"
                        >
                            <Download className="w-3.5 h-3.5 mr-1" />
                            <span>{exportingDocx ? 'Exporting...' : 'DOCX'}</span>
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={handleExportPdf}
                            className="h-8 text-xs font-bold border-slate-300 hover:bg-slate-100 text-slate-800"
                        >
                            <Printer className="w-3.5 h-3.5 mr-1 text-slate-600" />
                            <span>PDF</span>
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={handleExportZeroMergeExcel}
                            className="h-8 text-xs border-emerald-300 text-emerald-800 font-bold bg-emerald-50/70 hover:bg-emerald-100"
                        >
                            <FileSpreadsheet className="w-3.5 h-3.5 mr-1 text-emerald-700" />
                            <span>Excel annexure</span>
                        </Button>
                        <Button
                            size="sm"
                            onClick={handleSaveToCaseDossier}
                            className="h-8 text-xs bg-purple-600 hover:bg-purple-700 text-white font-bold"
                        >
                            {savedToDbState ? <Check className="w-3.5 h-3.5 text-emerald-300 mr-1" /> : <Save className="w-3.5 h-3.5 mr-1" />}
                            <span>{savedToDbState ? 'Saved' : 'Save to dossier'}</span>
                        </Button>
        </div>
    );

    return (
        <Root open={isOpen} onOpenChange={(open: boolean) => !open && onClose()}>
            <Shell className={asPage ? "flex-1 min-h-0 bg-slate-50 text-slate-900 flex flex-col p-3 overflow-hidden rounded-xl" : "max-w-[98vw] w-[98vw] h-[95vh] max-h-[95vh] bg-slate-50 border-slate-300 text-slate-900 flex flex-col p-4 overflow-hidden rounded-xl"}>
                {/* Master Header Bar */}
                {/* Header removed for space; title kept for screen readers */}
                <Title className="sr-only">GST Notice Defense Suite — Split-Screen Studio</Title>
                {activeWorkflowTab === 'reply' && headerSlot && createPortal(
                    <div className="flex flex-nowrap items-center justify-end gap-1 [&_button]:h-7 [&_button]:px-2 [&_button]:text-[10px] [&_svg]:w-3 [&_svg]:h-3">
                        {renderExportGroup(false)}
                        <Button
                            size="sm"
                            onClick={() => setActiveWorkflowTab('ready')}
                            className="h-9 text-xs bg-indigo-600 hover:bg-indigo-700 text-white font-bold flex items-center gap-1.5"
                        >
                            <span>Ready to File (Step 3)</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                        </Button>
                    </div>,
                    headerSlot
                )}

                <div className="flex-1 flex gap-3 min-h-0 overflow-hidden">
                <div className={`flex-1 min-w-0 flex ${activeWorkflowTab === 'reply' ? 'flex-row gap-3' : 'flex-col'} min-h-0`}>
        <div className={`${activeWorkflowTab === 'reply' ? 'w-[340px] shrink-0 min-h-0 flex flex-col gap-3' : 'contents'}`}>
                {/* Top toolbar: step tabs, view switches and export actions in one row */}
                <div className={`${activeWorkflowTab === 'reply' ? 'flex flex-col items-stretch gap-2 px-3 py-3' : 'flex flex-wrap items-center gap-2 px-3 py-2 mb-3'} bg-white border border-slate-200 rounded-xl shadow-2xs`}>
                    <div className={`${activeWorkflowTab === 'reply' ? 'flex flex-col items-stretch' : 'flex items-center'} gap-1 p-1 rounded-lg bg-slate-100`}>
                        {([
                            { id: 'explain', n: 1, label: 'Explain notice' },
                            { id: 'reply', n: 2, label: 'Courtroom reply' },
                            { id: 'ready', n: 3, label: 'Ready to file' }
                        ] as const).map(t => (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => setActiveWorkflowTab(t.id)}
                                className={`px-4 py-2.5 rounded-lg text-sm font-bold flex items-center gap-2 transition-all ${
                                    activeWorkflowTab === t.id ? 'bg-purple-600 text-white shadow-sm' : 'text-slate-600 hover:bg-white'
                                }`}
                            >
                                <span className={`w-5 h-5 rounded-full text-xs font-black flex items-center justify-center ${
                                    activeWorkflowTab === t.id ? 'bg-white/25 text-white' : 'bg-slate-200 text-slate-700'
                                }`}>{t.n}</span>
                                {t.label}
                            </button>
                        ))}
                    </div>

                    <div className="hidden">
                        {([
                            { id: 'demands', label: 'Demand table' },
                            { id: 'ocr', label: 'Raw OCR' }
                        ] as const).map(v => (
                            <button
                                key={v.id}
                                type="button"
                                onClick={() => setLeftViewMode(v.id)}
                                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-all ${
                                    leftViewMode === v.id ? 'bg-white text-purple-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                                }`}
                            >
                                {v.label}
                            </button>
                        ))}
                    </div>

                    <div className={`${activeWorkflowTab === 'ready' ? 'hidden md:flex' : 'hidden'} items-center gap-1 p-1 rounded-lg bg-slate-100`}>
                        {([
                            { id: 'split', label: '50 / 50' },
                            { id: 'left_only', label: 'Notice only' },
                            { id: 'right_only', label: 'Reply only' }
                        ] as const).map(m => (
                            <button
                                key={m.id}
                                type="button"
                                onClick={() => setSplitPaneMode(m.id)}
                                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-all ${
                                    splitPaneMode === m.id ? 'bg-white text-purple-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                                }`}
                            >
                                {m.label}
                            </button>
                        ))}
                    </div>

                    {activeWorkflowTab !== "reply" && renderExportGroup(false)}
                </div>
                    {activeWorkflowTab === 'reply' && (
                                    <div className="flex-1 min-h-0 overflow-y-auto p-3 bg-slate-50 rounded-xl border border-slate-200 flex flex-col items-stretch gap-2">
                                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mr-1 flex items-center gap-1">
                                            <PlusCircle className="w-3 h-3 text-purple-600" />
                                            Insert:
                                        </span>
                                        <div className="basis-full mb-1 px-2 py-1.5 rounded-md border border-amber-300 bg-amber-50 text-[10px] text-amber-900">
                                            <strong>Draft arguments, legal review required.</strong> Verified against the folder: Finance (No. 2) Act 2024 s.118 with Notification 17/2024-CT and Circular 237/31/2024 (appellate order); Notification 22/2024-CT (text); Solvi Enterprises [2025:AHC:42270] (judgment). Not verified: Circular 183/15/2022, Circular 26/26/2017, Calcutta HC Suncraft, Satyam Shivam (SC), JYM Global 2026, Notification 53 amnesty. Check each before filing.
                                        </div>
                                        {visibleChips.map(chip => (
                                            <button
                                                key={chip.id}
                                                onClick={() => handleInsertDefenseChip(chip.snippet, chip.label)}
                                                title={chip.shortDesc}
                                                className="text-[10px] font-mono px-2 py-0.5 rounded bg-white hover:bg-purple-50 text-slate-800 font-semibold border border-slate-300 hover:border-purple-400 cursor-pointer"
                                            >
                                                {chip.label}
                                            </button>
                                        ))}

                                        <div className="ml-auto flex items-center gap-2">
                                            <select
                                                value={selectedForm}
                                                onChange={(e) => {
                                                    setSelectedForm(e.target.value);
                                                    setDraftText(buildManualCourtroomReply(notice, analysis, e.target.value));
                                                    toast({ title: 'Template Switched', description: `Form GST ${e.target.value} generated.` });
                                                }}
                                                className="text-xs px-2 py-1 rounded border border-slate-300 bg-white font-semibold text-slate-800 focus:outline-none"
                                            >
                                                <option value="APL-01">Form GST APL-01 (Appellate Memorandum)</option>
                                                <option value="DRC-06">Form GST DRC-06 (SCN Written Reply)</option>
                                                <option value="ASMT-11">Form GST ASMT-11 (Scrutiny Explanation)</option>
                                                <option value="DRC-01B Part B">Form GST DRC-01B (Part B 2B vs 3B)</option>
                                                <option value="DRC-01A (Part B)">Form GST DRC-01A (Part B, pre-SCN reply)</option>
                                            </select>
                                        </div>
                                        {/* Section jump bar + portal-form toggle */}
                                        <div className="flex flex-col items-stretch gap-1.5 pt-2 border-t border-slate-200 text-xs">
                                            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mr-1">Jump to</span>
                                            <button
                                                type="button"
                                                onClick={() => setShowPortalPanel(v => !v)}
                                                className="ml-auto px-2.5 py-1 rounded-md border border-purple-300 bg-white text-purple-800 font-semibold hover:bg-purple-50"
                                            >
                                                {showPortalPanel ? 'Hide portal form' : 'Show portal form'}
                                            </button>
                                            {[
                                                { id: 'sec_anatomy', label: '1. Anatomy & Exposure', keyword: '1. BRIEF BACKGROUND' },
                                                { id: 'sec_objections', label: '2. Preliminary Objections', keyword: '2. PRELIMINARY LEGAL OBJECTIONS' },
                                                { id: 'sec_issues', label: '3. Point-wise Submissions', keyword: '3. POINT-WISE SUBMISSIONS' },
                                                { id: 'sec_predeposit', label: '4. Summary & Pre-Deposit', keyword: '4. SUMMARY TABLE OF DISPUTED TAX' },
                                                { id: 'sec_annexures', label: '5. Annexures Index', keyword: '5. RECONCILIATION & ANNEXURE INDEX' },
                                                { id: 'sec_hearing', label: '6. Personal Hearing u/s 75(4)', keyword: '6. PERSONAL HEARING REQUEST' },
                                                { id: 'sec_prayer', label: '7. Formal Prayer', keyword: '7. PRAYER' },
                                                { id: 'sec_verification', label: 'Verification Declaration', keyword: 'VERIFICATION' }
                                            ].map(sec => (
                                                <button
                                                    key={sec.id}
                                                    onClick={() => handleJumpToSection(sec.keyword)}
                                                    className="px-2.5 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-medium text-slate-700 hover:bg-purple-50 hover:text-purple-900 cursor-pointer"
                                                >
                                                    {sec.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                    )}
        </div>

                {/* MAIN BODY: 50/50 SPLIT-SCREEN WORKSPACE */}
                {activeWorkflowTab === 'explain' && !explainPanel && (
                    <div className="flex-1 min-h-0 flex items-center justify-center">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 w-full max-w-5xl">
                            {([
                                { id: 'demands', title: 'Demand table', desc: 'Extracted allegations with disputed amounts, row by row.', icon: FileSpreadsheet, tone: 'bg-rose-50 text-rose-700 border-rose-200' },
                                { id: 'ocr', title: 'Raw OCR', desc: 'The notice text exactly as it was read from the PDF.', icon: FileText, tone: 'bg-slate-100 text-slate-700 border-slate-200' },
                                { id: 'explanation', title: 'Explanation', desc: 'Statutory anatomy, winning defences and proofs for each issue.', icon: BookOpen, tone: 'bg-purple-50 text-purple-700 border-purple-200' }
                            ] as const).map(card => {
                                const Icon = card.icon;
                                return (
                                    <button
                                        key={card.id}
                                        type="button"
                                        onClick={() => openExplainPanel(card.id)}
                                        className="group text-left p-6 rounded-2xl bg-white border border-slate-200 hover:border-purple-400 hover:shadow-lg transition-all duration-200 flex flex-col gap-4"
                                    >
                                        <div className={`w-12 h-12 rounded-xl border flex items-center justify-center ${card.tone}`}>
                                            <Icon className="w-6 h-6" />
                                        </div>
                                        <div>
                                            <div className="text-lg font-bold text-slate-900">{card.title}</div>
                                            <p className="text-sm text-slate-600 mt-1 leading-relaxed">{card.desc}</p>
                                        </div>
                                        <div className="mt-auto text-xs font-bold text-purple-700 flex items-center gap-1 group-hover:gap-2 transition-all">
                                            Open <ArrowRight className="w-3.5 h-3.5" />
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}
                <div className={activeWorkflowTab === 'explain' ? (explainPanel ? `fixed inset-0 z-[60] bg-slate-50 p-4 pb-20 grid grid-cols-1 lg:grid-cols-12 gap-4 overflow-hidden transition-all duration-200 ease-out ${panelVisible ? 'opacity-100 translate-x-0' : 'opacity-0 translate-x-12'}` : 'hidden') : (activeWorkflowTab === 'reply' ? 'flex-1 flex gap-3 overflow-hidden min-h-0' : 'flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 overflow-hidden min-h-0')}>
                    {/* LEFT PANE (Notice & Extracted Demands) */}
                    {(paneMode === 'split' || paneMode === 'left_only') && (
                        <div className={`${paneMode === 'left_only' ? 'lg:col-span-12' : 'lg:col-span-6'} flex flex-col h-full overflow-hidden bg-white rounded-xl border border-slate-200 shadow-2xs`}>
                            {/* Exposure Metric Cards Header */}
                            <div className="p-3 bg-slate-50 border-b border-slate-200">
                                {inferredAmounts && (
                                    <div className="mb-2 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-[11px] font-semibold text-amber-800">
                                        Amounts are inferred from the order's demand-table totals (the table layout is misaligned in the PDF). Verify against the original order before filing.
                                    </div>
                                )}
                                <div className="grid grid-cols-5 gap-1.5 text-center">
                                    <div className="p-2 bg-white rounded-lg border border-slate-200">
                                        <span className="text-[10px] font-semibold text-slate-500 block">Principal Tax</span>
                                        <span className="text-xs font-black text-slate-900 block mt-0.5">₹{taxDemanded.toLocaleString('en-IN')}</span>
                                    </div>
                                    <div className="p-2 bg-white rounded-lg border border-slate-200">
                                        <span className="text-[10px] font-semibold text-amber-600 block">Interest u/s 50</span>
                                        <span className="text-xs font-black text-amber-700 block mt-0.5">₹{intDemanded.toLocaleString('en-IN')}</span>
                                    </div>
                                    <div className="p-2 bg-white rounded-lg border border-slate-200">
                                        <span className="text-[10px] font-semibold text-rose-600 block">{isSection74 ? 'Penalty (S.74, up to 100%)' : 'Penalty (S.73(9), 10%)'}</span>
                                        <span className="text-xs font-black text-rose-700 block mt-0.5">₹{penDemanded.toLocaleString('en-IN')}</span>
                                    </div>
                                    <div className="p-2 bg-purple-50 rounded-lg border border-purple-200">
                                        <span className="text-[10px] font-bold text-purple-800 block">Total Exposure</span>
                                        <span className="text-xs font-black text-purple-950 block mt-0.5">₹{totalDemanded.toLocaleString('en-IN')}</span>
                                    </div>
                                    <div className="p-2 bg-emerald-50 rounded-lg border border-emerald-200">
                                        <span className="text-[10px] font-bold text-emerald-800 block">10% Pre-Deposit</span>
                                        <span className="text-xs font-black text-emerald-900 block mt-0.5">₹{preDepositInfo.totalRequired.toLocaleString('en-IN')}</span>
                                    </div>
                                </div>
                            </div>

                            {/* Left Pane Content: Demands Table vs Raw OCR Text */}
                            <div className="flex-1 overflow-y-auto p-3">
                                {leftViewMode === 'demands' ? (
                                    <div className="space-y-3">
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                                                <Layers className="w-3.5 h-3.5 text-purple-600" />
                                                Interactive Extracted Issues & Demands Table:
                                            </span>
                                            <span className="text-[11px] text-slate-500 font-medium">Click any row to focus</span>
                                        </div>

                                        {/* Table of issues */}
                                        <div className="border border-slate-200 rounded-lg overflow-hidden">
                                            <table className="w-full text-left text-xs border-collapse">
                                                <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200 text-[11px]">
                                                    <tr>
                                                        <th className="p-2 w-8 text-center">#</th>
                                                        <th className="p-2">Allegation / Discrepancy Head</th>
                                                        <th className="p-2 text-right">Disputed (₹)</th>
                                                        <th className="p-2 text-center w-24">Action</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {issues.map((iss, idx) => (
                                                        <tr 
                                                            key={idx}
                                                            onClick={() => setSelectedIssueIndex(idx)}
                                                            className={`cursor-pointer transition-colors ${
                                                                selectedIssueIndex === idx 
                                                                    ? 'bg-purple-50/90 font-semibold border-l-4 border-l-purple-600' 
                                                                    : 'hover:bg-slate-50'
                                                            }`}
                                                        >
                                                            <td className="p-2 text-center font-mono text-slate-500">{idx + 1}</td>
                                                            <td className="p-2">
                                                                <div className="font-semibold text-slate-900 text-xs">{iss.allegationTitle}</div>
                                                                <div className="text-[10px] text-slate-500 line-clamp-1">{iss.statutoryGround}</div>
                                                            </td>
                                                            <td className="p-2 text-right font-mono font-bold text-slate-900">
                                                                ₹{(iss.totalDisputed || 0).toLocaleString('en-IN')}
                                                            </td>
                                                            <td className="p-2 text-center">
                                                                <Button
                                                                    size="sm"
                                                                    variant="ghost"
                                                                    className="h-6 px-2 text-[10px] text-purple-700 hover:text-purple-900 hover:bg-purple-100 font-bold"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        setSelectedIssueIndex(idx);
                                                                        setActiveWorkflowTab('explain');
                                                                    }}
                                                                >
                                                                    Explain
                                                                </Button>
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>

                                        {/* Focused Issue Quick Inspector */}
                                        {issues[selectedIssueIndex] && (
                                            <div className="p-3 bg-purple-50/60 rounded-xl border border-purple-200/80 text-xs space-y-1.5">
                                                <div className="flex items-center justify-between border-b border-purple-200/60 pb-1.5">
                                                    <span className="font-bold text-purple-950 flex items-center gap-1.5">
                                                        <span className="w-4 h-4 rounded-full bg-purple-600 text-white text-[10px] flex items-center justify-center font-black">
                                                            {selectedIssueIndex + 1}
                                                        </span>
                                                        {issues[selectedIssueIndex].allegationTitle}
                                                    </span>
                                                    <Badge className="bg-rose-100 text-rose-800 border-rose-200 text-[10px] font-mono">
                                                        ₹{(issues[selectedIssueIndex].totalDisputed || 0).toLocaleString('en-IN')}
                                                    </Badge>
                                                </div>
                                                <p className="text-[12px] text-slate-700 leading-relaxed">
                                                    <strong className="text-rose-700">Allegation:</strong> <Highlight text={issues[selectedIssueIndex].rootCauseAnalysis} />
                                                </p>
                                                <p className="text-[12px] text-purple-900 leading-relaxed">
                                                    <strong className="text-purple-800">Defense:</strong> <Highlight text={issues[selectedIssueIndex].recommendedDefenseStrategy} />
                                                </p>
                                            </div>
                                        )}

                                        {/* Procedural Flaws Warning Box */}
                                        <div className="p-3 bg-amber-50/80 rounded-xl border border-amber-200 text-xs space-y-1">
                                            <div className="flex items-center gap-1.5 font-bold text-amber-900">
                                                <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                                                <span>Procedural Vulnerabilities Flagged by Software:</span>
                                            </div>
                                            <ul className="list-disc list-inside text-[11px] text-amber-950 space-y-0.5 ml-1">
                                                {isSection74 && (
                                                    <li><strong>Section 74 Invocation Misuse:</strong> Routine portal comparisons cannot substantiate a fraud penalty. Draft point, legal review required before filing.</li>
                                                )}
                                                <li><strong>Section 16(5) Statutory Immunity:</strong> Retrospective validity for FY 17-18 to 20-21 returns filed by 30.11.2021.</li>
                                                <li><strong>Rule 88B Net Cash Protection:</strong> Interest leviable strictly on Net Cash debits from cash ledger.</li>
                                            </ul>
                                        </div>
                                    </div>
                                ) : (
                                    /* OCR / Scanned Notice Text Mode */
                                    <div className="space-y-2 h-full flex flex-col">
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="relative flex-1">
                                                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
                                                <input
                                                    type="text"
                                                    value={ocrSearchTerm}
                                                    onChange={e => setOcrSearchTerm(e.target.value)}
                                                    placeholder="Search OCR keywords (e.g. penalty, 74, 50, interest)..."
                                                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-1 focus:ring-purple-500"
                                                />
                                            </div>
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => {
                                                    navigator.clipboard.writeText(rawOcrText);
                                                    toast({ title: 'Copied Raw OCR Text', description: 'Raw notice text copied.' });
                                                }}
                                                className="text-xs border-slate-300 text-slate-700"
                                            >
                                                <Copy className="w-3 h-3 mr-1" />
                                                Copy Raw
                                            </Button>
                                        </div>

                                        <div className="flex-1 overflow-y-auto p-3 bg-slate-900 text-slate-100 font-mono text-xs rounded-lg border border-slate-800 leading-relaxed select-text">
                                            <pre className="whitespace-pre-wrap font-mono text-[11px]">
                                                {rawOcrText}
                                            </pre>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* RIGHT PANE (Explanation First, Courtroom Legal Reply Editor, and Side-by-Side Diff) */}
                    {(paneMode === 'split' || paneMode === 'right_only') && (
                        <div className={`${paneMode === 'right_only' ? 'lg:col-span-12 flex-1 min-w-0' : 'lg:col-span-6'} flex flex-col h-full overflow-hidden bg-white rounded-xl border border-slate-200 shadow-2xs`}>
                            {/* STEP 1: NOTICE EXPLANATION FIRST TAB */}
                            {activeWorkflowTab === 'explain' && (
                                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                                    {/* Statutory Classification Banner */}
                                    <div className="p-3.5 rounded-xl border border-purple-200 space-y-2 bg-purple-50">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Badge className="bg-purple-600 text-white font-bold text-xs px-2.5 py-0.5">
                                                {analysis?.noticeClassification?.formCode || notice.notice_type || 'DRC-07'}
                                            </Badge>
                                            <Badge variant="outline" className="text-slate-800 font-bold text-xs border-purple-300 bg-white">
                                                {notice.section_cited || 'Section 74(9)'}
                                            </Badge>
                                            <Badge variant="outline" className="text-blue-800 font-bold text-xs border-blue-300 bg-blue-50">
                                                {isOrder ? 'Appeal form' : 'Reply form'}: {selectedForm}{selectedForm !== expectedReplyForm ? ` (expected ${expectedReplyForm})` : ''}
                                            </Badge>
                                            <Badge className="bg-emerald-50 text-emerald-800 font-bold border-emerald-300 text-[11px]">
                                                DIN Verified
                                            </Badge>
                                        </div>
                                        <h3 className="text-sm font-extrabold text-slate-900">
                                            Statutory Anatomy & Executive Meaning: Final Adjudication Demand
                                        </h3>
                                        <p className="text-xs text-slate-600 leading-relaxed">
                                            Against an alleged principal tax difference of <strong>₹{taxDemanded.toLocaleString('en-IN')}</strong>, the Proper Officer levied interest under Section 50 of <strong>₹{intDemanded.toLocaleString('en-IN')}</strong> and {isSection74 ? 'a Section 74 penalty (fraud or suppression)' : 'a Section 73(9) penalty'} of <strong>₹{penDemanded.toLocaleString('en-IN')}</strong>, escalating the total disputed exposure to <strong>₹{totalDemanded.toLocaleString('en-IN')}</strong>.
                                        </p>
                                    </div>

                                    {/* Action to Apply Defenses Directly */}
                                    <div className="p-3 text-white rounded-xl flex flex-col xl:flex-row xl:items-center justify-between gap-2 bg-purple-600">
                                        <div>
                                            <div className="text-xs font-bold flex items-center gap-1.5">
                                                <Sparkles className="w-3.5 h-3.5 text-yellow-300" />
                                                <span>Autonomous Defense Engine Ready</span>
                                            </div>
                                            <div className="text-[11px] text-purple-100 mt-0.5">
                                                Inject all winning legal grounds into the court submission draft.
                                            </div>
                                        </div>
                                        <Button
                                            size="sm"
                                            onClick={handleApplyAllDefensesToReply}
                                            className="bg-white hover:bg-slate-100 text-purple-900 font-bold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0"
                                        >
                                            <span>Apply to Reply (Step 2)</span>
                                            <ArrowRight className="w-3.5 h-3.5 text-purple-900" />
                                        </Button>
                                    </div>

                                    {/* Issue Breakdown Cards */}
                                    <div className="space-y-3">
                                        <div className="flex items-center justify-between">
                                            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                                                <BookOpen className="w-3.5 h-3.5 text-purple-600" />
                                                <span>Factual Allegations & Winning Defense Strategies</span>
                                            </h4>
                                            <span className="text-[11px] text-slate-500 font-medium">{issues.length} Issues Analyzed</span>
                                        </div>

                                        {issues.map((iss, idx) => (
                                            <div 
                                                key={idx} 
                                                className={`p-3.5 rounded-xl border transition-all ${
                                                    selectedIssueIndex === idx 
                                                        ? 'bg-purple-50/40 border-purple-300 shadow-2xs' 
                                                        : 'bg-white border-slate-200'
                                                }`}
                                            >
                                                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2 mb-2">
                                                    <span className="font-bold text-slate-900 text-xs flex items-center gap-2">
                                                        <span className="w-5 h-5 rounded-full bg-purple-100 text-purple-800 text-[11px] font-black flex items-center justify-center">
                                                            {idx + 1}
                                                        </span>
                                                        {iss.allegationTitle}
                                                    </span>
                                                    <Badge className="bg-rose-50 text-rose-800 border-rose-200 text-xs font-mono font-bold">
                                                        ₹{(iss.totalDisputed || 0).toLocaleString('en-IN')}
                                                    </Badge>
                                                </div>

                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                                                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 border-l-4 border-l-rose-400">
                                                        <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700 block mb-1">
                                                            Officer allegation (root cause)
                                                        </span>
                                                        <p className="text-slate-700 text-[12px] leading-relaxed">
                                                            <Highlight text={iss.rootCauseAnalysis} />
                                                        </p>
                                                    </div>
                                                    <div className="p-2.5 rounded-lg bg-purple-50/60 border border-purple-200 border-l-4 border-l-purple-500">
                                                        <span className="text-[10px] font-bold uppercase tracking-wider text-purple-800 block mb-1">
                                                            Winning statutory defense
                                                        </span>
                                                        <p className="text-purple-950 text-[12px] leading-relaxed">
                                                            <Highlight text={iss.recommendedDefenseStrategy} />
                                                        </p>
                                                    </div>
                                                </div>

                                                <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                                                    <div>
                                                        <span className="font-semibold text-slate-700">Ground:</span>{' '}
                                                        <span className="font-mono text-purple-700 font-semibold">{iss.statutoryGround}</span>
                                                    </div>
                                                    {iss.requiredAnnexures && (
                                                        <div>
                                                            <span className="font-semibold text-slate-700">Proofs:</span>{' '}
                                                            <span className="text-slate-800">{iss.requiredAnnexures.join('; ')}</span>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* STEP 2: COURTROOM LEGAL REPLY EDITOR TAB */}
                            {activeWorkflowTab === 'reply' && (
                                <div className="flex-1 flex flex-row overflow-hidden min-h-0">
                                    {/refund|RFD/i.test(formCodeNow) && (
                                        <div className="mx-3 mt-3 px-3 py-2 rounded-lg border border-rose-300 bg-rose-50 text-xs text-rose-900">
                                            <strong>No reply form for refund notices yet.</strong> This refund order (RFD-06) is shown for reference. The refund reply (RFD-09) is not built into the workbench, so no portal form is generated.
                                        </div>
                                    )}

                                    {/* Editor Workspace with Section Navigator Sidebar */}
                                    <div className="flex-1 flex flex-col overflow-hidden min-h-0">

                                        <div className="flex-1 flex overflow-hidden min-h-0">
                                        {/* Portal form panel: what gets filed on the GST portal, plus the upload pack */}
                                        {portalPack && showPortalPanel && (
                                            <div className="w-[380px] shrink-0 border-r border-slate-200 bg-slate-50/60 p-3 space-y-2 text-[11px] overflow-y-auto">
                                                <div className="font-bold text-slate-700 uppercase tracking-wider">Portal form (what gets filed)</div>
                                                <textarea
                                                    value={portalReasoning}
                                                    onChange={e => setPortalReasoning(e.target.value)}
                                                    placeholder="Reply reasoning for the portal (your words). Left blank, the form carries a placeholder."
                                                    className="w-full h-16 p-2 border border-slate-300 rounded text-xs font-mono"
                                                />
                                                <div className="grid grid-cols-2 gap-2">
                                                    <input value={portalSignatory} onChange={e => setPortalSignatory(e.target.value)} placeholder="Signatory name" className="p-1.5 border border-slate-300 rounded text-xs" />
                                                    <input value={portalDesignation} onChange={e => setPortalDesignation(e.target.value)} placeholder="Designation (Director / Partner / CA)" className="p-1.5 border border-slate-300 rounded text-xs" />
                                                </div>
                                                <div className="flex flex-wrap gap-3">
                                                    <label className="flex items-center gap-1"><input type="checkbox" checked={portalDrc03Paid} onChange={e => setPortalDrc03Paid(e.target.checked)} /> DRC-03 paid</label>
                                                    <label className="flex items-center gap-1"><input type="checkbox" checked={portalBankIncluded} onChange={e => setPortalBankIncluded(e.target.checked)} /> Bank statements in pack</label>
                                                    {portalKey === 'DRC_01A_PART_B' && (
                                                        <label className="flex items-center gap-1"><input type="checkbox" checked={!portalLiabilityAccepted} onChange={e => setPortalLiabilityAccepted(!e.target.checked)} /> Liability not accepted</label>
                                                    )}
                                                </div>
                                                {(portalKey === 'DRC_01A_PART_B' || portalKey === 'DRC_01B_PART_B') && (
                                                    <div className="grid grid-cols-2 gap-2">
                                                        <input value={drcIntimationId} onChange={e => setDrcIntimationId(e.target.value)} placeholder="Intimation ID (e.g. ZD2702...)" className="p-1.5 border border-slate-300 rounded text-xs" />
                                                        <input value={drcCaseRef} onChange={e => setDrcCaseRef(e.target.value)} placeholder="Case proceeding reference (e.g. AD2702...)" className="p-1.5 border border-slate-300 rounded text-xs" />
                                                    </div>
                                                )}
                                                {portalKey === 'APL_01' && (
                                                    <div className="space-y-2">
                                                        <div className="grid grid-cols-2 gap-2">
                                                            <input value={portalCommunicationDate} onChange={e => setPortalCommunicationDate(e.target.value)} placeholder="Communicated (dd/mm/yyyy)" className="p-1.5 border border-slate-300 rounded text-xs" />
                                                            <input value={portalFiledOn} onChange={e => setPortalFiledOn(e.target.value)} placeholder="Filing date (dd/mm/yyyy)" className="p-1.5 border border-slate-300 rounded text-xs" />
                                                            <input value={apl01Rep} onChange={e => setApl01Rep(e.target.value)} placeholder="Authorised representative" className="p-1.5 border border-slate-300 rounded text-xs" />
                                                            <input value={apl01Address} onChange={e => setApl01Address(e.target.value)} placeholder="Appellant address" className="p-1.5 border border-slate-300 rounded text-xs" />
                                                            <input value={apl01PeriodOfDispute} onChange={e => setApl01PeriodOfDispute(e.target.value)} placeholder="Period of dispute (e.g. Apr 2018 - Mar 2019)" className="p-1.5 border border-slate-300 rounded text-xs" />
                                                            <input value={apl01BriefIssue} onChange={e => setApl01BriefIssue(e.target.value)} placeholder="Brief issue (e.g. ITC after time limit, s.16(4))" className="p-1.5 border border-slate-300 rounded text-xs" />
                                                        </div>
                                                        <div className="font-bold text-slate-700">Amount under dispute (Rs.)</div>
                                                        <table className="w-full text-xs">
                                                            <thead>
                                                                <tr className="text-left text-slate-600"><th className="py-1">Head</th><th>Tax</th><th>Interest</th><th>Penalty</th></tr>
                                                            </thead>
                                                            <tbody>
                                                                {apl01Heads.map(head => (
                                                                    <tr key={head}>
                                                                        <td className="py-0.5 pr-2">{head}</td>
                                                                        {(['tax', 'interest', 'penalty'] as const).map(f => (
                                                                            <td key={f} className="pr-1">
                                                                                <input
                                                                                    value={apl01Amounts[head][f]}
                                                                                    onChange={e => setApl01Amounts(prev => ({ ...prev, [head]: { ...prev[head], [f]: e.target.value } }))}
                                                                                    className="w-full p-1 border border-slate-300 rounded text-xs text-right"
                                                                                />
                                                                            </td>
                                                                        ))}
                                                                    </tr>
                                                                ))}
                                                            </tbody>
                                                        </table>
                                                        <div className="grid grid-cols-3 gap-2">
                                                            <input value={apl01PreDepositRef} onChange={e => setApl01PreDepositRef(e.target.value)} placeholder="Pre-deposit challan ref" className="p-1.5 border border-slate-300 rounded text-xs" />
                                                            <input value={apl01PreDepositAmount} onChange={e => setApl01PreDepositAmount(e.target.value)} placeholder="Pre-deposit amount" className="p-1.5 border border-slate-300 rounded text-xs" />
                                                            <label className="flex items-center gap-1"><input type="checkbox" checked={apl01WishToBeHeard} onChange={e => setApl01WishToBeHeard(e.target.checked)} /> Wishes to be heard</label>
                                                        </div>
                                                    </div>
                                                )}
                                                <div className="flex items-center gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={handleSavePortalInputs}
                                                        disabled={portalInputsSaving}
                                                        className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-50"
                                                    >
                                                        {portalInputsSaving ? 'Saving…' : portalInputsSaved ? 'Saved' : 'Save portal inputs to notice'}
                                                    </button>
                                                    <span className="text-slate-500">Saved with this notice; reloads next time it is opened.</span>
                                                </div>
                                                {portalPack.limitation && (
                                                    <div className="text-slate-700 font-semibold">{portalPack.limitation}</div>
                                                )}
                                                <pre className="max-h-40 overflow-auto bg-white border border-slate-200 rounded p-2 whitespace-pre-wrap font-mono">{portalPack.portalForm}</pre>
                                                {portalPack.attachments && portalPack.attachments.length > 0 && (
                                                    <div>
                                                        <div className="font-bold text-slate-700">Upload pack</div>
                                                        <ul className="list-disc pl-5">
                                                            {portalPack.attachments.map(a => (
                                                                <li key={a.name}>{a.name}{a.required ? '' : ' (if applicable)'}</li>
                                                            ))}
                                                        </ul>
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {/* Editable Legal Textarea (9 Cols) */}
                                        {/* Editable reply as an A4 sheet (210 x 297 mm, 25 mm margins), like a Word page */}
                                        <div className="flex-1 min-w-0 flex flex-col h-full bg-slate-200/70">
                                            <div className="flex-1 min-h-0 overflow-y-auto p-6 flex justify-center">
                                                <div className="w-[230mm] max-w-full min-h-[325mm] bg-white shadow-xl border border-slate-300 px-[25mm] pt-[12mm] pb-[25mm] flex flex-col">
                                                    <textarea
                                                        ref={textareaRef}
                                                        value={draftText}
                                                        onChange={e => setDraftText(e.target.value)}
                                                        className="w-full min-h-[250mm] overflow-hidden bg-transparent font-serif text-[12pt] text-slate-900 leading-[1.65] resize-none focus:outline-none select-text"
                                                        placeholder="Legal reply draft will appear here..."
                                                    />
                                                </div>
                                            </div>
                                            <div className="border-t border-slate-300 bg-white px-4 py-2 flex items-center justify-between text-[11px] text-slate-600 font-mono">
                                                <span className="flex items-center gap-1.5 text-emerald-700 font-bold">
                                                    <ShieldCheck className="w-3.5 h-3.5" />
                                                    Fully re-hydrated locally with real client identifiers.
                                                </span>
                                                <span>{draftText.length} characters • {draftText.split('\n').length} lines</span>
                                            </div>
                                        </div>
                                    </div>
                                    </div>
                                </div>
                            )}

                            {/* STEP 3: SIDE-BY-SIDE DIFF TAB (MANUAL VS SOFTWARE DEFENSE) */}
                            {activeWorkflowTab === 'ready' && (
                                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                                    <div className={`p-3 rounded-xl border ${readyStatus.ready ? 'bg-emerald-50 border-emerald-300' : 'bg-amber-50 border-amber-300'}`}>
                                        <div className="text-sm font-extrabold text-slate-900">
                                            {readyStatus.ready ? 'Ready to file after you confirm the items below' : `${readyStatus.todo.length} item(s) still to enter before filing`}
                                        </div>
                                        <p className="text-xs text-slate-600 mt-0.5">The reply is generated from the notice. Only the items below need you.</p>
                                    </div>

                                    <div>
                                        <div className="text-[11px] font-bold uppercase tracking-wider text-amber-700 mb-1">Still to enter</div>
                                        {readyStatus.todo.length === 0 ? (
                                            <p className="text-xs text-slate-500">Nothing blocking.</p>
                                        ) : (
                                            <ul className="space-y-1">
                                                {readyStatus.todo.map(t => (
                                                    <li key={t.item} className="text-xs text-slate-800"><span className="font-semibold">{t.item}</span> — {t.why}</li>
                                                ))}
                                            </ul>
                                        )}
                                    </div>

                                    <div>
                                        <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 mb-1">Filled from the notice or your inputs</div>
                                        <ul className="space-y-1">
                                            {readyStatus.done.map(d => (<li key={d} className="text-xs text-slate-700">✓ {d}</li>))}
                                        </ul>
                                    </div>

                                    <div>
                                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Confirm before filing</div>
                                        <ul className="space-y-1">
                                            {readyStatus.confirm.map(c => (<li key={c} className="text-xs text-slate-700">• {c}</li>))}
                                        </ul>
                                    </div>

                                    <div>
                                        <div className="flex items-center justify-between mb-1">
                                            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Portal form (copy into the portal)</div>
                                            <Button size="sm" variant="outline" onClick={handleCopyForGstPortal} className="text-xs">Copy portal form</Button>
                                        </div>
                                        <pre className="max-h-72 overflow-auto bg-white border border-slate-200 rounded p-2 whitespace-pre-wrap font-mono text-[11px]">{portalPack?.portalForm || 'Choose a form in step 2 to generate the portal form.'}</pre>
                                    </div>

                                    {portalPack?.attachments && portalPack.attachments.length > 0 && (
                                        <div>
                                            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Upload pack</div>
                                            <ul className="list-disc pl-5 text-xs text-slate-700">
                                                {portalPack.attachments.map(a => (<li key={a.name}>{a.name}{a.required ? '' : ' (if applicable)'}</li>))}
                                            </ul>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </div>
                </div>
                </div>

                {activeWorkflowTab === 'explain' && explainPanel && (
                    <div className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-[70] transition-all duration-200 ${panelVisible ? 'opacity-100' : 'opacity-0'}`}>
                        <button
                            type="button"
                            onClick={closeExplainPanel}
                            aria-label="Close explanation"
                            title="Close"
                            className="w-11 h-11 rounded-full bg-white border border-slate-300 hover:bg-rose-50 hover:border-rose-300 text-slate-700 hover:text-rose-700 flex items-center justify-center shadow-sm hover:rotate-90 transition-all duration-200"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                )}

                {/* Footer Controls & Quick Links */}
                <div className={`${activeWorkflowTab === 'reply' ? 'hidden' : 'flex'} flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-200 pt-3 mt-2 bg-white -m-4 p-4`}>
                    <div className="flex items-center gap-2">
                        {activeWorkflowTab === 'explain' ? (
                            <Button 
                                variant="outline" 
                                size="sm"
                                onClick={handleCopyExplanation}
                                className="text-xs border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold"
                            >
                                {copied ? <Check className="w-3.5 h-3.5 text-emerald-700 font-bold mr-1.5" /> : <Copy className="w-3.5 h-3.5 mr-1.5" />}
                                {copied ? 'Copied' : 'Copy Notice Explanation'}
                            </Button>
                        ) : (
                            <Button 
                                variant="outline" 
                                size="sm"
                                onClick={handleCopy}
                                className="text-xs border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold"
                            >
                                {copied ? <Check className="w-3.5 h-3.5 text-emerald-700 font-bold mr-1.5" /> : <Copy className="w-3.5 h-3.5 mr-1.5" />}
                                {copied ? 'Copied' : 'Copy Reply Draft'}
                            </Button>
                        )}

                        <Button 
                            variant="outline" 
                            size="sm"
                            onClick={handleCopyForGstPortal}
                            className="text-xs border-amber-300 bg-amber-50/70 hover:bg-amber-100 text-amber-900 font-bold"
                        >
                            {portalCopied ? <Check className="w-3.5 h-3.5 text-emerald-700 font-bold mr-1.5" /> : <Copy className="w-3.5 h-3.5 mr-1.5" />}
                            {portalCopied ? 'Copied Portal Text' : 'Copy for GST Portal (4K limit)'}
                        </Button>
                    </div>

                    <div className="flex items-center gap-2">
                        {activeWorkflowTab === 'explain' && (
                            <Button 
                                size="sm"
                                onClick={() => setActiveWorkflowTab('reply')}
                                className="text-xs bg-purple-600 hover:bg-purple-700 text-white font-bold flex items-center gap-1.5"
                            >
                                <span>Proceed to Make Reply (Step 2)</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                            </Button>
                        )}

                        {activeWorkflowTab === 'reply' && (
                            <Button 
                                size="sm"
                                onClick={() => setActiveWorkflowTab('ready')}
                                className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white font-bold flex items-center gap-1.5"
                            >
                                <span>Ready to File (Step 3)</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                            </Button>
                        )}

                        {activeWorkflowTab === 'ready' && (
                            <Button 
                                size="sm"
                                onClick={() => setActiveWorkflowTab('reply')}
                                className="text-xs bg-purple-600 hover:bg-purple-700 text-white font-bold flex items-center gap-1.5"
                            >
                                <ArrowLeft className="w-3.5 h-3.5" />
                                <span>Back to Reply Editor (Step 2)</span>
                            </Button>
                        )}
                    </div>
                </div>
            </Shell>
        </Root>
    );
};
