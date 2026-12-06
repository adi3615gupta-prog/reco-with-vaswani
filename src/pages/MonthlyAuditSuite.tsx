/**
 * Suite 08: Monthly Audit Working Paper & Verification Suite
 * Modeled on CA firm standardized format (Monthly Audit Format.docx)
 * and cross-month action item tracker (Work Pending List.xlsx).
 * 
 * Refined Executive Theme & Layout matching Returns Preparation & Filing Suite:
 * - Canvas: Clean #F8FAFC light executive background
 * - Top Elevated Navbar with prominent firm header, GSTIN badge & switch client popover
 * - 12-Month horizontal timeline pill bar with status indicators
 * - Maker-Checker 4-eye review stepper & role switcher
 * - 5 high-density analytical verification tabs with zero-merge architecture
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { guardedChange, registerUnsavedSource } from '@/lib/unsavedChanges';
import {
    ArrowLeft,
    CheckCircle2,
    ClipboardCheck,
    Clock,
    AlertTriangle,
    FileSpreadsheet,
    Download,
    RefreshCw,
    Search,
    Send,
    Save,
    ShieldAlert,
    ShieldCheck,
    DollarSign,
    Check,
    X,
    ChevronLeft,
    ChevronRight,
    ChevronDown,
    UserCheck,
    FileText,
    Layers,
    Filter,
    Plus,
    Trash2,
    Calendar,
    Building2,
    Sparkles,
    Lock,
    Unlock,
    Activity,
    ExternalLink,
    AlertCircle,
    User,
    BadgeAlert,
    FileCheck2,
    UploadCloud,
    HelpCircle,
    Globe,
    Users,
    TrendingUp,
    BarChart3,
    Landmark,
    Receipt,
    Percent,
    RotateCcw,
    Paperclip,
    Cloud,
    Inbox,
    CheckSquare,
    ListChecks,
    Settings,
    Eye,
    Zap
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { toast } from 'sonner';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { getApiBase, getAuthToken, safeApiFetch, getToken, getSessionUserFromToken } from '@/lib/api';
import {
    submitAuditForSeniorReviewInFirebase,
    approveAuditInFirebase,
    requestRevisionInFirebase,
    releaseAuditInFirebase,
    deleteAuditFromFirebase,
    subscribeToCloudAudit,
    subscribeToSeniorPendingQueue,
    fetchSeniorAuditorsFromCloud,
    fetchJuniorAuditorsFromCloud,
    isSeniorAssigned,
    type CloudAuditRecord,
    type CloudSeniorAuditor
} from '../lib/firebaseAuditSync';
import {
    type MonthlyAuditHeader,
    type AuditWorkflowStatus,
    type VouchingScopeRegister,
    type StandardChecklistItem,
    type AuditObservationItem,
    type AuditPendingPointItem,
    type FullAuditVerificationSnapshot,
    type AuditTeamMember,
    type ProfitabilityStatement,
    type MonthSales3WayRow,
    type MonthlyTaxBreakdown,
    createInitialSales3WayMatrix,
    type MonthPurchase3WayRow,
    type MonthlyPurchaseTaxBreakdown,
    createInitialPurchase3WayMatrix,
    DEFAULT_PROFITABILITY_STATEMENT,
    calculateProfitability,
    createEmptyProfitabilityStatement,
    initializeMonthlyAudit,
    autoPopulateMonthlyAudit,
    canJuniorEdit,
    canSeniorReview,
    canReleaseToClient,
    type BankFacilityType,
    type BankMatchStatus,
    type BankFacilityItem,
    BANK_FACILITY_TYPES,
    BANK_PART_TYPES,
    getStatusBadgeInfo,
    BANK_MATCH_STATUSES,
    STANDARD_BANK_AUDIT_COMMENTS,
    createInitialBankFacilities,
    type AuditExcelAttachment,
    type RocLoanCategory,
    type RocChargeStatus,
    type RocLoanChargeItem,
    ROC_LOAN_CATEGORIES,
    ROC_CHARGE_STATUSES,
    STANDARD_ROC_AUDIT_COMMENTS,
    createInitialRocLoanCharges,
    type TdsSectionWorkingRow,
    type TdsMatrixTotals,
    createDefaultTdsSectionMatrix,
    calculateTdsMatrixTotals
} from '@/lib/monthlyAuditEngine';
import { chooseNextStep } from '@/lib/monthlyAuditNextStep';
import RatiosPanel from '@/components/monthly-audit/RatiosPanel';
import {
    exportMonthlyAuditToExcel,
    generateMonthlyAuditBase64,
    type MonthlyAuditExportBundle
} from '@/lib/monthlyAuditExcel';
import { runMonthlyCashScan, observationsForMonth, summarizeCashObservations, fyScanWindow, type CashScanSnapshot } from '@/lib/cashScan';
import { salesRowsFromRunSummaries, fillSalesMatrixFromRows, salesTotalsFromMatrix, formatRunDate, runRecordCount, type SavedRecoRun } from '@/lib/salesRecoSource';
import { purchaseRowsFromRecoResults, fillPurchaseMatrixFromRows, purchaseTotalsFromMatrix } from '@/lib/purchaseRecoSource';
import { fetchAllLedgerNames, fetchLedgerVouchers, fetchTallyMetadata, fetchFinalisationDataFromTally } from '@/lib/tallyApi';
import { runCreditorFinalisationScrutiny } from '@/lib/auditEngine';
import { buildExpenseAnalysis } from '@/lib/expenseAnalysis';
import { buildIncomeAnalysis } from '@/lib/incomeAnalysis';
import { buildTdsBooks, parse26AS, suggestTdsLedgers } from '@/lib/tdsReceivableRecon';
import TdsReceivablePanel from '@/components/monthly-audit/TdsReceivablePanel';
import { computeCheckStatus, openHighQueryCount } from '@/lib/monthlyAuditCrux';
import { summarizeQueryLedgers, buildQueryObservation, buildQueryPendingPoint, sameObservation, queryObservationId, queryPendingPointId, type QueryLedgerSummary } from '@/lib/queryFollowUps';
import { buildSalaryScan } from '@/lib/salaryScan';
import { isUnderLoansGroup, loanFacilityType } from '@/lib/loanLedgerScan';
import { partyLedgersFromTally, attachPartyQueries, attachTdsNotBooked, tdsIssueRows, splitTdsRunsByClient, dayAfter, ledgersAsOf, netMovementByParty, buildPartyLedgerContext, entriesFromVoucherScan } from '@/lib/partyLedgerScan';
import { partyActivity } from '@/lib/partyBills';
import type { ProvisionLedgerItem, CapitalLedgerItem } from '@/lib/monthlyAuditEngine';
import { capitalExceptionsFromVouchers } from '@/lib/monthlyAuditEngine';
import { tdsRowWarnings, tdsAggregatesFromRecoResults, fillTdsMatrixFromAggregates, autoActualTds } from '@/lib/tdsWorking';
import {
    exportMonthlyAuditToPdfAsync,
    generateMonthlyAuditPdfAsync
} from '@/lib/monthlyAuditPdf';
import { releaseCopyHeader } from '@/lib/monthlyAuditRelease';
import {
    type AuditVoucherSample,
    pullAndSampleFromTally,
    exportVoucherSamplesToExcel
} from '@/lib/tallySampling';

import StartStep from '@/components/monthly-audit/StartStep';
import OverviewStep from '@/components/monthly-audit/OverviewStep';
import { CHECK_DEFS } from '@/components/monthly-audit/checkDefs';
import ProfitStep from '@/components/monthly-audit/ProfitStep';
import VerificationStep from '@/components/monthly-audit/VerificationStep';
import ObservationsStep from '@/components/monthly-audit/ObservationsStep';
import CollapsibleDescription from '@/components/monthly-audit/CollapsibleDescription';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
const FINANCIAL_YEARS = ['2026-27', '2027-28', '2028-29', '2029-30', '2030-31'];
export const MONTHS = [
    'April', 'May', 'June', 'July', 'August', 'September',
    'October', 'November', 'December', 'January', 'February', 'March'
];

export const PERIOD_PRESETS = [
    { label: 'Q1 (Apr - Jun)', months: ['April', 'May', 'June'] },
    { label: 'Q2 (Jul - Sep)', months: ['July', 'August', 'September'] },
    { label: 'Q3 (Oct - Dec)', months: ['October', 'November', 'December'] },
    { label: 'Q4 (Jan - Mar)', months: ['January', 'February', 'March'] },
    { label: 'H1 (Apr - Sep)', months: ['April', 'May', 'June', 'July', 'August', 'September'] },
    { label: 'H2 (Oct - Mar)', months: ['October', 'November', 'December', 'January', 'February', 'March'] },
    { label: 'Full FY (12M)', months: ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'January', 'February', 'March'] },
];

function getLoggedInUserTitle(): string {
    try {
        const storedName = localStorage.getItem('np_user_name') || sessionStorage.getItem('np_user_name');
        if (!storedName) return '';
        const storedDesig = localStorage.getItem('np_user_designation') || sessionStorage.getItem('np_user_designation');
        const storedDept = localStorage.getItem('np_user_department') || sessionStorage.getItem('np_user_department');
        return storedDesig ? `${storedName} (${storedDesig}${storedDept ? ` • ${storedDept}` : ''})` : storedName;
    } catch {
        return '';
    }
}

interface MonthlyAuditSuiteProps {
    onBack?: () => void;
}

// Page canvas: warm paper tone, one calm glow top-right, and fine film grain on top. Fixed while scrolling.
// Grain is an SVG turbulence tile at low alpha, so it adds texture without the blurred-blob look.
const GRAIN_TILE = "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.09  0 0 0 0 0.11  0 0 0 0 0.16  0 0 0 0.09 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")";
const SUITE_BACKGROUND: React.CSSProperties = {
    backgroundColor: '#FAFAF7',
    backgroundImage: [
        GRAIN_TILE,
        'radial-gradient(1100px 620px at 88% -8%, rgba(129,140,248,0.10), transparent 62%)'
    ].join(', '),
    backgroundSize: '160px 160px, auto',
    backgroundAttachment: 'fixed'
};

export default function MonthlyAuditSuite({ onBack }: MonthlyAuditSuiteProps) {
    const confirm = useConfirm();
    // ─── Client & Navigation State (Dedicated Monthly Audit Master) ─────────────
    const [clients, setClients] = useState<Array<{ id?: string; gstin: string; legalName: string; tradeName?: string; tallyCompanyName?: string; email?: string; phone?: string; address?: string; pan?: string }>>([]);
    const [selectedClientGstin, setSelectedClientGstin] = useState<string>(() => {
        try {
            return localStorage.getItem('monthly_audit_selected_client') || '';
        } catch {
            return '';
        }
    });
    const [isClientDropdownOpen, setIsClientDropdownOpen] = useState(false);
    const [clientSearchQuery, setClientSearchQuery] = useState('');
    const [selectedFy, setSelectedFy] = useState<string>('2026-27');
    const [selectedMonth, setSelectedMonth] = useState<string>('April');
    const [monthStatuses, setMonthStatuses] = useState<Record<string, string>>({});

    // ─── Active Audit Bundle State ──────────────────────────────────────────────
    const [auditHeader, setAuditHeader] = useState<MonthlyAuditHeader>(() => {
        const init = initializeMonthlyAudit('', '', '2026-27', 'April');
        const userTitle = getLoggedInUserTitle();
        if (userTitle) {
            init.preparedBy = userTitle;
        }
        return init;
    });
    const [registers, setRegisters] = useState<VouchingScopeRegister[]>([
        { key: 'sales', registerName: 'Sales Register', samplingTechnique: 'Stratified Sampling', vouched: '', sampleChecked: '', totalVouchers: 0, auditedAmount: 0, remarks: '' },
        { key: 'purchase', registerName: 'Purchase Register', samplingTechnique: 'Stratified Sampling', vouched: '', sampleChecked: '', totalVouchers: 0, auditedAmount: 0, remarks: '' },
        { key: 'journal', registerName: 'Journal Register', samplingTechnique: 'Stratified Sampling', vouched: '', sampleChecked: '', totalVouchers: 0, auditedAmount: 0, remarks: '' },
        { key: 'debit_credit_notes', registerName: 'Debit & Credit Notes', samplingTechnique: 'Stratified Sampling', vouched: '', sampleChecked: '', totalVouchers: 0, auditedAmount: 0, remarks: '' },
        { key: 'bank_loans', registerName: 'Bank & Loan Statements', samplingTechnique: 'Stratified Sampling', vouched: '', sampleChecked: '', totalVouchers: 0, auditedAmount: 0, remarks: '' }
    ]);
    const [voucherSamples, setVoucherSamples] = useState<AuditVoucherSample[]>([]);
    const [isSamplingTally, setIsSamplingTally] = useState<boolean>(false);
    const [sampleDrawerOpen, setSampleDrawerOpen] = useState<boolean>(false);
    const [activeSampleRegisterKey, setActiveSampleRegisterKey] = useState<string | 'all'>('all');
    const [sampleSearchQuery, setSampleSearchQuery] = useState<string>('');
    const [sampleStatusFilter, setSampleStatusFilter] = useState<'all' | 'Pending' | 'Verified' | 'Query Raised' | 'Document Missing'>('all');
    const [activeVouchingRegisterTab, setActiveVouchingRegisterTab] = useState<'all' | 'sales' | 'purchase' | 'journal' | 'debit_credit_notes' | 'bank_loans'>('all');
    const [checklists, setChecklists] = useState<StandardChecklistItem[]>([]);
    const [verification, setVerification] = useState<FullAuditVerificationSnapshot>({
        sales: {
            booksTurnover: 0, r1Turnover: 0, gstr3bTurnover: 0, turnoverDifference: 0,
            taxBooks: 0, taxR1: 0, tax3b: 0, taxDifference: 0, isDrc01bTriggered: false,
            eInvoicingApplicable: false, taxAuditApplicable: false, remarks: '',
            monthlyMatrix: createInitialSales3WayMatrix()
        },
        purchase: {
            booksPurchases: 0, booksTax: 0, twoBPurchases: 0, twoBTax: 0,
            differencePurchases: 0, differenceTax: 0, missingIn2BCount: 0, missingIn2BAmount: 0,
            missingInBooksCount: 0, missingInBooksAmount: 0, sec16_4_RiskCount: 0,
            sec17_5_BlockedItcAmount: 0, eligibleItcClaimable: 0, remarks: '',
            monthlyMatrix: createInitialPurchase3WayMatrix()
        },
        journal: {
            suspenseEntriesCount: 0, suspenseAmount: 0, yearEndProvisionsCount: 0,
            yearEndProvisionsAmount: 0, tds194C_MissingPanCount: 0, tds194Q_HighVolumeCount: 0,
            tds194J_TechnicalCount: 0, form24Q_GrossSalaryBooks: 0, form24Q_GrossSalaryReturns: 0,
            salaryVariance: 0, remarks: '',
            tdsSectionMatrix: createDefaultTdsSectionMatrix()
        },
        bankLoans: {
            unreconciledChequesCount: 0, unreconciledAmount: 0, staleChequesCount: 0,
            loanAccountsCount: 0, totalPrincipalOutstanding: 0, interestServicingCheck: 'Serviced Regularly',
            form26AS_MismatchAmount: 0, aisSftHighValueMismatches: 0, remarks: '',
            facilities: createInitialBankFacilities()
        },
        rocLoans: {
            newLoansCount: 0, newLoansTotalAmount: 0, cashLoansSec269SS_Count: 0,
            formCHG1_PendingCount: 0, formCHG4_PendingCount: 0, remarks: '',
            loans: createInitialRocLoanCharges()
        },
        cashCompliance: {
            cashPaymentsExceeding10kCount: 0, cashPaymentsExceeding10kAmount: 0,
            negativeCashDaysCount: 0, minCashBalance: 0, provisionsCreatedCount: 0,
            provisionsReversedCount: 0, fixedAssetAdditionsCount: 0, fixedAssetIneligibleItcAmount: 0,
            remarks: ''
        },
        labor: {
            totalGrossSalary: 0, pfEmployeeShareCalculated: 0, pfEmployerShareCalculated: 0,
            pfAdminEdliCalculated: 0, pfTotalCalculated: 0, esicEmployeeShareCalculated: 0,
            esicEmployerShareCalculated: 0, esicTotalCalculated: 0, ptDeductedCalculated: 0,
            pfActualDepositDate: '', esicActualDepositDate: '', ptActualDepositDate: '',
            isPfDelayedSec36_1_va: false, isEsicDelayedSec36_1_va: false,
            permanentDisallowanceExposure: 0, remarks: ''
        }
    });
    const [observations, setObservations] = useState<AuditObservationItem[]>([]);
    const [pendingPoints, setPendingPoints] = useState<AuditPendingPointItem[]>([]);

    // ─── Maker-Checker Role & UI Tabs ──────────────────────────────────────────
    // Determines if the authenticated user has Senior CA Partner / Manager / Admin authority
    // Security: derived strictly from signed JWT claims rather than client-mutable localStorage flags
    const isSeniorUser = useMemo(() => {
        try {
            const claims = getSessionUserFromToken();
            if (!claims) return false;

            const jwtRole = String(claims.role || '').toLowerCase();
            const jwtDesig = String(claims.designation || '').toLowerCase();
            const isAdmin = jwtRole === 'admin';

            const combined = `${jwtRole} ${jwtDesig}`;

            // Senior / Partner / Admin / Manager authority check
            return isAdmin ||
                combined.includes('admin') ||
                combined.includes('partner') ||
                combined.includes('senior') ||
                combined.includes('manager') ||
                combined.includes('principal');
        } catch {
            return false;
        }
    }, []);

    const [currentRole, setCurrentRole] = useState<'junior' | 'senior'>('junior');
    const [activeTab, setActiveTab] = useState<'overview' | 'scope' | 'profitability' | 'verification' | 'ratio' | 'observations' | 'pending'>('overview');
    const [configuredFirmName, setConfiguredFirmName] = useState<string>('');

    const auditNavTabs = useMemo(() => [
        { id: 'overview' as const, short: 'Overview', label: '0. Overview', htmlLabel: '0. Overview', icon: ClipboardCheck, color: 'text-indigo-600' },
        { id: 'scope' as const, short: 'Basic details', label: '1. Basic Details & Scope', htmlLabel: '1. Basic Details &amp; Scope', icon: Building2, color: 'text-indigo-600' },
        { id: 'profitability' as const, short: 'Profitability', label: '2. Profitability Status', htmlLabel: '2. Profitability Status', icon: TrendingUp, color: 'text-emerald-600' },
        { id: 'verification' as const, short: 'Checks', label: '3. Core Verification Workings (3.1–3.13)', htmlLabel: '3. Core Verification Workings (3.1–3.13)', icon: FileCheck2, color: 'text-indigo-600' },
        { id: 'ratio' as const, short: 'Ratios', label: '4. Ratio Analysis', htmlLabel: '4. Ratio Analysis', icon: Percent, color: 'text-violet-600' },
        { id: 'observations' as const, short: 'Observations', label: '4. Current Period Observations', htmlLabel: '4. Current Period Observations', icon: AlertTriangle, color: 'text-amber-500', count: observations.length, countColor: 'bg-amber-100 text-amber-800' },
        { id: 'pending' as const, short: 'Pending points', label: '5. Previous Audit Pending Points', htmlLabel: '5. Previous Audit Pending Points', icon: Clock, color: 'text-blue-600', count: pendingPoints.filter(p => p.status !== 'Cleared').length, countColor: 'bg-blue-100 text-blue-800' },
    ], [observations.length, pendingPoints]);

    const [verificationSubTab, setVerificationSubTab] = useState<'vouching' | 'gst' | 'sales' | 'purchase' | 'journal' | 'bank_stmt' | 'bank_loans' | 'bank_26as' | 'roc' | 'cash' | 'fixed' | 'provisions' | 'capital' | 'labor' | 'debtors' | 'expenses' | 'incomes'>('gst');
    const [gstSubTab, setGstSubTab] = useState<'sales' | 'purchase'>('sales');
    const [isVerificationSubTabOpen, setIsVerificationSubTabOpen] = useState<boolean>(false);

    const isGstActive = verificationSubTab === 'gst' || verificationSubTab === 'sales' || verificationSubTab === 'purchase';
    const activeGstSubTab: 'sales' | 'purchase' = verificationSubTab === 'purchase' ? 'purchase' : (verificationSubTab === 'sales' ? 'sales' : gstSubTab);
    const isBankActive = verificationSubTab.startsWith('bank_');
    const bankPart: 'bank_stmt' | 'bank_loans' | 'bank_26as' = isBankActive ? verificationSubTab as 'bank_stmt' | 'bank_loans' | 'bank_26as' : 'bank_stmt';
    const bankAddType: BankFacilityType = bankPart === 'bank_loans' ? 'Cash Credit (CC)' : 'Bank Account';

    const verificationSubTabs = useMemo(() => [
        { 
            id: 'vouching' as const, 
            label: '3.0 Vouching Scope', 
            subtitle: '4 core registers & sample checking checklist', 
            icon: Layers, 
            badge: 'Checklist', 
            color: 'text-indigo-600', 
            bg: 'bg-indigo-50' 
        },
        { 
            id: 'gst' as const, 
            label: 'GST Workings', 
            subtitle: 'Sales (Reco R1) & Purchase (Reco 2B)', 
            icon: FileSpreadsheet, 
            badge: 'GSTR-1 & 2B', 
            color: 'text-blue-600', 
            bg: 'bg-blue-50'
        },
        { 
            id: 'journal' as const, 
            label: '3.3 TDS Working', /* 3.3 Journal & TDS */
            subtitle: 'RCM liability & TDS 194C/J/Q/H/I deductions', 
            icon: FileCheck2, 
            badge: 'TDS & RCM', 
            color: 'text-purple-600', 
            bg: 'bg-purple-50' 
        },
        {
            id: 'bank_stmt' as const,
            label: '3.4.1 Bank Statements',
            subtitle: 'Savings / current accounts, FD & BRS reconciliation',
            icon: Landmark,
            badge: 'Banking',
            color: 'text-amber-600',
            bg: 'bg-amber-50'
        },
        {
            id: 'bank_loans' as const,
            label: '3.4.2 Loan Interest & Borrowings',
            subtitle: 'CC / OD / term loans, interest servicing & 269SS/T',
            icon: Landmark,
            badge: 'Loans',
            color: 'text-amber-600',
            bg: 'bg-amber-50'
        },
        {
            id: 'bank_26as' as const,
            label: '3.4.3 Form 26AS / AIS Reco',
            subtitle: 'TDS credit vs books & AIS SFT checks',
            icon: ShieldAlert,
            badge: '26AS / AIS',
            color: 'text-amber-600',
            bg: 'bg-amber-50'
        },
        { 
            id: 'roc' as const, 
            label: '3.5 ROC Charges', 
            subtitle: 'MCA charge registration & index of charges', 
            icon: Building2, 
            badge: 'MCA / ROC', 
            color: 'text-cyan-600', 
            bg: 'bg-cyan-50' 
        },
        { 
            id: 'cash' as const, 
            label: '3.6 Cash 40A(3)', 
            subtitle: '40A(3) cash limits, 269ST & Fixed Assets', 
            icon: DollarSign, 
            badge: 'Tax Audit', 
            color: 'text-rose-600', 
            bg: 'bg-rose-50' 
        },
        {
            id: 'fixed' as const,
            label: '3.7 Fixed assets',
            subtitle: 'Additions, ITC blocked u/s 17(5), double depreciation',
            icon: Building2,
            badge: 'Fixed assets',
            color: 'text-slate-700',
            bg: 'bg-slate-100'
        },
        {
            id: 'provisions' as const,
            label: '3.8 Provisions',
            subtitle: 'Opening and closing provision balances from Tally',
            icon: Landmark,
            badge: 'Provisions',
            color: 'text-amber-700',
            bg: 'bg-amber-50'
        },
        {
            id: 'capital' as const,
            label: '3.9 Capital account',
            subtitle: 'Only Profit & Loss entries should move the capital',
            icon: Landmark,
            badge: 'Capital',
            color: 'text-indigo-700',
            bg: 'bg-indigo-50'
        },
        { 
            id: 'labor' as const, 
            label: '3.10 Labour Compliances', 
            subtitle: 'PF / ESI / PT challans timely deposits', 
            icon: ShieldCheck, 
            badge: 'PF / ESI', 
            color: 'text-teal-600', 
            bg: 'bg-teal-50' 
        },
        {
            id: 'debtors' as const,
            label: '3.11 Debtors & creditors',
            subtitle: 'Sundry Debtors and Creditors, balances on the wrong side',
            icon: Landmark,
            badge: 'Parties',
            color: 'text-sky-700',
            bg: 'bg-sky-50'
        },
        {
            id: 'expenses' as const,
            label: '3.12 Direct & Indirect Expenses',
            subtitle: 'Direct vs indirect split, month-wise trend, group and journal queries',
            icon: Receipt,
            badge: 'Expenses',
            color: 'text-cyan-700',
            bg: 'bg-cyan-50'
        },
        {
            id: 'incomes' as const,
            label: '3.13 Direct & Indirect Incomes',
            subtitle: 'Direct vs indirect income split, group check, debit balances and large receipts',
            icon: TrendingUp,
            badge: 'Incomes',
            color: 'text-emerald-700',
            bg: 'bg-emerald-50'
        },
    ], []);

    const [salesMatrixViewMode, setSalesMatrixViewMode] = useState<'all' | 'books_r1' | 'books_3b' | 'drc01b'>('all');
    const [salesSelectedPeriod, setSalesSelectedPeriod] = useState<string>('active');
    const [purchaseMatrixViewMode, setPurchaseMatrixViewMode] = useState<'all' | 'books_2b' | 'books_3b' | 'drc01c'>('all');
    const [purchaseSelectedPeriod, setPurchaseSelectedPeriod] = useState<string>('active');
    const [pendingFilter, setPendingFilter] = useState<'All' | 'Pending' | 'In Progress' | 'Cleared'>('All');

    // ─── Excel Attachments State (Sales, Purchase & TDS Reco) ────────────────
    const salesFileInputRef = React.useRef<HTMLInputElement | null>(null);
    const purchaseFileInputRef = React.useRef<HTMLInputElement | null>(null);
    const tdsFileInputRef = React.useRef<HTMLInputElement | null>(null);
    const [salesLocalPathInput, setSalesLocalPathInput] = useState<string>('');
    const [purchaseLocalPathInput, setPurchaseLocalPathInput] = useState<string>('');
    const [tdsLocalPathInput, setTdsLocalPathInput] = useState<string>('');

    // ─── Profitability Status (Schedule III P&L) ──────────────────────────────
    const [profitability, setProfitability] = useState<ProfitabilityStatement>(DEFAULT_PROFITABILITY_STATEMENT);
    const [profitabilityFilePath, setProfitabilityFilePath] = useState<string>('');
    const [loadingProfitability, setLoadingProfitability] = useState<boolean>(false);
    const [showNotesGuidance, setShowNotesGuidance] = useState<boolean>(false);

    // ─── Tally & System State ──────────────────────────────────────────────────
    const [isTallyOnline, setIsTallyOnline] = useState<boolean>(false);
    const [isPingingTally, setIsPingingTally] = useState<boolean>(false);
    const [tallyPort, setTallyPort] = useState<number>(9000);
    const [cashScan, setCashScan] = useState<CashScanSnapshot | null>(null);
    const [isCashSyncing, setIsCashSyncing] = useState<boolean>(false);
    const [isCashSaving, setIsCashSaving] = useState<boolean>(false);
    const [cashScanUnsaved, setCashScanUnsaved] = useState<boolean>(false);
    const [cashSyncNote, setCashSyncNote] = useState<string>('');
    const cashCancelRef = useRef<boolean>(false);
    const cashKeyRef = useRef<string>('');
    const unsavedCashScansRef = useRef(new Map<string, CashScanSnapshot>());
    // Unsaved-changes tracking: serialized working paper now vs the last loaded or saved state (see registration below)
    const serializeWorkingPaperRef = useRef<() => string>(() => '');
    const savedWorkingPaperRef = useRef<string | null>(null);
    const captureBaselineRef = useRef<boolean>(false);
    const [salesRecoRuns, setSalesRecoRuns] = useState<SavedRecoRun[]>([]);
    const [purchaseRecoOverwrite, setPurchaseRecoOverwrite] = useState<boolean>(false);
    const [purchaseRecoSource, setPurchaseRecoSource] = useState<string>('');
    const [isLoadingPurchaseReco, setIsLoadingPurchaseReco] = useState<boolean>(false);
    const [isSyncingBanks, setIsSyncingBanks] = useState<boolean>(false);
    const [isSyncingProvisions, setIsSyncingProvisions] = useState<boolean>(false);
    const [isSyncingCapital, setIsSyncingCapital] = useState<boolean>(false);
    const [isSyncingLoans, setIsSyncingLoans] = useState<boolean>(false);
    const [isSyncingParties, setIsSyncingParties] = useState<boolean>(false);
    const [isSyncingExpenses, setIsSyncingExpenses] = useState<boolean>(false);
    const [isSyncingTds, setIsSyncingTds] = useState<boolean>(false);
    const [isScanningTdsLedgers, setIsScanningTdsLedgers] = useState<boolean>(false);
    const [tdsLedgerOptions, setTdsLedgerOptions] = useState<string[]>([]);
    const [isUploadingTds, setIsUploadingTds] = useState<boolean>(false);
    const [gstClients, setGstClients] = useState<any[]>([]);
    const [recoClientGstin, setRecoClientGstin] = useState<string>('');
    const [purchaseRecoRuns, setPurchaseRecoRuns] = useState<SavedRecoRun[]>([]);
    const [selectedPurchaseRunId, setSelectedPurchaseRunId] = useState<string>('');
    const [selectedSalesRunId, setSelectedSalesRunId] = useState<string>('');
    const [salesRecoOverwrite, setSalesRecoOverwrite] = useState<boolean>(false);
    const [isLoadingSalesReco, setIsLoadingSalesReco] = useState<boolean>(false);
    const [salesRecoSource, setSalesRecoSource] = useState<string>('');
    const [tallyCompanyName, setTallyCompanyName] = useState<string>('');
    const [tallyGstin, setTallyGstin] = useState<string>('');
    const [tallyBooksFrom, setTallyBooksFrom] = useState<string>('');
    const [isTallyModalOpen, setIsTallyModalOpen] = useState<boolean>(false);
    const [isLoadingAudit, setIsLoadingAudit] = useState<boolean>(false);
    const [isSaving, setIsSaving] = useState<boolean>(false);
    const [isAutoPopulating, setIsAutoPopulating] = useState<boolean>(false);

    // ─── Modals State ──────────────────────────────────────────────────────────
    const [revisionModalOpen, setRevisionModalOpen] = useState(false);
    const [revisionNotes, setRevisionNotes] = useState('');
    const [releaseModalOpen, setReleaseModalOpen] = useState(false);
    const [releaseChannel, setReleaseChannel] = useState<'Directory' | 'WhatsApp' | 'Email'>('Directory');
    const [newObs, setNewObs] = useState({
        sectionKey: 'sales',
        title: '',
        description: '',
        severity: 'Medium' as 'Critical' | 'High' | 'Medium' | 'Low' | 'Info',
        riskCategory: 'GST Compliance',
        financialExposure: 0,
        voucherRef: '',
        auditorRecommendation: ''
    });
    const [resolveModalOpen, setResolveModalOpen] = useState(false);
    const [selectedPendingPoint, setSelectedPendingPoint] = useState<AuditPendingPointItem | null>(null);
    const [resolveStatus, setResolveStatus] = useState<'In Progress' | 'Cleared'>('Cleared');
    const [resolveRemarks, setResolveRemarks] = useState('');

    // ─── Firebase Cloud Sync & Senior Review Selection State ──────────────────
    const [submitReviewModalOpen, setSubmitReviewModalOpen] = useState(false);
    const [selectedSenior, setSelectedSenior] = useState('');
    const [customSeniorName, setCustomSeniorName] = useState('');
    const [submissionNotes, setSubmissionNotes] = useState('');
    const [reviewPriority, setReviewPriority] = useState<'Normal' | 'High' | 'Urgent (GST Deadline)'>('Normal');
    const [isSubmittingCloud, setIsSubmittingCloud] = useState(false);
    const [cloudAuditRecord, setCloudAuditRecord] = useState<CloudAuditRecord | null>(null);
    const [isCloudLive, setIsCloudLive] = useState(false);
    const [cloudSeniors, setCloudSeniors] = useState<Array<CloudSeniorAuditor>>([]);
    const [seniorQueueModalOpen, setSeniorQueueModalOpen] = useState(false);
    const [pendingReviewsQueue, setPendingReviewsQueue] = useState<CloudAuditRecord[]>([]);
    const [activeSeniorReviewer, setActiveSeniorReviewer] = useState<string>('ALL');
    const [queueSearchQuery, setQueueSearchQuery] = useState('');
    const [revisionSection, setRevisionSection] = useState('General Scrutiny / Overall Working Paper');
    const [revisionSeverity, setRevisionSeverity] = useState<'Mandatory Fix' | 'Clarification' | 'Advisory'>('Mandatory Fix');
    const [resolvedRevisionPoints, setResolvedRevisionPoints] = useState<Record<string, boolean>>({});

    // ─── Client Quick Add Modal State (Monthly Audit Master) ───────────────────
    const [isAddClientModalOpen, setIsAddClientModalOpen] = useState(false);
    const [newClientGstin, setNewClientGstin] = useState('');
    const [newClientLegalName, setNewClientLegalName] = useState('');
    const [newClientTradeName, setNewClientTradeName] = useState('');
    const [newClientPan, setNewClientPan] = useState('');
    const [newClientAddress, setNewClientAddress] = useState('');
    const [newClientEmail, setNewClientEmail] = useState('');
    const [newClientPhone, setNewClientPhone] = useState('');
    const [isSavingClient, setIsSavingClient] = useState(false);

    // Load Senior Auditors & Reviewers configured in Super Admin Portal
    useEffect(() => {
        let isMounted = true;
        fetchSeniorAuditorsFromCloud().then((seniors) => {
            if (isMounted && Array.isArray(seniors) && seniors.length > 0) {
                setCloudSeniors(seniors);
                // Pre-select first cloud senior if not already configured
                if (!auditHeader.reviewedBy) {
                    setSelectedSenior(seniors[0].name);
                    setAuditHeader(prev => ({ ...prev, reviewedBy: seniors[0].name }));
                }
            }
        }).catch((err) => {
            console.warn('[MonthlyAuditSuite] Could not load senior auditors from cloud:', err);
        });
        return () => { isMounted = false; };
    }, []);

    // Load CA Office Name / Firm Name from system config / Firebase
    useEffect(() => {
        let isMounted = true;
        safeApiFetch('/api/monthly-audits/firm-info')
            .then(res => res.json())
            .then(data => {
                if (isMounted && data && data.firmName) {
                    setConfiguredFirmName(data.firmName);
                    setAuditHeader(prev => {
                        if (!prev.firmName || prev.firmName.trim() === '') {
                            return { ...prev, firmName: data.firmName };
                        }
                        return prev;
                    });
                }
            })
            .catch(() => {});
        return () => { isMounted = false; };
    }, []);

    // Subscribe to Senior's real-time pending queue across all clients
    useEffect(() => {
        const unsubscribe = subscribeToSeniorPendingQueue(
            activeSeniorReviewer,
            (audits) => {
                setPendingReviewsQueue(audits);
            },
            (err) => {
                console.warn('[MonthlyAuditSuite] Pending queue listener error:', err);
            }
        );
        return () => { unsubscribe(); };
    }, [activeSeniorReviewer]);

    // Auto-detect logged-in user role from session / localStorage / active credentials
    useEffect(() => {
        try {
            const rawUser = localStorage.getItem('np_user') || sessionStorage.getItem('np_user') || localStorage.getItem('np_auth_user');
            if (rawUser) {
                const parsed = typeof rawUser === 'string' && rawUser.startsWith('{') ? JSON.parse(rawUser) : { username: rawUser };
                const nameStr = parsed.name || localStorage.getItem('np_user_name') || parsed.username || '';
                if (isSeniorUser) {
                    setCurrentRole('senior');
                    if (nameStr && !auditHeader.reviewedBy) {
                        setAuditHeader(prev => ({ ...prev, reviewedBy: nameStr }));
                    }
                } else {
                    if (nameStr && !auditHeader.preparedBy) {
                        setAuditHeader(prev => ({ ...prev, preparedBy: nameStr }));
                    }
                }
            }
        } catch {
            // keep default fallback
        }
    }, [isSeniorUser]);

    // Robust resolver to extract GSTIN, FY, Month, and Client Name from any audit record or ID
    const resolveAuditIdentifiers = (item: CloudAuditRecord) => {
        const cleanId = (item?.id || '').replace(/^audit_/i, '').replace(/^AUD_/i, '');
        const idParts = cleanId.split('_');
        const idGstinMatch = cleanId.match(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}/i);
        const nameGstinMatch = (item?.clientName || '').match(/[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}/i);

        const matchedClient = clients.find(c =>
            (c.legalName && item?.clientName && c.legalName.toLowerCase().trim() === item.clientName.toLowerCase().trim()) ||
            (c.tradeName && item?.clientName && c.tradeName.toLowerCase().trim() === item.clientName.toLowerCase().trim())
        );

        const targetGstin = (
            item?.clientGstin ||
            (item as any)?.client_gstin ||
            (item as any)?.gstin ||
            (item as any)?.clientId ||
            (item as any)?.client_id ||
            (idGstinMatch ? idGstinMatch[0].toUpperCase() : '') ||
            (nameGstinMatch ? nameGstinMatch[0].toUpperCase() : '') ||
            (matchedClient ? matchedClient.gstin : '') ||
            (idParts[0] && idParts[0].length >= 10 ? idParts[0].toUpperCase() : '') ||
            selectedClientGstin ||
            (clients[0] ? clients[0].gstin : '') ||
            ''
        ).trim().toUpperCase();

        const targetFy = (
            item?.fy ||
            (item as any)?.financialYear ||
            (idParts[1] && idParts[1].includes('-') ? idParts[1] : '') ||
            selectedFy ||
            '2026-27'
        ).trim();

        const targetMonth = (
            item?.month ||
            (idParts[2] ? idParts[2] : '') ||
            selectedMonth ||
            'April'
        ).trim();

        const targetClientName = item?.clientName || (item as any)?.client_name || matchedClient?.legalName || (targetGstin ? `Client (${targetGstin})` : 'Selected Client');

        return {
            targetGstin,
            targetFy,
            targetMonth,
            targetClientName
        };
    };

    // Helper to dismiss / delete an invalid or test cloud audit record from inbox
    const handleDismissCloudAudit = async (item: CloudAuditRecord) => {
        try {
            const toastId = toast.loading('Removing audit request from inbox...');
            await deleteAuditFromFirebase(item.id);
            setPendingReviewsQueue(prev => prev.filter(p => p.id !== item.id));
            toast.success('Audit request removed from review inbox', { id: toastId });
        } catch (err: any) {
            toast.error(`Could not remove request: ${err.message}`);
        }
    };

    // Direct 1-Click Accept & Sign-Off action from Senior Pending Inbox
    const handleDirectAcceptAndApprove = async (item: CloudAuditRecord) => {
        const { targetGstin: rawGstin, targetFy, targetMonth, targetClientName } = resolveAuditIdentifiers(item);
        let targetGstin = (rawGstin === 'UNKNOWN' ? '' : rawGstin).trim();

        // If record has no GSTIN (e.g. submitted before client was added)
        if (!targetGstin) {
            if (clients.length > 0) {
                targetGstin = selectedClientGstin || clients[0].gstin;
            }
        }

        if (!targetGstin) {
            toast.error('This audit was submitted without a client. Please add a client first, or click "Dismiss" to remove this request.', {
                duration: 6000
            });
            setSeniorQueueModalOpen(false);
            setIsAddClientModalOpen(true);
            return;
        }

        const seniorName = item?.reviewedBy || selectedSenior || (activeSeniorReviewer !== 'ALL' ? activeSeniorReviewer : '') || 'Senior CA Partner';
        const notes = 'Audit working papers verified and approved for client release.';
        const apiBase = getApiBase();

        // Dynamically register client in local clients list if not already present
        if (targetGstin && !clients.some(c => c.gstin === targetGstin)) {
            setClients(prev => [{
                gstin: targetGstin,
                legalName: targetClientName !== targetGstin && targetClientName !== 'No Client Selected' ? targetClientName : `Client (${targetGstin})`
            }, ...prev]);
        }

        if (!isSeniorUser) { toast.error('Only a Senior CA Partner can sign off this audit.'); return; }
        const toastId = toast.loading(`Accepting & signing off ${targetClientName} (${targetMonth} ${targetFy})...`);
        setSeniorQueueModalOpen(false);

        try {
            const auditId = item.id || `audit_${targetGstin}_${targetFy}_${targetMonth}`.replace(/[^a-zA-Z0-9_-]/g, '_');

            // 1. Update SQLite backend with multiple lookup keys for guaranteed match
            await requireOk(await safeApiFetch(`/api/monthly-audits/${encodeURIComponent(auditId)}/senior-review`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'APPROVE',
                    reviewedBy: seniorName,
                    seniorReviewNotes: notes,
                    clientGstin: targetGstin,
                    fy: targetFy,
                    month: targetMonth
                })
            }), 'Senior review');

            // 2. Sync to Firebase Cloud with a 3.5s timeout guarantee so slow networks never hang
            const firebasePromise = approveAuditInFirebase({
                clientGstin: targetGstin,
                fy: targetFy,
                month: targetMonth,
                reviewedBy: seniorName,
                seniorReviewNotes: notes
            });
            const cloudState = await waitForCloud(firebasePromise);
            await setCloudSyncState(auditId, cloudState !== 'synced');
            if (cloudState !== 'synced') toast.warning('Signed off on this PC. Cloud sync is not confirmed yet; it will be retried.');

            // 3. Update header state and switch to this audit
            setSelectedClientGstin(targetGstin);
            setSelectedFy(targetFy);
            setSelectedMonth(targetMonth);
            setCurrentRole('senior');
            setAuditHeader(prev => ({
                ...prev,
                clientGstin: targetGstin,
                fy: targetFy,
                month: targetMonth,
                auditStatus: 'APPROVED',
                reviewedBy: seniorName,
                reviewedAt: Date.now()
            }));

            // 4. Update local pending queue immediately
            setPendingReviewsQueue(prev => prev.filter(p =>
                p.id !== item.id && !(
                    (p.clientGstin || (p as any).client_gstin) === targetGstin &&
                    p.fy === targetFy &&
                    p.month === targetMonth
                )
            ));

            toast.success(`Audit for ${targetClientName} (${targetMonth} ${targetFy}) Accepted & Signed Off!`, { id: toastId });
        } catch (err: any) {
            toast.error(`Approval failed: ${err.message}`, { id: toastId });
        }
    };

    // 1-Click Open & Review action from Senior Pending Inbox
    const handleAcceptAndReview = (item: CloudAuditRecord) => {
        const { targetGstin: rawGstin, targetFy, targetMonth, targetClientName } = resolveAuditIdentifiers(item);
        let targetGstin = (rawGstin === 'UNKNOWN' ? '' : rawGstin).trim();

        // If record has no GSTIN (e.g. submitted before client was added)
        if (!targetGstin) {
            if (clients.length > 0) {
                targetGstin = selectedClientGstin || clients[0].gstin;
            }
        }

        if (!targetGstin) {
            toast.error('This audit was submitted without a client. Please add a client first, or click "Dismiss" to remove this request.', {
                duration: 6000
            });
            setSeniorQueueModalOpen(false);
            setIsAddClientModalOpen(true);
            return;
        }

        const targetSenior = item?.reviewedBy || (item as any)?.reviewed_by || selectedSenior;

        // Dynamically register client in local clients list if not already present
        if (targetGstin && !clients.some(c => c.gstin === targetGstin)) {
            setClients(prev => [{
                gstin: targetGstin,
                legalName: targetClientName !== targetGstin && targetClientName !== 'No Client Selected' ? targetClientName : `Client (${targetGstin})`
            }, ...prev]);
        }

        setSelectedClientGstin(targetGstin);
        setSelectedFy(targetFy);
        setSelectedMonth(targetMonth);
        setCurrentRole('senior');
        setActiveTab('verification');
        if (targetSenior) {
            setSelectedSenior(targetSenior);
            setAuditHeader(prev => ({ ...prev, reviewedBy: targetSenior }));
        }
        setSeniorQueueModalOpen(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        toast.success(`Opened ${targetClientName} (${targetMonth} ${targetFy}) in Senior Review Mode`);
    };

    const activeClient = useMemo(() => {
        const found = clients.find(c => c.gstin === selectedClientGstin || (c.id && c.id === selectedClientGstin));
        if (found) return found;
        if (clients.length > 0 && !selectedClientGstin) return clients[0];
        let savedName = '';
        try {
            savedName = localStorage.getItem('monthly_audit_selected_client_name') || localStorage.getItem('np_company_name') || '';
        } catch {}
        return {
            id: 'temp_active',
            gstin: selectedClientGstin || '',
            legalName: savedName || tallyCompanyName || (selectedClientGstin ? `Client (${selectedClientGstin})` : 'Selected Client'),
            tradeName: savedName || tallyCompanyName || (selectedClientGstin ? `Client (${selectedClientGstin})` : 'Selected Client'),
            tallyCompanyName: tallyCompanyName || ''
        };
    }, [clients, selectedClientGstin, tallyCompanyName]);

    const filteredClients = useMemo(() => {
        if (!clientSearchQuery.trim()) return clients;
        const q = clientSearchQuery.toLowerCase();
        return clients.filter(c =>
            c.legalName.toLowerCase().includes(q) ||
            c.gstin.toLowerCase().includes(q) ||
            (c.tradeName && c.tradeName.toLowerCase().includes(q))
        );
    }, [clients, clientSearchQuery]);

    // ─── Available Financial Years (2026-27 onwards + any active/queued historical audit) ──
    const availableFinancialYears = useMemo(() => {
        const list = [...FINANCIAL_YEARS];
        if (selectedFy && !list.includes(selectedFy)) {
            list.unshift(selectedFy);
        }
        pendingReviewsQueue.forEach(p => {
            if (p.fy && !list.includes(p.fy)) {
                list.push(p.fy);
            }
        });
        return Array.from(new Set(list));
    }, [selectedFy, pendingReviewsQueue]);

    // ─── Senior CA Partner / Reviewer Options ─────────────────────────────────
    const availableSeniorOptions = useMemo(() => {
        const partners = new Set<string>();
        // 1. Super Admin Portal Configured Cloud Senior Auditors
        cloudSeniors.forEach(s => {
            if (s.name && s.name.trim()) partners.add(s.name.trim());
        });
        // 2. Audit Header specific partners
        if (auditHeader.partnerName && auditHeader.partnerName.trim()) {
            partners.add(auditHeader.partnerName.trim());
        }
        if (auditHeader.reviewedBy && auditHeader.reviewedBy.trim()) {
            partners.add(auditHeader.reviewedBy.trim());
        }
        if (Array.isArray(auditHeader.teamMembers)) {
            auditHeader.teamMembers.forEach((m: any) => {
                if (typeof m === 'object' && m && m.name) {
                    if (m.role?.includes('Partner') || m.role?.includes('Manager') || m.role?.includes('Senior')) {
                        partners.add(m.name.trim());
                    }
                }
            });
        }
        return Array.from(partners);
    }, [auditHeader.partnerName, auditHeader.reviewedBy, auditHeader.teamMembers, cloudSeniors]);

    // ─── Load Dedicated Monthly Audit Clients Master (Separate from GST) ─────────
    const fetchClients = useCallback(async () => {
        try {
            let clientList: any[] = [];
            try {
                const res = await safeApiFetch('/api/monthly-audit-clients');
                if (res.ok) {
                    const data = await res.json();
                    if (data && Array.isArray(data.clients)) {
                        clientList = data.clients;
                    }
                }
            } catch (cliErr) {
                console.warn('[MonthlyAuditSuite] /api/monthly-audit-clients fetch error:', cliErr);
            }

            if (clientList.length > 0) {
                const mapped = clientList.map((c: any) => ({
                    id: c.id,
                    gstin: c.gstin || c.id,
                    legalName: c.company_name || c.client_name || c.tally_company_name,
                    tradeName: c.tally_company_name || c.company_name || c.client_name,
                    tallyCompanyName: c.tally_company_name,
                    email: c.email,
                    phone: c.phone,
                    address: c.address,
                    pan: c.pan
                }));
                setClients(mapped);
                setSelectedClientGstin(prev => {
                    if (prev && mapped.some((m: any) => m.gstin === prev || m.id === prev)) {
                        return prev;
                    }
                    const savedGstin = localStorage.getItem('monthly_audit_selected_client');
                    if (savedGstin && mapped.some((m: any) => m.gstin === savedGstin || m.id === savedGstin)) {
                        return savedGstin;
                    }
                    return mapped[0].gstin;
                });
            } else {
                setClients([]);
            }
        } catch (err) {
            console.warn('[MonthlyAuditSuite] Could not load clients from server:', err);
        }
    }, []);

    const handleSelectClient = useCallback((c: { id?: string; gstin: string; legalName: string; tradeName?: string; tallyCompanyName?: string }) => {
        const clientIdentifier = c.gstin || c.id || '';
        setSelectedClientGstin(clientIdentifier);
        setIsClientDropdownOpen(false);
        const effectiveClientName = c.tallyCompanyName || c.tradeName || c.legalName;
        try {
            localStorage.setItem('monthly_audit_selected_client', clientIdentifier);
            localStorage.setItem('monthly_audit_selected_client_name', effectiveClientName);
            localStorage.setItem('np_company_name', effectiveClientName);
        } catch {}
        setAuditHeader(prev => ({
            ...prev,
            clientGstin: clientIdentifier,
            clientName: effectiveClientName
        }));
        window.dispatchEvent(new CustomEvent('client-selected', {
            detail: { gstin: clientIdentifier, legalName: c.legalName, tradeName: c.tradeName, tallyCompanyName: c.tallyCompanyName }
        }));
    }, []);

    useEffect(() => {
        fetchClients();
        const handleClientsUpdated = () => {
            fetchClients();
        };
        const handleClientSelected = (e: any) => {
            const { gstin, trade_name, legal_name, clientName, tallyCompanyName } = e.detail || {};
            if (gstin) {
                const cleanGstin = String(gstin).trim().toUpperCase();
                setSelectedClientGstin(cleanGstin);
                const name = tallyCompanyName || trade_name || legal_name || clientName;
                try {
                    localStorage.setItem('monthly_audit_selected_client', cleanGstin);
                    if (name) {
                        localStorage.setItem('monthly_audit_selected_client_name', name);
                        localStorage.setItem('np_company_name', name);
                    }
                } catch {}

                if (name) {
                    setAuditHeader(prev => ({
                        ...prev,
                        clientGstin: cleanGstin,
                        clientName: name
                    }));
                }
            }
        };
        window.addEventListener('clients-updated', handleClientsUpdated);
        window.addEventListener('client-selected', handleClientSelected);
        return () => {
            window.removeEventListener('clients-updated', handleClientsUpdated);
            window.removeEventListener('client-selected', handleClientSelected);
        };
    }, [fetchClients]);

    // ─── Monthly Audit Client Management (Add & Delete) ────────────────────────
    const handleSaveNewClient = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        const trimmedLegal = newClientLegalName.trim();
        const trimmedTrade = newClientTradeName.trim() || trimmedLegal;
        const trimmedGstin = newClientGstin.trim().toUpperCase();

        if (!trimmedLegal && !trimmedTrade) {
            toast.error('Please enter Client or Company Name');
            return;
        }
        if (trimmedGstin && trimmedGstin.length !== 15) {
            toast.error('GSTIN must be 15 characters (e.g. 27AAGCD4105L1ZO) or leave blank if non-GST');
            return;
        }

        setIsSavingClient(true);
        const loadingId = toast.loading(`Registering audit client "${trimmedTrade}"...`);
        try {
            const newId = `audit_cli_${Date.now()}`;
            const res = await safeApiFetch('/api/monthly-audit-clients', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    id: newId,
                    client_name: trimmedLegal,
                    company_name: trimmedTrade,
                    tally_company_name: trimmedTrade,
                    gstin: trimmedGstin,
                    pan: newClientPan.trim() || (trimmedGstin.length === 15 ? trimmedGstin.substring(2, 12) : undefined),
                    email: newClientEmail.trim() || undefined,
                    phone: newClientPhone.trim() || undefined,
                    address: newClientAddress.trim() || undefined
                })
            });

            if (res.ok) {
                toast.success(`Client "${trimmedTrade}" registered in Monthly Audit DB!`, { id: loadingId });
                const newClientObj = {
                    id: newId,
                    gstin: trimmedGstin || newId,
                    legalName: trimmedLegal,
                    tradeName: trimmedTrade,
                    tallyCompanyName: trimmedTrade,
                    email: newClientEmail.trim() || undefined,
                    phone: newClientPhone.trim() || undefined,
                    address: newClientAddress.trim() || undefined,
                    pan: newClientPan.trim() || undefined
                };

                setClients(prev => [newClientObj, ...prev.filter(c => c.id !== newId)]);
                setSelectedClientGstin(trimmedGstin || newId);
                setAuditHeader(prev => ({
                    ...prev,
                    clientName: trimmedTrade,
                    clientGstin: trimmedGstin || newId
                }));
                try {
                    localStorage.setItem('monthly_audit_selected_client', trimmedGstin || newId);
                    localStorage.setItem('monthly_audit_selected_client_name', trimmedTrade);
                    localStorage.setItem('np_company_name', trimmedTrade);
                } catch {}

                // Reset modal state
                setNewClientGstin('');
                setNewClientLegalName('');
                setNewClientTradeName('');
                setNewClientPan('');
                setNewClientAddress('');
                setNewClientEmail('');
                setNewClientPhone('');
                setIsAddClientModalOpen(false);
            } else {
                const errData = await res.json().catch(() => ({}));
                toast.error(errData.error || 'Failed to save client in Monthly Audit DB', { id: loadingId });
            }
        } catch (err: any) {
            toast.error(`Error saving client: ${err.message || err}`, { id: loadingId });
        } finally {
            setIsSavingClient(false);
        }
    };

    const handleDeleteClient = async (gstinOrId: string, legalName: string, clientId?: string) => {
        const idToDelete = clientId || gstinOrId;
        const ok = await confirm({
            title: 'Delete Monthly Audit Client?',
            description: `Are you sure you want to delete "${legalName}" from the Monthly Audit Client Master?`,
            confirmText: 'Delete Client',
            variant: 'destructive'
        });
        if (!ok) return;

        try {
            const res = await safeApiFetch(`/api/monthly-audit-clients/${encodeURIComponent(idToDelete)}`, {
                method: 'DELETE'
            });
            if (res.ok) {
                toast.success(`Client "${legalName}" deleted from Monthly Audit master`);
                setClients(prev => prev.filter(c => (c.id ? c.id !== idToDelete : c.gstin !== idToDelete)));
                if (selectedClientGstin === gstinOrId || selectedClientGstin === idToDelete) {
                    const remaining = clients.filter(c => (c.id ? c.id !== idToDelete : c.gstin !== idToDelete));
                    if (remaining.length > 0) {
                        const nextClient = remaining[0];
                        setSelectedClientGstin(nextClient.gstin || nextClient.id || '');
                        setAuditHeader(prev => ({
                            ...prev,
                            clientName: nextClient.legalName || nextClient.tradeName,
                            clientGstin: nextClient.gstin || nextClient.id || ''
                        }));
                    } else {
                        setSelectedClientGstin('');
                        setAuditHeader(prev => ({ ...prev, clientName: '', clientGstin: '' }));
                    }
                }
            } else {
                toast.error('Could not delete client');
            }
        } catch (err: any) {
            toast.error(`Error deleting client: ${err.message || err}`);
        }
    };

    // ─── Live Tally XML Gateway & Active Company Extractor ──────────────────────
    const pingTally = useCallback(async (customPort?: number) => {
        const targetPort = customPort || tallyPort || 9000;
        setIsPingingTally(true);
        try {
            const res = await safeApiFetch('/api/tally/test-connection', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ port: targetPort })
            });
            const data = await res.json();
            const online = Boolean(data.success && data.isOnline);
            setIsTallyOnline(online);
            if (online) {
                const detectedCompany = data.companyName || '';
                setTallyCompanyName(detectedCompany);
                setTallyGstin(data.gstin || '');
                setTallyBooksFrom(data.booksFrom || '');

                // Automatically update auditHeader clientName so report reflects the live Tally company name!
                if (detectedCompany) {
                    setAuditHeader(prev => {
                        if (!prev.clientName || prev.clientName === 'Selected Client' || prev.clientName === 'Client Entity' || prev.clientName === 'No Client Selected') {
                            return {
                                ...prev,
                                clientName: detectedCompany,
                                clientGstin: data.gstin || prev.clientGstin
                            };
                        }
                        return prev;
                    });
                }
            } else {
                setIsTallyOnline(false);
                setTallyCompanyName('');
            }
            return data;
        } catch {
            setIsTallyOnline(false);
            setTallyCompanyName('');
            return { success: false, isOnline: false };
        } finally {
            setIsPingingTally(false);
        }
    }, [tallyPort]);

    const syncActiveTallyCompanyAsClient = useCallback(async () => {
        if (!tallyCompanyName) {
            toast.error('No active company detected from Tally Prime');
            return;
        }
        const toastId = toast.loading(`Setting "${tallyCompanyName}" as client on report...`);
        try {
            const res = await safeApiFetch('/api/monthly-audit-clients/sync-tally', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    tally_company_name: tallyCompanyName,
                    gstin: tallyGstin,
                    financial_year: tallyBooksFrom
                })
            });
            const data = await res.json();
            if (data.success && data.client) {
                toast.success(`Client "${tallyCompanyName}" set on Report & saved to Monthly Audit DB!`, { id: toastId });
                await fetchClients();
                const targetGstin = data.client.gstin || data.client.id;
                setSelectedClientGstin(targetGstin);
                setAuditHeader(prev => ({
                    ...prev,
                    clientName: tallyCompanyName,
                    clientGstin: targetGstin
                }));
                try {
                    localStorage.setItem('monthly_audit_selected_client', targetGstin);
                    localStorage.setItem('monthly_audit_selected_client_name', tallyCompanyName);
                    localStorage.setItem('np_company_name', tallyCompanyName);
                } catch {}
            } else {
                toast.error(data.error || 'Could not sync Tally company', { id: toastId });
            }
        } catch (err: any) {
            toast.error(`Sync error: ${err.message || err}`, { id: toastId });
        }
    }, [tallyCompanyName, tallyGstin, tallyBooksFrom, fetchClients]);

    useEffect(() => {
        pingTally();
    }, [pingTally]);

    // ─── 3.6 Cash scan: full-year Tally sync, saved per client + FY ──────────────
    // Synced-but-unsaved results are kept per client + FY, so switching client or FY does not lose them
    const cashKey = (gstin: string, fy: string) => `${gstin}|${fy}`;

    useEffect(() => {
        if (!selectedClientGstin || !selectedFy) { setCashScan(null); setCashScanUnsaved(false); return; }
        const key = cashKey(selectedClientGstin, selectedFy);
        cashKeyRef.current = key;
        const pending = unsavedCashScansRef.current.get(key);
        if (pending) { setCashScan(pending); setCashScanUnsaved(true); return; }
        setCashScanUnsaved(false);
        let cancelled = false;
        safeApiFetch(`/api/monthly-audit-cash-scans?client_gstin=${encodeURIComponent(selectedClientGstin)}&fy=${encodeURIComponent(selectedFy)}`)
            .then(res => (res.ok ? res.json() : null))
            .then(data => { if (!cancelled) setCashScan(data?.snapshot ?? null); })
            .catch(() => { if (!cancelled) setCashScan(null); });
        return () => { cancelled = true; };
    }, [selectedClientGstin, selectedFy]);

    const handleCashSync = async () => {
        const toastId = 'monthly-cash-sync';
        const key = cashKey(selectedClientGstin, selectedFy);
        cashCancelRef.current = false;
        setIsCashSyncing(true);
        setCashSyncNote('Starting...');
        toast.loading(`Syncing ${selectedFy} cash transactions from Tally...`, { id: toastId });
        try {
            const snap = await runMonthlyCashScan(tallyPort, selectedFy, {
                isCancelled: () => cashCancelRef.current,
                onProgress: (done, total, label) => {
                    setCashSyncNote(label === 'done' ? 'Finishing...' : `Reading ${label} (${done + 1} of ${total})`);
                }
            });
            unsavedCashScansRef.current.set(key, snap);
            if (cashKeyRef.current === key) { setCashScan(snap); setCashScanUnsaved(true); }
            toast.success(`Cash scan ready: ${snap.observations.length} exception(s). Click Save Cash Scan to keep it.`, { id: toastId });
        } catch (err) {
            const cancelled = String(err).includes('Cancelled');
            if (cancelled) toast.info('Cash sync cancelled', { id: toastId });
            else toast.error('Cash sync failed', { id: toastId, description: String(err) });
        } finally {
            setIsCashSyncing(false);
            setCashSyncNote('');
        }
    };

    const handleCashCancel = () => {
        cashCancelRef.current = true;
        setCashSyncNote('Cancelling...');
    };

    const handleCashSave = async () => {
        if (!cashScan) return;
        const key = cashKey(selectedClientGstin, selectedFy);
        setIsCashSaving(true);
        try {
            const res = await safeApiFetch('/api/monthly-audit-cash-scans', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ client_gstin: selectedClientGstin, fy: selectedFy, snapshot: cashScan })
            });
            if (!res.ok) throw new Error(`Server returned ${res.status}`);
            unsavedCashScansRef.current.delete(key);
            if (cashKeyRef.current === key) setCashScanUnsaved(false);
            toast.success('Cash scan saved to Monthly Audit');
        } catch (err) {
            toast.error('Cash scan save failed', { description: String(err) });
        } finally {
            setIsCashSaving(false);
        }
    };

    // ─── 3.1 Sales: load the saved reco report for this client + FY ──────────────
    useEffect(() => {
        setSalesRecoSource('');
        if (!selectedClientGstin || !selectedFy) { setSalesRecoRuns([]); setSelectedSalesRunId(''); return; }
        let cancelled = false;
        safeApiFetch(`/api/audit-storage/reco-runs/${encodeURIComponent(selectedClientGstin)}/${encodeURIComponent(selectedFy)}`)
            .then(res => (res.ok ? res.json() : null))
            .then(data => {
                if (cancelled) return;
                const runs: SavedRecoRun[] = Array.isArray(data?.runs) ? data.runs : [];
                setSalesRecoRuns(runs);
                setSelectedSalesRunId(runs[0]?.run_id ?? '');
            })
            .catch(() => { if (!cancelled) { setSalesRecoRuns([]); setSelectedSalesRunId(''); } });
        return () => { cancelled = true; };
    }, [selectedClientGstin, selectedFy]);

    const handleLoadSalesRecoRun = async () => {
        const run = salesRecoRuns.find(r => r.run_id === selectedSalesRunId);
        if (!run) { toast.warning('Pick a saved reco report first'); return; }
        setIsLoadingSalesReco(true);
        try {
            const res = await safeApiFetch(`/api/audit-storage/reco-runs/detail/${encodeURIComponent(run.run_id)}`);
            if (!res.ok) throw new Error(`Server returned ${res.status}`);
            const data = await res.json();
            const monthly = data?.data?.metadata?.outputResults?.monthlySummaries;
            if (!Array.isArray(monthly) || monthly.length === 0) {
                toast.error('This saved reco report has no sales (R1 vs Books) data');
                return;
            }
            const base = verification?.sales?.monthlyMatrix?.length === 12 ? verification.sales.monthlyMatrix : createInitialSales3WayMatrix();
            const result = fillSalesMatrixFromRows(base, salesRowsFromRunSummaries(monthly), { overwrite: salesRecoOverwrite });
            setVerification(prev => ({ ...prev, sales: { ...prev.sales, ...salesTotalsFromMatrix(result.matrix, prev.sales) } }));
            setSalesRecoSource(`reco report ${formatRunDate(run.run_date)}`);
            toast.success(`Loaded ${result.filled} value(s)${result.kept ? `, kept ${result.kept} existing` : ''}`);
        } catch (err) {
            toast.error('Could not load the saved reco report', { description: String(err) });
        } finally {
            setIsLoadingSalesReco(false);
        }
    };

    // ─── 3.2 Purchase: GST client list, then that client's saved reco runs for the FY ───
    useEffect(() => {
        safeApiFetch('/api/reco-data/clients')
            .then(res => (res.ok ? res.json() : null))
            .then(data => setGstClients(Array.isArray(data?.clients) ? data.clients : []))
            .catch(() => setGstClients([]));
    }, []);

    useEffect(() => {
        setPurchaseRecoRuns([]);
        setSelectedPurchaseRunId('');
        if (!recoClientGstin || !selectedFy) return;
        let cancelled = false;
        // Runs are folder stamps (YYYY-MM-DD_HH-mm). Keep only those inside the selected FY (Apr to Mar).
        const startFy = selectedFy.slice(0, 4);
        const fyFrom = `${startFy}-04-01`;
        const fyTo = `${Number(startFy) + 1}-03-31`;
        safeApiFetch(`/api/reco-data/runs?client=${encodeURIComponent(recoClientGstin)}`)
            .then(res => (res.ok ? res.json() : null))
            .then(data => {
                if (cancelled) return;
                const stamps: string[] = Array.isArray(data?.runs) ? data.runs : [];
                const runs: SavedRecoRun[] = stamps
                    .filter(s => s.slice(0, 10) >= fyFrom && s.slice(0, 10) <= fyTo)
                    .map(s => ({ run_id: s, run_date: s.replace('_', ' '), summary: null, metadata: null }));
                setPurchaseRecoRuns(runs);
                setSelectedPurchaseRunId(runs[0]?.run_id ?? '');
            })
            .catch(() => { if (!cancelled) { setPurchaseRecoRuns([]); setSelectedPurchaseRunId(''); } });
        return () => { cancelled = true; };
    }, [recoClientGstin, selectedFy]);

    // ─── 3.2 Purchase: load the chosen saved reco run into the 2B matrix ───
    const handleLoadPurchaseRecoRun = async () => {
        const run = purchaseRecoRuns.find(r => r.run_id === selectedPurchaseRunId);
        if (!run) { toast.warning('Pick a GST client and a saved reco report first'); return; }
        setIsLoadingPurchaseReco(true);
        try {
            const res = await safeApiFetch(`/api/reco-data/run?client=${encodeURIComponent(recoClientGstin)}&stamp=${encodeURIComponent(run.run_id)}`);
            if (!res.ok) throw new Error(`Server returned ${res.status}`);
            const data = await res.json();
            const matched = data?.run?.results;
            const rows = purchaseRowsFromRecoResults(Array.isArray(matched) ? matched : []);
            if (!rows.some(Boolean)) {
                toast.error('This saved reco report has no purchase (2B) rows');
                return;
            }
            const base = verification?.purchase?.monthlyMatrix?.length === 12 ? verification.purchase.monthlyMatrix : createInitialPurchase3WayMatrix();
            const result = fillPurchaseMatrixFromRows(base, rows, { overwrite: purchaseRecoOverwrite });
            setVerification(prev => ({ ...prev, purchase: { ...prev.purchase, ...purchaseTotalsFromMatrix(result.matrix, prev.purchase) } }));
            setPurchaseRecoSource(`reco report ${formatRunDate(run.run_date)}`);
            toast.success(`Loaded ${result.filled} value(s)${result.kept ? `, kept ${result.kept} existing` : ''}`);
        } catch (err) {
            toast.error('Could not load the saved reco report', { description: String(err) });
        } finally {
            setIsLoadingPurchaseReco(false);
        }
    };

    // ─── 3.1 Sales: load the chosen reco folder run (organisation + run picker) into the R1 matrix ───
    const handleLoadSalesRecoFolderRun = async () => {
        const run = purchaseRecoRuns.find(r => r.run_id === selectedPurchaseRunId);
        if (!run) { toast.warning('Pick an organisation and a saved reco run first'); return; }
        setIsLoadingSalesReco(true);
        try {
            const res = await safeApiFetch(`/api/reco-data/run?client=${encodeURIComponent(recoClientGstin)}&stamp=${encodeURIComponent(run.run_id)}`);
            if (!res.ok) throw new Error(`Server returned ${res.status}`);
            const data = await res.json();
            const monthly = data?.run?.outputResults?.monthlySummaries;
            if (!Array.isArray(monthly) || monthly.length === 0) {
                toast.error('This reco run has no sales (R1 vs Books) data. Run the reco again and save it.');
                return;
            }
            const base = verification?.sales?.monthlyMatrix?.length === 12 ? verification.sales.monthlyMatrix : createInitialSales3WayMatrix();
            const result = fillSalesMatrixFromRows(base, salesRowsFromRunSummaries(monthly), { overwrite: salesRecoOverwrite });
            setVerification(prev => ({ ...prev, sales: { ...prev.sales, ...salesTotalsFromMatrix(result.matrix, prev.sales) } }));
            setSalesRecoSource(`reco report ${run.run_date}`);
            toast.success(`Loaded ${result.filled} value(s)${result.kept ? `, kept ${result.kept} existing` : ''}`);
        } catch (err) {
            toast.error('Could not load the saved reco report', { description: String(err) });
        } finally {
            setIsLoadingSalesReco(false);
        }
    };

    // ─── 3.4.1 Bank Statements: connect to Tally, then pull Bank Accounts (group) with closing balances ───
    const handleConnectTally = async () => {
        const data = await pingTally(tallyPort || 9000);
        if (data?.isOnline) toast.success('Connected to Tally', { description: data.companyName || undefined });
        else toast.error('Tally is not reachable', { description: `Open TallyPrime with the company loaded (port ${tallyPort || 9000}).` });
    };

    const handleSyncBanksFromTally = async () => {
        const toastId = 'monthly-bank-sync';
        setIsSyncingBanks(true);
        toast.loading('Reading Bank Accounts from Tally...', { id: toastId });
        try {
            const ledgers = await fetchAllLedgerNames({ host: 'localhost', port: tallyPort || 9000 });
            const banks = ledgers.filter(l => String(l.parent || '').trim().toUpperCase() === 'BANK ACCOUNTS');
            if (banks.length === 0) { toast.warning('No ledgers under Bank Accounts in Tally', { id: toastId }); return; }
            // Tally returns the closing balance as of today, so the balance is correct up to the last entry on each account.
            // With no entry in the FY the balance is the opening balance, which is as on the FY start.
            const fyStart = `${String(selectedFy).slice(0, 4)}-04-01`;
            const today = new Date().toISOString().slice(0, 10);
            const lastEntryByLedger = new Map<string, string>();
            let entryDatesLoaded = false;
            try {
                const entries = await fetchLedgerVouchers(banks.map(b => b.name), fyStart, today, { host: 'localhost', port: tallyPort || 9000 });
                entries.forEach(e => {
                    const key = e.ledgerName.trim().toUpperCase();
                    if (e.date && e.date > (lastEntryByLedger.get(key) || '')) lastEntryByLedger.set(key, e.date);
                });
                entryDatesLoaded = true;
            } catch (err) {
                console.warn('[Monthly audit] bank entry dates unavailable', err);
            }
            const asOnFor = (name: string): string | undefined => (entryDatesLoaded ? (lastEntryByLedger.get(name.trim().toUpperCase()) || fyStart) : undefined);
            const current = [...(verification?.bankLoans?.facilities || [])];
            let added = 0;
            let updated = 0;
            banks.forEach(b => {
                const balance = Number(b.signedClosingBalance ?? b.closingBalance) || 0;
                const balanceAsOn = asOnFor(b.name);
                const idx = current.findIndex(f => f.facilityType === 'Bank Account' && f.name.trim().toLowerCase() === b.name.trim().toLowerCase());
                if (idx >= 0) { current[idx] = { ...current[idx], balance, group: b.parent, balanceAsOn: balanceAsOn ?? current[idx].balanceAsOn }; updated++; }
                else { current.push({ id: `bf_tally_${Date.now()}_${added}`, facilityType: 'Bank Account', name: b.name, balance, balanceAsOn, status: 'Not Matched', comment: 'From Tally: match with bank statement', group: b.parent }); added++; }
            });
            const bankCount = current.filter(f => f.facilityType === 'Bank Account').length;
            const loanCount = current.filter(f => f.facilityType !== 'Bank Account' && f.facilityType !== 'Fixed Deposit (FD)').length;
            setVerification(prev => ({ ...prev, bankLoans: { ...prev.bankLoans, facilities: current, bankAccountsCount: bankCount, loanAccountsCount: loanCount } }));
            toast.success(`Synced ${banks.length} bank account(s) from Tally`, { id: toastId, description: `${added} added, ${updated} balance(s) updated. Match each with the bank statement.` });
        } catch (err) {
            toast.error('Tally bank sync failed', { id: toastId, description: String(err) });
        } finally {
            setIsSyncingBanks(false);
        }
    };

    // ─── 3.7 Fixed assets: the auditor's own entries (new handler; nothing existing changes) ───
    const handleUpdateFixedAsset = (field: 'fixedAssetAdditionsTotal' | 'fixedAssetAdditionsCount' | 'fixedAssetIneligibleItcAmount' | 'faDoubleDepreciationRisk', value: number | boolean) => {
        setVerification(prev => ({ ...prev, cashCompliance: { ...prev.cashCompliance, [field]: value } }));
    };

    // ─── 3.8 Provisions: Tally Provisions group, opening and closing balances (credit shown positive) ───
    const handleSyncProvisionsFromTally = async () => {
        const toastId = 'monthly-provisions-sync';
        setIsSyncingProvisions(true);
        toast.loading('Reading provisions from Tally...', { id: toastId });
        try {
            const ledgers = await fetchAllLedgerNames({ host: 'localhost', port: tallyPort || 9000 });
            const allRows: ProvisionLedgerItem[] = ledgers
                .filter(l => String(l.parent || '').toUpperCase().includes('PROVISION'))
                .map(l => ({
                    name: l.name,
                    parent: l.parent,
                    remarks: (verification?.cashCompliance?.provisionLedgers || []).find((x: any) => x.name === l.name)?.remarks || '',
                    openingBalance: -(Number(l.signedOpeningBalance) || 0),
                    closingBalance: -(Number(l.signedClosingBalance ?? l.closingBalance) || 0),
                }));
            // Zero-balance provision ledgers are not shown: nothing to audit on them.
            const rows = allRows.filter(r => r.openingBalance !== 0 || r.closingBalance !== 0);
            if (rows.length === 0) { toast.warning('No provision ledgers with a balance found in Tally', { id: toastId }); return; }
            const closeTotal = rows.reduce((s, r) => s + r.closingBalance, 0);
            setVerification(prev => ({ ...prev, cashCompliance: { ...prev.cashCompliance, provisionLedgers: rows, closingProvisionsAmount: closeTotal } }));
            toast.success(`Synced ${rows.length} provision ledger(s) from Tally`, { id: toastId, description: 'Review the balances, then tick the checks.' });
        } catch (err) {
            toast.error('Tally provisions sync failed', { id: toastId, description: String(err) });
        } finally {
            setIsSyncingProvisions(false);
        }
    };

    const handleUpdateProvisionRemark = (name: string, remarks: string) => {
        setVerification(prev => ({
            ...prev,
            cashCompliance: {
                ...prev.cashCompliance,
                provisionLedgers: (prev.cashCompliance?.provisionLedgers || []).map(r => (r.name === name ? { ...r, remarks } : r))
            }
        }));
    };

    const handleUpdateProvisionFlag = (field: 'openingProvisionsReversed' | 'closingProvisionsDone', value: boolean) => {
        setVerification(prev => ({ ...prev, cashCompliance: { ...prev.cashCompliance, [field]: value } }));
    };

    // ─── 3.9 Capital account: capital ledgers, their FY vouchers, and entries not from Profit & Loss ───
    const handleSyncCapitalFromTally = async () => {
        const toastId = 'monthly-capital-sync';
        setIsSyncingCapital(true);
        toast.loading('Reading capital accounts from Tally...', { id: toastId });
        try {
            const cfg = { host: 'localhost', port: tallyPort || 9000 };
            const ledgers = await fetchAllLedgerNames(cfg);
            const caps = ledgers.filter(l => String(l.parent || '').trim().toUpperCase() === 'CAPITAL ACCOUNT');
            if (caps.length === 0) { toast.warning('No ledgers under Capital Account in Tally', { id: toastId }); return; }
            const names = caps.map(c => c.name);
            const startYear = Number(selectedFy.slice(0, 4));
            const entries = await fetchLedgerVouchers(names, `${startYear}-04-01`, `${startYear + 1}-03-31`, cfg);
            const excMap = capitalExceptionsFromVouchers(entries, names);
            const rows: CapitalLedgerItem[] = caps.map(c => ({
                name: c.name,
                parent: c.parent,
                openingBalance: -(Number(c.signedOpeningBalance) || 0),
                closingBalance: -(Number(c.signedClosingBalance ?? c.closingBalance) || 0),
                exceptions: excMap.get(c.name.trim().toUpperCase()) || [],
            }));
            setVerification(prev => ({ ...prev, cashCompliance: { ...prev.cashCompliance, capitalLedgers: rows } }));
            const exc = rows.reduce((s, r) => s + r.exceptions.length, 0);
            toast.success(`Synced ${rows.length} capital account(s)`, { id: toastId, description: exc ? `${exc} entr${exc === 1 ? 'y' : 'ies'} not from Profit & Loss` : 'Only Profit & Loss entries found' });
        } catch (err) {
            toast.error('Tally capital sync failed', { id: toastId, description: String(err) });
        } finally {
            setIsSyncingCapital(false);
        }
    };

    // ─── 3.4.2 Loans: every ledger under Loans (Liability), sub-groups included; rows keep their Tally group ───
    const handleSyncLoansFromTally = async () => {
        const toastId = 'monthly-loans-sync';
        setIsSyncingLoans(true);
        toast.loading('Reading loans and borrowings from Tally...', { id: toastId });
        try {
            const cfg = { host: 'localhost', port: tallyPort || 9000 };
            const [ledgers, meta] = await Promise.all([fetchAllLedgerNames(cfg), fetchTallyMetadata(cfg)]);
            const loans = ledgers.filter(l => isUnderLoansGroup(l.parent, meta.groupParentMap));
            if (loans.length === 0) { toast.warning('No ledgers under Loans (Liability) in Tally', { id: toastId }); return; }
            const current = [...(verification?.bankLoans?.facilities || [])];
            let added = 0;
            let updated = 0;
            loans.forEach(l => {
                // Credit balances (liabilities) are shown as positive amounts
                const balance = -(Number(l.signedClosingBalance ?? l.closingBalance) || 0);
                const idx = current.findIndex(f => f.facilityType !== 'Bank Account' && f.name.trim().toLowerCase() === l.name.trim().toLowerCase());
                if (idx >= 0) { current[idx] = { ...current[idx], balance, group: l.parent }; updated++; }
                else {
                    current.push({ id: `bf_loan_${Date.now()}_${added}`, facilityType: loanFacilityType(l.parent), name: l.name, balance, status: 'Not Matched', comment: 'From Tally: match with loan statement', group: l.parent });
                    added++;
                }
            });
            const bankCount = current.filter(f => f.facilityType === 'Bank Account').length;
            const loanCount = current.filter(f => f.facilityType !== 'Bank Account' && f.facilityType !== 'Fixed Deposit (FD)').length;
            setVerification(prev => ({ ...prev, bankLoans: { ...prev.bankLoans, facilities: current, bankAccountsCount: bankCount, loanAccountsCount: loanCount } }));
            toast.success(`Synced ${loans.length} loan ledger(s) from Tally`, { id: toastId, description: `${added} added, ${updated} balance(s) updated. Match each with the loan statement.` });
        } catch (err) {
            toast.error('Tally loans sync failed', { id: toastId, description: String(err) });
        } finally {
            setIsSyncingLoans(false);
        }
    };

    // ─── 3.11 Debtors & creditors: Sundry Debtors and Sundry Creditors, sub-groups included ───
    // ─── 3.11 TDS reco used for "TDS deducted, not booked" / "short deducted" ───
    const loadPartyTdsResults = async (runId: string): Promise<any[]> => {
        const run = tdsRecoRuns.find((r: any) => r.id === runId);
        if (!run) return [];
        const res = await safeApiFetch(`/api/tds/local-snapshots/${encodeURIComponent(run.id)}`);
        if (!res.ok) throw new Error(`Server returned ${res.status}`);
        const payload = await res.json();
        return Array.isArray(payload?.results) ? payload.results : [];
    };

    const tdsRunLabel = (runId: string): string => {
        const run = tdsRecoRuns.find((r: any) => r.id === runId);
        if (!run) return '';
        const when = run.createdAt ? new Date(run.createdAt).toLocaleString('en-IN') : 'date n/a';
        return `${run.companyName || 'Unnamed'}, saved ${when}`;
    };

    // Applies a saved TDS reco to the creditor rows already on screen (no Tally read needed)
    // Saves the chosen reco's TDS issues (shown in the 3.11 TDS tab, even before Sync) and, when creditor rows exist, marks them
    const applyPartyTdsRun = async (runId: string): Promise<{ issues: number; matched: number; unmatched: string[] }> => {
        const rows = verification?.cashCompliance?.partyLedgers || [];
        const results = runId ? await loadPartyTdsResults(runId) : [];
        const issues = tdsIssueRows(results);
        const tds = rows.length > 0 ? attachTdsNotBooked(rows, results) : { rows, matched: 0, unmatched: [] as string[] };
        const run = tdsRecoRuns.find((r: any) => r.id === runId);
        const tdsReco = runId ? { runId, label: tdsRunLabel(runId), issues, savedAt: run?.createdAt || '' } : undefined;
        setVerification(prev => ({
            ...prev,
            cashCompliance: { ...prev.cashCompliance, partyLedgers: tds.rows, tdsUnmatched: tds.unmatched, tdsReco }
        }));
        return { issues: issues.length, matched: tds.matched, unmatched: tds.unmatched };
    };

    // Picking a reco from the 3.11 dropdown applies it straight away
    const handleSelectPartyTdsRun = async (runId: string) => {
        setPartyTdsRunId(runId);
        try {
            const { issues, matched, unmatched } = await applyPartyTdsRun(runId);
            if (!runId) { toast.success('TDS check cleared'); return; }
            const matchNote = (verification?.cashCompliance?.partyLedgers || []).length > 0
                ? ` · ${matched} creditor(s) matched${unmatched.length > 0 ? `, ${unmatched.length} not in creditors` : ''}`
                : ' · sync Tally to match creditors';
            toast.success(`TDS reco applied: ${issues} issue(s)`, { description: `${tdsRunLabel(runId)}${matchNote}` });
        } catch (err) {
            toast.error('Could not apply the TDS reco', { description: String(err) });
        }
    };

    const handleSyncDebtorsFromTally = async () => {
        const toastId = 'monthly-debtors-sync';
        setIsSyncingParties(true);
        toast.loading('Reading debtors and creditors from Tally...', { id: toastId });
        try {
            const cfg = { host: 'localhost', port: tallyPort || 9000 };
            // Balance as on FY end (today, while the FY is still running); queries from the full-FY voucher scan
            const { fromDate, fyEnd, evaluationDate } = fyScanWindow(selectedFy);
            const [ledgers, meta, scrutinyData, afterData] = await Promise.all([
                fetchAllLedgerNames(cfg),
                fetchTallyMetadata(cfg),
                fetchFinalisationDataFromTally(fromDate, fyEnd, cfg),
                // Tally's current closing includes everything, so movements after the as-on date are taken back off
                fetchFinalisationDataFromTally(dayAfter(evaluationDate), '2099-12-31', cfg)
            ]);
            const asOfLedgers = ledgersAsOf(ledgers, netMovementByParty(afterData.parties));
            // Zero-balance parties are read too: a creditor written off to P&L ends at zero but still has FY vouchers
            const allRows = partyLedgersFromTally(asOfLedgers, meta.groupParentMap, meta.gstinMap, true);
            if (allRows.length === 0) { toast.warning('No ledgers under Sundry Debtors or Sundry Creditors in Tally', { id: toastId }); return; }
            const observations = runCreditorFinalisationScrutiny(scrutinyData);
            const withQueries = attachPartyQueries(allRows, observations);
            // FY vouchers per party: FIFO open bills, activity count, payments for matching and write-offs
            // Reuses the FY voucher scan above: no extra Tally request per group of ledgers
            let withActivity = withQueries.filter(r => r.closingBalance !== 0);
            try {
                const partyNames = new Set(allRows.map(r => r.name.trim().toUpperCase()));
                const entries = entriesFromVoucherScan(scrutinyData.allVouchers, partyNames, evaluationDate);
                // Write-offs are looked for over the whole FY: a year-end journal can be dated after today
                const fyEntries = entriesFromVoucherScan(scrutinyData.allVouchers, partyNames, fyEnd);
                withActivity = partyActivity(withQueries, entries, fromDate, buildPartyLedgerContext(meta.ledgerParentMap, meta.groupParentMap, meta.taxMap), fyEntries)
                    .filter(r => r.closingBalance !== 0 || (r.writeOffs || []).length > 0);
            } catch (err) {
                toast.warning('Party vouchers could not be read; bills not refreshed', { id: toastId, description: String(err) });
            }
            // TDS problems from the selected saved TDS reco (Missing in Books / Short Deducted), creditors only
            // The TDS reco picked in 3.11 (before sync); none picked means the TDS check is skipped
            let tdsNote = 'no TDS reco picked';
            let tdsUnmatched: string[] = [];
            let withTds = withActivity;
            if (partyTdsRunId) {
                try {
                    const tdsResults = await loadPartyTdsResults(partyTdsRunId);
                    const tds = attachTdsNotBooked(withActivity, tdsResults);
                    withTds = tds.rows;
                    tdsUnmatched = tds.unmatched;
                    tdsNote = `${tds.matched} creditor(s) with TDS issue (reco ${tdsRunLabel(partyTdsRunId)})`;
                } catch (err) {
                    tdsNote = 'TDS reco could not be read';
                }
            }
            // keep remarks already written against the same party
            const oldRemarks = new Map((verification?.cashCompliance?.partyLedgers || []).map((r: any) => [r.name, r.remarks]));
            const merged = withTds.map(r => ({ ...r, remarks: oldRemarks.get(r.name) || '' }));
            setVerification(prev => ({ ...prev, cashCompliance: { ...prev.cashCompliance, partyLedgers: merged, scrutinyObservations: observations, tdsUnmatched } }));
            const abn = merged.filter(r => r.abnormal).length;
            const queryCount = merged.reduce((s, r) => s + (r.queries?.length || 0), 0);
            const queryParties = merged.filter(r => (r.queries?.length || 0) > 0).length;
            const unmatchedNote = tdsUnmatched.length > 0 ? ` · ${tdsUnmatched.length} TDS party not in creditors (${tdsUnmatched.slice(0, 3).join(', ')}${tdsUnmatched.length > 3 ? '…' : ''})` : '';
            toast.success(`Synced ${merged.length} debtor and creditor ledger(s)`, { id: toastId, description: `${abn} on the wrong side · ${queryCount} query(ies) on ${queryParties} part${queryParties === 1 ? 'y' : 'ies'} · TDS: ${tdsNote}${unmatchedNote}` });
        } catch (err) {
            toast.error('Tally debtors and creditors sync failed', { id: toastId, description: String(err) });
        } finally {
            setIsSyncingParties(false);
        }
    };

    // 3.12: one FY voucher scan plus the group map. Stored with the verification, so it survives a reload.
    const handleSyncExpensesFromTally = async () => {
        const toastId = 'monthly-expenses-sync';
        setIsSyncingExpenses(true);
        toast.loading('Reading direct and indirect expenses from Tally...', { id: toastId });
        try {
            const cfg = { host: 'localhost', port: tallyPort || 9000 };
            const { fromDate, fyEnd } = fyScanWindow(selectedFy);
            const [meta, scan] = await Promise.all([
                fetchTallyMetadata(cfg),
                fetchFinalisationDataFromTally(fromDate, fyEnd, cfg)
            ]);
            const analysis = buildExpenseAnalysis(scan.allVouchers, meta.ledgerParentMap, meta.groupParentMap);
            // 3.13 incomes come from the same vouchers too
            const income = buildIncomeAnalysis(scan.allVouchers, meta.ledgerParentMap, meta.groupParentMap);
            // Salary payments use the same vouchers, so no second Tally read
            const salary = buildSalaryScan(scan.allVouchers, meta.ledgerParentMap, meta.groupParentMap);
            if (analysis.ledgers.length === 0) {
                toast.warning('No ledgers under Direct or Indirect Expenses in Tally', { id: toastId });
            }
            setVerification(prev => ({ ...prev, cashCompliance: { ...prev.cashCompliance, expenseAnalysis: analysis, incomeAnalysis: income, salaryScan: salary } }));
            const high = analysis.issues.filter(i => i.severity === 'High').length;
            toast.success(`Synced ${analysis.ledgers.length} expense ledger(s)`, {
                id: toastId,
                description: `Direct ₹${Math.round(analysis.directTotal).toLocaleString('en-IN')} · Indirect ₹${Math.round(analysis.indirectTotal).toLocaleString('en-IN')} · ${analysis.issues.length} query(ies), ${high} high`
            });
        } catch (err) {
            toast.error('Tally expenses sync failed', { id: toastId, description: String(err) });
        } finally {
            setIsSyncingExpenses(false);
        }
    };

    // 3.4.3 TDS receivable: books from Tally (party-wise, FY), 26AS from an uploaded sheet
    // Step 1: list every ledger in Tally, for the TDS ledger dropdown
    const handleScanTdsLedgers = async () => {
        const toastId = 'monthly-tds-scan';
        setIsScanningTdsLedgers(true);
        toast.loading('Scanning ledgers from Tally...', { id: toastId });
        try {
            const meta = await fetchTallyMetadata({ host: 'localhost', port: tallyPort || 9000 });
            const names = suggestTdsLedgers(Array.from(meta.ledgerParentMap.keys()));
            setTdsLedgerOptions(names);
            toast.success(`${names.length} ledger(s) found`, { id: toastId, description: 'Pick the TDS receivable ledger' });
        } catch (err) {
            toast.error('Tally ledger scan failed', { id: toastId, description: String(err) });
        } finally {
            setIsScanningTdsLedgers(false);
        }
    };

    // Step 2: the picked ledger's FY entries, consolidated party-wise
    const handleSelectTdsLedger = async (ledgerName: string) => {
        const toastId = 'monthly-tds-sync';
        setIsSyncingTds(true);
        toast.loading(`Reading "${ledgerName}" from Tally...`, { id: toastId });
        try {
            const cfg = { host: 'localhost', port: tallyPort || 9000 };
            const { fromDate, fyEnd } = fyScanWindow(selectedFy);
            const [meta, scan] = await Promise.all([
                fetchTallyMetadata(cfg),
                fetchFinalisationDataFromTally(fromDate, fyEnd, cfg)
            ]);
            const books = buildTdsBooks(scan.allVouchers, ledgerName, meta.ledgerParentMap, meta.groupParentMap);
            setVerification(prev => ({
                ...prev,
                bankLoans: { ...prev.bankLoans, tdsRecon: { ...prev.bankLoans?.tdsRecon, books } }
            }));
            toast.success(`TDS per Tally (${ledgerName}): ₹${Math.round(books.total).toLocaleString('en-IN')}`, {
                id: toastId,
                description: `${Object.keys(books.byParty).length} party(ies) in books`
            });
        } catch (err) {
            toast.error('Tally TDS load failed', { id: toastId, description: String(err) });
        } finally {
            setIsSyncingTds(false);
        }
    };

    const handleUpload26AS = async (file: File) => {
        setIsUploadingTds(true);
        try {
            const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
            const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
            const as26 = parse26AS(rows);
            setVerification(prev => ({
                ...prev,
                bankLoans: {
                    ...prev.bankLoans,
                    tdsRecon: {
                        ...prev.bankLoans?.tdsRecon,
                        as26: { fileName: file.name, total: as26.total, byParty: as26.byParty, uploadedAt: Date.now() }
                    }
                }
            }));
            toast.success(`26AS read: ₹${Math.round(as26.total).toLocaleString('en-IN')}`, {
                description: `${Object.keys(as26.byParty).length} deductor(s) from ${file.name}`
            });
        } catch (err) {
            toast.error('Could not read the 26AS sheet', { description: err instanceof Error ? err.message : String(err) });
        } finally {
            setIsUploadingTds(false);
        }
    };

    // Remarks on expense and salary queries. Saved with the audit right away, so they survive a reload.
    const [remarkSaveTick, setRemarkSaveTick] = useState<number>(0);
    const handleSaveQueryRemark = (key: string, text: string) => {
        setVerification(prev => {
            const cleared = { ...(prev.cashCompliance?.queryCleared || {}) };
            // A cleared query needs a remark, so removing the remark un-clears it
            if (!text) delete cleared[key];
            return {
                ...prev,
                cashCompliance: {
                    ...prev.cashCompliance,
                    queryRemarks: { ...(prev.cashCompliance?.queryRemarks || {}), [key]: text },
                    queryCleared: cleared
                }
            };
        });
        setRemarkSaveTick(t => t + 1);
    };

    const handleToggleQueryCleared = (key: string, cleared: boolean) => {
        setVerification(prev => ({
            ...prev,
            cashCompliance: {
                ...prev.cashCompliance,
                queryCleared: { ...(prev.cashCompliance?.queryCleared || {}), [key]: cleared }
            }
        }));
        setRemarkSaveTick(t => t + 1);
    };

    // Open 3.12 / 3.13 queries become observations (this audit) and pending points (carried to later months).
    // One item per ledger, with a stable id, so a later sync updates the same item instead of adding a copy.
    const syncQueryFollowUps = async (summaries: QueryLedgerSummary[]) => {
        let failed = 0;
        for (const s of summaries) {
            const existing = observations.find(o => o.id === queryObservationId(auditHeader.id, s));
            if (!existing && s.openCount === 0) continue;
            const next = buildQueryObservation(s, { auditId: auditHeader.id, clientGstin: selectedClientGstin }, existing);
            if (existing && sameObservation(existing, next)) continue;
            try {
                await safeApiFetch(`/api/monthly-audits/${encodeURIComponent(auditHeader.id)}/observations`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        ...next,
                        obsId: next.id,
                        client_gstin: next.clientGstin,
                        section_key: next.sectionKey,
                        risk_category: next.riskCategory,
                        financial_exposure: next.financialExposure,
                        auditor_recommendation: next.auditorRecommendation,
                        management_response: next.managementResponse || ''
                    })
                });
                setObservations(prev => (existing ? prev.map(o => (o.id === next.id ? next : o)) : [next, ...prev]));
            } catch {
                failed++;
            }
        }
        for (const s of summaries) {
            if (s.openCount === 0) continue;
            // Already carried (in any month): leave it alone, so a cleared status is never reset
            if (pendingPoints.some(p => p.id === queryPendingPointId(selectedClientGstin, selectedFy, s))) continue;
            const item = buildQueryPendingPoint(s, { clientGstin: selectedClientGstin, clientName: activeClient.legalName, auditId: auditHeader.id, fy: selectedFy, month: selectedMonth });
            try {
                await safeApiFetch('/api/audit-pending-points', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        ...item,
                        client_gstin: item.clientGstin,
                        client_name: item.clientName,
                        origin_audit_id: item.originAuditId,
                        origin_fy: item.originFy,
                        origin_month: item.originMonth,
                        point_title: item.pointTitle,
                        point_description: item.pointDescription,
                        assigned_to: item.assignedTo,
                        target_date: item.targetDate,
                        resolution_remarks: ''
                    })
                });
                setPendingPoints(prev => [item, ...prev]);
            } catch {
                failed++;
            }
        }
        if (failed > 0) toast.warning(`${failed} query follow-up(s) could not be saved`);
    };

    // Re-run the sync when the query results or the ticks change. The first look only records a baseline,
    // so opening a saved audit does not re-write its observations.
    const followUpSigRef = useRef<string | null>(null);
    const queryCc = verification?.cashCompliance;
    useEffect(() => {
        if (!auditHeader?.id || !queryCc) return;
        const cleared = queryCc.queryCleared || {};
        const summaries = [
            ...summarizeQueryLedgers(queryCc.expenseAnalysis, 'expense', cleared, 'expenses', '3.12 Expenses'),
            ...summarizeQueryLedgers(queryCc.incomeAnalysis, 'income', cleared, 'incomes', '3.13 Incomes')
        ];
        const sig = summaries.map(s => `${s.prefix}|${s.ledger}|${s.openCount}|${Math.round(s.openAmount)}`).join(';');
        if (followUpSigRef.current === null) {
            followUpSigRef.current = sig;
            return;
        }
        if (sig === followUpSigRef.current) return;
        followUpSigRef.current = sig;
        const locked = auditHeader.auditStatus === 'APPROVED' || auditHeader.auditStatus === 'RELEASED';
        if (!locked) setTimeout(() => { void syncQueryFollowUps(summaries); }, 800);
    }, [queryCc?.expenseAnalysis, queryCc?.incomeAnalysis, queryCc?.queryCleared, auditHeader?.id]);

    const handleUpdatePartyRemark = (name: string, remarks: string) => {
        setVerification(prev => ({
            ...prev,
            cashCompliance: {
                ...prev.cashCompliance,
                partyLedgers: (prev.cashCompliance?.partyLedgers || []).map(r => (r.name === name ? { ...r, remarks } : r))
            }
        }));
    };

    // ─── Fetch Monthly Audit & Pending Points ──────────────────────────────────
    const loadAudit = useCallback(async () => {
        if (!selectedClientGstin) return;
        setIsLoadingAudit(true);
        try {
            // 1. Fetch Month Audit Header
            const auditRes = await safeApiFetch(`/api/monthly-audits?client_gstin=${encodeURIComponent(selectedClientGstin)}&fy=${encodeURIComponent(selectedFy)}&month=${encodeURIComponent(selectedMonth)}`);
            if (auditRes.ok) {
                const auditsData = await auditRes.json();
                const audits = Array.isArray(auditsData) ? auditsData : (auditsData?.audits || []);
                if (Array.isArray(audits) && audits.length > 0) {
                    const found = audits[0];
                    let parsedTeam: any[] = [
                        { id: '1', name: 'CA Senior Partner', role: 'Engagement Partner', assignedAreas: 'Overall Sign-Off' },
                        { id: '2', name: 'Article Assistant', role: 'Lead Article Assistant', assignedAreas: 'Vouching & Reconciliation' }
                    ];
                    if (found.team_members) {
                        try {
                            const raw = typeof found.team_members === 'string' ? JSON.parse(found.team_members) : found.team_members;
                            if (Array.isArray(raw) && raw.length > 0) {
                                parsedTeam = raw.map((m: any, idx: number) => {
                                    if (typeof m === 'string') {
                                        return { id: `tm_${idx}`, name: m, role: 'Lead Article Assistant', assignedAreas: 'Vouching & Reconciliation' };
                                    }
                                    return {
                                        id: m.id || `tm_${idx}`,
                                        name: m.name || '',
                                        role: m.role || 'Audit Assistant',
                                        assignedAreas: m.assignedAreas || ''
                                    };
                                });
                            }
                        } catch {
                            parsedTeam = [{ id: '1', name: String(found.team_members), role: 'Audit Assistant', assignedAreas: 'Vouching' }];
                        }
                    }

                    let parsedMeta: any = {};
                    if (found.metadata) {
                        try {
                            parsedMeta = typeof found.metadata === 'string' ? JSON.parse(found.metadata) : found.metadata;
                        } catch {}
                    }

                    setAuditHeader({
                        id: found.id,
                        clientGstin: found.client_gstin,
                        clientName: found.client_name,
                        fy: found.fy,
                        month: found.month,
                        periodMode: parsedMeta.periodMode || (found.period_mode as any) || 'single',
                        selectedMonths: parsedMeta.selectedMonths || (found.selected_months as any) || [found.month || selectedMonth],
                        auditorName: found.auditor_name || parsedMeta.auditorName || '',
                        firmName: parsedMeta.firmName || found.firm_name || configuredFirmName || '',
                        firmRegistrationNo: parsedMeta.firmRegistrationNo || found.firm_registration_no || '',
                        membershipNo: parsedMeta.membershipNo || found.membership_no || '',
                        engagementRef: parsedMeta.engagementRef || found.engagement_ref || '',
                        auditStartDate: found.audit_start_date || '',
                        auditEndDate: found.audit_end_date || '',
                        teamMembers: parsedTeam,
                        auditType: found.audit_type || 'Monthly Statutory Audit',
                        turnoverIncGst: found.turnover_inc_gst || 0,
                        turnoverBooks: found.turnover_books || 0,
                        turnoverGst: found.turnover_gst || 0,
                        turnoverVariance: found.turnover_variance || 0,
                        status: found.status || 'Draft',
                        auditStatus: found.audit_status || 'DRAFT',
                        preparedBy: found.prepared_by || getLoggedInUserTitle() || '',
                        preparedAt: found.prepared_at,
                        reviewedBy: found.reviewed_by || '',
                        reviewedAt: found.reviewed_at,
                        seniorReviewNotes: found.senior_review_notes || '',
                        releasedBy: found.released_by || '',
                        releasedAt: found.released_at,
                        releaseChannel: found.release_channel || '',
                        juniorSectionNotes: parsedMeta.juniorSectionNotes || {},
                        partnerReleaseNote: parsedMeta.partnerReleaseNote || '',
                        metadata: parsedMeta,
                        createdAt: found.created_at,
                        updatedAt: found.updated_at
                    });

                    if (found.reviewed_by && found.reviewed_by.trim()) {
                        setSelectedSenior(found.reviewed_by.trim());
                    }

                    if (parsedMeta?.profitability) {
                        setProfitability(parsedMeta.profitability);
                    }

                    if (found.vouching_registers) {
                        try {
                            const parsedReg = typeof found.vouching_registers === 'string' ? JSON.parse(found.vouching_registers) : found.vouching_registers;
                            if (Array.isArray(parsedReg) && parsedReg.length > 0) {
                                setRegisters(parsedReg);
                            }
                        } catch {}
                    }

                    // Fetch detail sub-records
                    const detRes = await safeApiFetch(`/api/monthly-audits/${encodeURIComponent(found.id)}`);
                    if (detRes.ok) {
                        const det = await detRes.json();
                        if (det.checklists && det.checklists.length > 0) {
                            setChecklists(det.checklists.map((c: any) => ({
                                id: c.id,
                                sectionKey: c.section_key,
                                itemKey: c.item_key,
                                itemTitle: c.item_title,
                                status: c.status,
                                sampleChecked: c.sample_checked,
                                remarks: c.remarks || '',
                                amountInvolved: c.amount_involved || 0
                            })));
                        }
                        if (det.observations) {
                            setObservations(det.observations.map((o: any) => ({
                                id: o.id,
                                auditId: o.audit_id,
                                clientGstin: o.client_gstin,
                                sectionKey: o.section_key,
                                title: o.title,
                                description: o.description,
                                severity: o.severity,
                                riskCategory: o.risk_category || 'General',
                                financialExposure: o.financial_exposure || 0,
                                voucherRef: o.voucher_ref,
                                auditorRecommendation: o.auditor_recommendation,
                                managementResponse: o.management_response,
                                status: o.status,
                                createdAt: o.created_at,
                                updatedAt: o.updated_at
                            })));
                        }
                        if (det.voucherSamples && Array.isArray(det.voucherSamples)) {
                            setVoucherSamples(det.voucherSamples.map((s: any) => ({
                                id: s.id,
                                auditId: s.audit_id || s.auditId,
                                registerKey: s.register_key || s.registerKey,
                                registerName: s.register_name || s.registerName || s.register_key || 'Register',
                                voucherId: s.voucher_id || s.voucherId,
                                voucherType: s.voucher_type || s.voucherType,
                                voucherNumber: s.voucher_number || s.voucherNumber,
                                date: s.date,
                                partyName: s.party_name || s.partyName,
                                amount: Number(s.amount) || 0,
                                samplingRule: s.sampling_rule || s.samplingRule,
                                stratum: s.stratum,
                                status: s.status || 'Pending',
                                auditorRemarks: s.auditor_remarks || s.auditorRemarks || '',
                                supportingDocRef: s.supporting_doc_ref || s.supportingDocRef || '',
                                verifiedBy: s.verified_by || s.verifiedBy,
                                verifiedAt: s.verified_at || s.verifiedAt,
                                createdAt: s.created_at || s.createdAt,
                                updatedAt: s.updated_at || s.updatedAt
                            })));
                        }
                        if (det.verificationData) {
                            const vd = det.verificationData;
                            const safeParse = (val: any, fallback: any) => {
                                if (!val) return fallback;
                                try {
                                    return typeof val === 'string' ? JSON.parse(val) : val;
                                } catch {
                                    return fallback;
                                }
                            };
                            setVerification(prev => {
                                const parsedSales = safeParse(vd.sales_reco_data, prev.sales);
                                const parsedPurchase = safeParse(vd.purchase_reco_data, prev.purchase);
                                return {
                                    ...prev,
                                    sales: {
                                        ...prev.sales,
                                        ...parsedSales,
                                        monthlyMatrix: parsedSales?.monthlyMatrix && Array.isArray(parsedSales.monthlyMatrix) && parsedSales.monthlyMatrix.length === 12
                                            ? parsedSales.monthlyMatrix
                                            : (prev.sales?.monthlyMatrix || createInitialSales3WayMatrix()),
                                        excelAttachment: parsedSales?.excelAttachment || prev.sales?.excelAttachment
                                    },
                                    purchase: {
                                        ...prev.purchase,
                                        ...parsedPurchase,
                                        monthlyMatrix: parsedPurchase?.monthlyMatrix && Array.isArray(parsedPurchase.monthlyMatrix) && parsedPurchase.monthlyMatrix.length === 12
                                            ? parsedPurchase.monthlyMatrix
                                            : (prev.purchase?.monthlyMatrix || createInitialPurchase3WayMatrix()),
                                        excelAttachment: parsedPurchase?.excelAttachment || prev.purchase?.excelAttachment
                                    },
                                    journal: (() => {
                                        const parsedJournal = safeParse(vd.journal_reco_data, prev.journal);
                                        return {
                                            ...prev.journal,
                                            ...parsedJournal,
                                            excelAttachment: parsedJournal?.excelAttachment || prev.journal?.excelAttachment
                                        };
                                    })(),
                                    bankLoans: (() => {
                                        const parsedBank = safeParse(vd.bank_loan_data, prev.bankLoans);
                                        return {
                                            ...prev.bankLoans,
                                            ...parsedBank,
                                            facilities: parsedBank?.facilities && Array.isArray(parsedBank.facilities) && parsedBank.facilities.length > 0
                                                ? parsedBank.facilities
                                                : (prev.bankLoans?.facilities?.length ? prev.bankLoans.facilities : createInitialBankFacilities())
                                        };
                                    })(),
                                    rocLoans: (() => {
                                        const parsedRoc = safeParse(vd.roc_loan_data, prev.rocLoans);
                                        return {
                                            ...prev.rocLoans,
                                            ...parsedRoc,
                                            loans: parsedRoc?.loans && Array.isArray(parsedRoc.loans) && parsedRoc.loans.length > 0
                                                ? parsedRoc.loans
                                                : (prev.rocLoans?.loans?.length ? prev.rocLoans.loans : createInitialRocLoanCharges())
                                        };
                                    })(),
                                    cashCompliance: { ...prev.cashCompliance, ...safeParse(vd.cash_compliance_data, prev.cashCompliance) },
                                    labor: { ...prev.labor, ...safeParse(vd.statutory_compliance_data, prev.labor) }
                                };
                            });
                        }
                    }
                } else {
                    const fresh = initializeMonthlyAudit(selectedClientGstin, activeClient.legalName, selectedFy, selectedMonth);
                    const userTitle = getLoggedInUserTitle();
                    if (userTitle) fresh.preparedBy = userTitle;
                    if (configuredFirmName) fresh.firmName = configuredFirmName;
                    setAuditHeader(fresh);
                    setProfitability(createEmptyProfitabilityStatement(activeClient.legalName, '', '', `${selectedMonth} ${selectedFy}`));
                }
            }

            // 2. Fetch Cross-Month Pending Points
            const pendingRes = await safeApiFetch(`/api/audit-pending-points?client_gstin=${encodeURIComponent(selectedClientGstin)}`);
            if (pendingRes.ok) {
                const pointsData = await pendingRes.json();
                const points = Array.isArray(pointsData) ? pointsData : (pointsData?.points || []);
                if (Array.isArray(points)) {
                    setPendingPoints(points.map((p: any) => ({
                        id: p.id,
                        clientGstin: p.client_gstin,
                        clientName: p.client_name,
                        originAuditId: p.origin_audit_id,
                        originFy: p.origin_fy,
                        originMonth: p.origin_month,
                        pointTitle: p.point_title,
                        pointDescription: p.point_description,
                        category: p.category,
                        severity: p.severity,
                        status: p.status,
                        assignedTo: p.assigned_to,
                        targetDate: p.target_date,
                        resolutionRemarks: p.resolution_remarks,
                        resolvedInMonth: p.resolved_in_month,
                        verifiedBy: p.verified_by,
                        createdAt: p.created_at,
                        clearedAt: p.cleared_at,
                        updatedAt: p.updated_at
                    })));
                }
            }

            // 3. Fetch 12-Month overview statuses
            const allAuditsRes = await safeApiFetch(`/api/monthly-audits?client_gstin=${encodeURIComponent(selectedClientGstin)}&fy=${encodeURIComponent(selectedFy)}`);
            if (allAuditsRes.ok) {
                const allData = await allAuditsRes.json();
                const allList = Array.isArray(allData) ? allData : (allData?.audits || []);
                const statusMap: Record<string, string> = {};
                if (Array.isArray(allList)) {
                    allList.forEach((a: any) => {
                        if (a.month) {
                            statusMap[a.month] = a.audit_status || 'DRAFT';
                        }
                    });
                }
                setMonthStatuses(statusMap);
            }
        } catch (err) {
            console.error('[MonthlyAuditSuite] Error loading audit data:', err);
        } finally {
            setIsLoadingAudit(false);
            // Next commit (with the loaded state) becomes the unsaved-changes baseline
            captureBaselineRef.current = true;
        }
    }, [selectedClientGstin, selectedFy, selectedMonth, activeClient.legalName]);

    useEffect(() => {
        loadAudit();
    }, [loadAudit]);

    // ─── Firebase Real-Time Remote Sync ───────────────────────────────────────
    useEffect(() => {
        if (!selectedClientGstin || !selectedFy || !selectedMonth) return;

        setIsCloudLive(true);
        const unsubscribe = subscribeToCloudAudit(
            selectedClientGstin,
            selectedFy,
            selectedMonth,
            (cloudData) => {
                if (cloudData) {
                    setCloudAuditRecord(cloudData);
                    setAuditHeader(prev => {
                        let hasChange = false;
                        const next = { ...prev };
                        if (cloudData.auditStatus && cloudData.auditStatus !== prev.auditStatus) {
                            next.auditStatus = cloudData.auditStatus;
                            hasChange = true;
                            toast.info(`⚡ Firebase Cloud Update: Status is now "${cloudData.auditStatus}"`, {
                                description: cloudData.reviewedBy ? `Assigned to / Signed by: ${cloudData.reviewedBy}` : undefined
                            });
                        }
                        if (cloudData.reviewedBy && cloudData.reviewedBy !== prev.reviewedBy) {
                            next.reviewedBy = cloudData.reviewedBy;
                            setSelectedSenior(cloudData.reviewedBy);
                            hasChange = true;
                        }
                        if (cloudData.submissionNotes && cloudData.submissionNotes !== prev.generalSummary) {
                            next.generalSummary = cloudData.submissionNotes;
                            hasChange = true;
                        }
                        if (cloudData.seniorReviewNotes && cloudData.seniorReviewNotes !== prev.seniorReviewNotes) {
                            next.seniorReviewNotes = cloudData.seniorReviewNotes;
                            hasChange = true;
                        }
                        return hasChange ? next : prev;
                    });
                }
            },
            (err) => {
                console.warn('[Firebase Sync] Realtime listener error:', err);
                setIsCloudLive(false);
            }
        );

        return () => {
            if (unsubscribe) unsubscribe();
        };
    }, [selectedClientGstin, selectedFy, selectedMonth]);

    // ─── Engagement Team & Period Mode Handlers ────────────────────────────────
    const normalizedTeamMembers: AuditTeamMember[] = useMemo(() => {
        if (!auditHeader.teamMembers || !Array.isArray(auditHeader.teamMembers)) return [];
        return auditHeader.teamMembers.map((m, idx) => {
            if (typeof m === 'string') {
                return { id: `tm_${idx}`, name: m, role: 'Lead Article Assistant', assignedAreas: 'Vouching & Reconciliation' };
            }
            return {
                id: m.id || `tm_${idx}`,
                name: m.name || '',
                role: m.role || 'Audit Assistant',
                assignedAreas: m.assignedAreas || ''
            };
        });
    }, [auditHeader.teamMembers]);

    const handleAddTeamMember = () => {
        const newMember: AuditTeamMember = {
            id: `tm_${Date.now()}`,
            name: '',
            role: 'Audit Assistant',
            assignedAreas: 'Vouching & Core Verification'
        };
        setAuditHeader(prev => ({
            ...prev,
            teamMembers: [...(prev.teamMembers || []), newMember]
        }));
    };

    const handleUpdateTeamMember = (index: number, field: keyof AuditTeamMember, value: string) => {
        setAuditHeader(prev => {
            const list = [...(prev.teamMembers || [])].map((m, idx) => {
                if (typeof m === 'string') {
                    return { id: `tm_${idx}`, name: m, role: 'Lead Article Assistant', assignedAreas: 'Vouching' };
                }
                return { ...m };
            });
            if (list[index]) {
                list[index] = { ...list[index], [field]: value };
            }
            return { ...prev, teamMembers: list };
        });
    };

    const handleRemoveTeamMember = (index: number) => {
        if ((auditHeader.teamMembers?.length || 0) <= 1) {
            toast.warning('Audit engagement requires at least one team member');
            return;
        }
        setAuditHeader(prev => {
            const list = [...(prev.teamMembers || [])];
            list.splice(index, 1);
            return { ...prev, teamMembers: list };
        });
    };

    const handleToggleMonthInMultiMode = (month: string) => {
        const currentSelected = auditHeader.selectedMonths && auditHeader.selectedMonths.length > 0
            ? [...auditHeader.selectedMonths]
            : [selectedMonth];

        let updated: string[];
        if (currentSelected.includes(month)) {
            if (currentSelected.length === 1) {
                toast.warning('At least one month must remain in the audit scope');
                return;
            }
            updated = currentSelected.filter(m => m !== month);
        } else {
            updated = MONTHS.filter(m => currentSelected.includes(m) || m === month);
        }

        setAuditHeader(prev => ({
            ...prev,
            periodMode: 'multiple',
            selectedMonths: updated
        }));
    };

    const handleApplyPreset = (presetMonths: string[], label: string) => {
        setAuditHeader(prev => ({
            ...prev,
            periodMode: 'multiple',
            selectedMonths: [...presetMonths]
        }));
        toast.info(`Period scope set to ${label} (${presetMonths.length} months)`);
    };

    // ─── Profitability Status (Schedule III P&L) Handlers ──────────────────────
    const handleLoadProfitabilityFromFile = useCallback(async (customPath?: string) => {
        const target = customPath || profitabilityFilePath;
        if (!target) {
            toast.error('Please specify an Excel file path for the Profit & Loss statement');
            return;
        }
        setLoadingProfitability(true);
        try {
            const resp = await safeApiFetch(`/api/monthly-audits/profitability/from-file?filePath=${encodeURIComponent(target)}`);
            const data = await resp.json();
            if (data.success && data.statement) {
                setProfitability(data.statement);
                toast.success(
                    data.fromDefault
                        ? 'Loaded default Profitability Statement'
                        : `Loaded Profitability Statement from ${target}`
                );
            } else {
                toast.error(data.error || 'Failed to read profitability from file');
            }
        } catch (err: any) {
            toast.error(`Error loading profitability from file: ${err.message}`);
        } finally {
            setLoadingProfitability(false);
        }
    }, [profitabilityFilePath]);

    const handleUpdateProfitabilityItem = (field: keyof ProfitabilityStatement, val: any) => {
        setProfitability(prev => {
            const numFields: (keyof ProfitabilityStatement)[] = [
                'revenueFromOperations',
                'otherIncome',
                'costOfMaterialsConsumed',
                'changeInInventories',
                'employeeBenefitExpenses',
                'financeCosts',
                'depreciationAmortization',
                'otherExpenses'
            ];
            const updated = {
                ...prev,
                [field]: numFields.includes(field) ? (val === '' ? 0 : Number(val) || 0) : val
            };
            return calculateProfitability(updated);
        });
    };

    const handleUpdateProfitabilityRemark = (key: string, val: string) => {
        setProfitability(prev => ({
            ...prev,
            remarks: {
                ...(prev.remarks || {}),
                [key]: val
            }
        }));
    };

    const handleResetProfitability = () => {
        setProfitability(
            createEmptyProfitabilityStatement(
                activeClient.legalName,
                auditHeader.metadata?.cin || 'U45309PN2017PTC173221',
                '',
                `${selectedMonth} ${selectedFy}`
            )
        );
        toast.info('Statement reset to blank Schedule III template. Ready for junior manual entry.');
    };

    // ─── 3.1 Sales Register vs GSTR-1 vs GSTR-3B 12-Month Matrix Handlers ──────
    const handleUpdateSalesMatrixCell = (
        monthIndex: number,
        section: 'books' | 'gstr1' | 'gstr3b',
        field: keyof MonthlyTaxBreakdown,
        rawValue: string | number
    ) => {
        const val = rawValue === '' ? 0 : Number(rawValue) || 0;
        setVerification(prev => {
            const matrix = prev.sales?.monthlyMatrix && prev.sales.monthlyMatrix.length === 12
                ? [...prev.sales.monthlyMatrix]
                : createInitialSales3WayMatrix();

            const months = [
                'April', 'May', 'June', 'July', 'August', 'September',
                'October', 'November', 'December', 'January', 'February', 'March'
            ];

            const current = matrix[monthIndex] || {
                month: months[monthIndex],
                books: { taxable: 0, cgst: 0, sgst: 0, igst: 0, nilRated: 0, export: 0 },
                gstr1: { taxable: 0, cgst: 0, sgst: 0, igst: 0, nilRated: 0, export: 0 },
                gstr3b: { taxable: 0, cgst: 0, sgst: 0, igst: 0, nilRated: 0, export: 0 }
            };

            const updatedRow: MonthSales3WayRow = {
                ...current,
                [section]: {
                    ...current[section],
                    [field]: val
                }
            };
            matrix[monthIndex] = updatedRow;

            // Recalculate full FY totals from matrix
            let totalBooksTaxable = 0;
            let totalBooksTax = 0;
            let totalR1Taxable = 0;
            let totalR1Tax = 0;
            let total3bTaxable = 0;
            let total3bTax = 0;

            matrix.forEach(row => {
                totalBooksTaxable += row.books?.taxable || 0;
                totalBooksTax += (row.books?.cgst || 0) + (row.books?.sgst || 0) + (row.books?.igst || 0);

                totalR1Taxable += row.gstr1?.taxable || 0;
                totalR1Tax += (row.gstr1?.cgst || 0) + (row.gstr1?.sgst || 0) + (row.gstr1?.igst || 0);

                total3bTaxable += row.gstr3b?.taxable || 0;
                total3bTax += (row.gstr3b?.cgst || 0) + (row.gstr3b?.sgst || 0) + (row.gstr3b?.igst || 0);
            });

            const turnoverDiff = Math.abs(totalBooksTaxable - totalR1Taxable);
            const taxDiff = Math.abs(totalR1Tax - total3bTax);
            const taxThresholdPct = total3bTax > 0 ? (taxDiff / total3bTax) * 100 : 0;
            const isDrc01b = (totalR1Tax > total3bTax) && (taxDiff > 25000 || taxThresholdPct > 20);

            return {
                ...prev,
                sales: {
                    ...prev.sales,
                    monthlyMatrix: matrix,
                    booksTurnover: totalBooksTaxable > 0 ? totalBooksTaxable : prev.sales.booksTurnover,
                    r1Turnover: totalR1Taxable > 0 ? totalR1Taxable : prev.sales.r1Turnover,
                    gstr3bTurnover: total3bTaxable > 0 ? total3bTaxable : prev.sales.gstr3bTurnover,
                    turnoverDifference: totalBooksTaxable > 0 || totalR1Taxable > 0 ? turnoverDiff : prev.sales.turnoverDifference,
                    taxBooks: totalBooksTax > 0 ? totalBooksTax : prev.sales.taxBooks,
                    taxR1: totalR1Tax > 0 ? totalR1Tax : prev.sales.taxR1,
                    tax3b: total3bTax > 0 ? total3bTax : prev.sales.tax3b,
                    taxDifference: totalR1Tax > 0 || total3bTax > 0 ? taxDiff : prev.sales.taxDifference,
                    isDrc01bTriggered: isDrc01b,
                    drc01bReason: isDrc01b
                        ? `GSTR-1 tax exceeds GSTR-3B by ₹${taxDiff.toLocaleString('en-IN')} (${taxThresholdPct.toFixed(1)}%). Statutory DRC-01B scrutiny notice risk.`
                        : undefined,
                    eInvoicingApplicable: (totalBooksTaxable > 0 ? totalBooksTaxable : prev.sales.booksTurnover) > 50000000,
                    taxAuditApplicable: (totalBooksTaxable > 0 ? totalBooksTaxable : prev.sales.booksTurnover) > 100000000
                }
            };
        });
    };

    const handleSeedActiveMonthIntoSalesMatrix = () => {
        const months = [
            'April', 'May', 'June', 'July', 'August', 'September',
            'October', 'November', 'December', 'January', 'February', 'March'
        ];
        const monthIndex = months.findIndex(m => m.toLowerCase() === selectedMonth.toLowerCase());
        if (monthIndex < 0) {
            toast.warning(`Month "${selectedMonth}" not found in FY calendar`);
            return;
        }

        setVerification(prev => {
            const matrix = prev.sales?.monthlyMatrix && prev.sales.monthlyMatrix.length === 12
                ? [...prev.sales.monthlyMatrix]
                : createInitialSales3WayMatrix();

            const current = matrix[monthIndex] || {
                month: months[monthIndex],
                books: { taxable: 0, cgst: 0, sgst: 0, igst: 0, nilRated: 0, export: 0 },
                gstr1: { taxable: 0, cgst: 0, sgst: 0, igst: 0, nilRated: 0, export: 0 },
                gstr3b: { taxable: 0, cgst: 0, sgst: 0, igst: 0, nilRated: 0, export: 0 }
            };

            const booksTax = prev.sales.taxBooks || Math.round(prev.sales.booksTurnover * 0.18);
            const r1Tax = prev.sales.taxR1 || Math.round(prev.sales.r1Turnover * 0.18);
            const tax3b = prev.sales.tax3b || Math.round(prev.sales.gstr3bTurnover * 0.18);

            matrix[monthIndex] = {
                ...current,
                books: {
                    ...current.books,
                    taxable: prev.sales.booksTurnover || current.books.taxable,
                    cgst: current.books.cgst || Math.round(booksTax / 2),
                    sgst: current.books.sgst || Math.round(booksTax / 2)
                },
                gstr1: {
                    ...current.gstr1,
                    taxable: prev.sales.r1Turnover || current.gstr1.taxable,
                    cgst: current.gstr1.cgst || Math.round(r1Tax / 2),
                    sgst: current.gstr1.sgst || Math.round(r1Tax / 2)
                },
                gstr3b: {
                    ...current.gstr3b,
                    taxable: prev.sales.gstr3bTurnover || current.gstr3b.taxable,
                    cgst: current.gstr3b.cgst || Math.round(tax3b / 2),
                    sgst: current.gstr3b.sgst || Math.round(tax3b / 2)
                }
            };

            toast.success(`Populated ${selectedMonth} values from active audit summary into 3-way matrix!`);
            return {
                ...prev,
                sales: {
                    ...prev.sales,
                    monthlyMatrix: matrix
                }
            };
        });
    };

    const handleResetSalesMatrix = () => {
        setVerification(prev => ({
            ...prev,
            sales: {
                ...prev.sales,
                monthlyMatrix: createInitialSales3WayMatrix()
            }
        }));
        toast.info('Sales Register vs GSTR-1 vs GSTR-3B matrix cleared. Ready for junior manual entry.');
    };

    const handleUpdateSalesRemarks = (remarks: string) => {
        setVerification(prev => ({
            ...prev,
            sales: {
                ...prev.sales,
                remarks
            }
        }));
    };

    // ─── Sales Excel Working Paper Attachment Handlers ────────────────────────
    const handleSalesFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (evt) => {
            try {
                const arrayBuffer = evt.target?.result as ArrayBuffer;
                let sheetNames: string[] = [];
                try {
                    const wb = XLSX.read(arrayBuffer, { type: 'array' });
                    sheetNames = wb.SheetNames || [];
                } catch (parseErr) {
                    console.warn('[MonthlyAuditSuite] Could not read sheet names from uploaded file:', parseErr);
                }

                const uint8 = new Uint8Array(arrayBuffer);
                let binary = '';
                const len = uint8.byteLength;
                const chunkSize = 0x8000;
                for (let i = 0; i < len; i += chunkSize) {
                    binary += String.fromCharCode.apply(null, uint8.subarray(i, i + chunkSize) as any);
                }
                const base64Data = `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${btoa(binary)}`;

                const attachment: AuditExcelAttachment = {
                    fileName: file.name,
                    fileSize: file.size,
                    uploadedAt: new Date().toLocaleString('en-IN'),
                    uploadedBy: auditHeader.preparedBy || 'Junior Auditor',
                    fileData: base64Data,
                    sheetNames
                };

                setVerification(prev => ({
                    ...prev,
                    sales: {
                        ...prev.sales,
                        excelAttachment: attachment
                    }
                }));

                toast.success(`Sales Excel working sheet "${file.name}" attached successfully!`);
            } catch (err: any) {
                toast.error(`Failed to process Excel attachment: ${err.message}`);
            }
        };
        reader.readAsArrayBuffer(file);
    };

    const handleLinkSalesLocalPath = () => {
        if (!salesLocalPathInput.trim()) {
            toast.warning('Please enter a valid file path (e.g. E:\\Sales_Register.xlsx)');
            return;
        }
        const cleaned = salesLocalPathInput.trim();
        const fileName = cleaned.split(/[\/\\]/).pop() || cleaned;

        const attachment: AuditExcelAttachment = {
            fileName,
            filePath: cleaned,
            uploadedAt: new Date().toLocaleString('en-IN'),
            uploadedBy: auditHeader.preparedBy || 'Junior Auditor'
        };

        setVerification(prev => ({
            ...prev,
            sales: {
                ...prev.sales,
                excelAttachment: attachment
            }
        }));

        setSalesLocalPathInput('');
        toast.success(`Linked Sales Excel working path: ${fileName}`);
    };

    const handleRemoveSalesAttachment = () => {
        setVerification(prev => ({
            ...prev,
            sales: {
                ...prev.sales,
                excelAttachment: undefined
            }
        }));
        if (salesFileInputRef.current) {
            salesFileInputRef.current.value = '';
        }
        toast.info('Sales Excel attachment removed');
    };

    const handleDownloadSalesAttachment = () => {
        const att = verification?.sales?.excelAttachment;
        if (!att) return;

        if (att.fileData) {
            const a = document.createElement('a');
            a.href = att.fileData;
            a.download = att.fileName;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            toast.success(`Downloaded "${att.fileName}"`);
        } else if (att.filePath) {
            toast.info(`Working file is linked to local disk: ${att.filePath}`);
        }
    };

    const matrixData = useMemo(() => {
        const list = verification?.sales?.monthlyMatrix && verification.sales.monthlyMatrix.length === 12
            ? verification.sales.monthlyMatrix
            : createInitialSales3WayMatrix();
        return list;
    }, [verification?.sales?.monthlyMatrix]);

    const matrixTotals = useMemo(() => {
        const list = verification?.sales?.monthlyMatrix && verification.sales.monthlyMatrix.length === 12
            ? verification.sales.monthlyMatrix
            : createInitialSales3WayMatrix();

        const totals = {
            books: { taxable: 0, cgst: 0, sgst: 0, igst: 0, nilRated: 0, export: 0, totalTax: 0 },
            gstr1: { taxable: 0, cgst: 0, sgst: 0, igst: 0, nilRated: 0, export: 0, totalTax: 0 },
            diffR1: { taxable: 0, cgst: 0, sgst: 0, igst: 0, nilRated: 0, export: 0, totalTax: 0 },
            gstr3b: { taxable: 0, cgst: 0, sgst: 0, igst: 0, nilRated: 0, export: 0, totalTax: 0 },
            diff3b: { taxable: 0, cgst: 0, sgst: 0, igst: 0, nilRated: 0, export: 0, totalTax: 0 },
            diffDrc: { taxable: 0, cgst: 0, sgst: 0, igst: 0, nilRated: 0, export: 0, totalTax: 0 }
        };

        list.forEach(row => {
            // Books
            totals.books.taxable += row.books?.taxable || 0;
            totals.books.cgst += row.books?.cgst || 0;
            totals.books.sgst += row.books?.sgst || 0;
            totals.books.igst += row.books?.igst || 0;
            totals.books.nilRated += row.books?.nilRated || 0;
            totals.books.export += row.books?.export || 0;
            totals.books.totalTax += (row.books?.cgst || 0) + (row.books?.sgst || 0) + (row.books?.igst || 0);

            // GSTR-1
            totals.gstr1.taxable += row.gstr1?.taxable || 0;
            totals.gstr1.cgst += row.gstr1?.cgst || 0;
            totals.gstr1.sgst += row.gstr1?.sgst || 0;
            totals.gstr1.igst += row.gstr1?.igst || 0;
            totals.gstr1.nilRated += row.gstr1?.nilRated || 0;
            totals.gstr1.export += row.gstr1?.export || 0;
            totals.gstr1.totalTax += (row.gstr1?.cgst || 0) + (row.gstr1?.sgst || 0) + (row.gstr1?.igst || 0);

            // Diff R1 (Books - GSTR-1)
            totals.diffR1.taxable += (row.books?.taxable || 0) - (row.gstr1?.taxable || 0);
            totals.diffR1.cgst += (row.books?.cgst || 0) - (row.gstr1?.cgst || 0);
            totals.diffR1.sgst += (row.books?.sgst || 0) - (row.gstr1?.sgst || 0);
            totals.diffR1.igst += (row.books?.igst || 0) - (row.gstr1?.igst || 0);
            totals.diffR1.nilRated += (row.books?.nilRated || 0) - (row.gstr1?.nilRated || 0);
            totals.diffR1.export += (row.books?.export || 0) - (row.gstr1?.export || 0);
            totals.diffR1.totalTax += ((row.books?.cgst || 0) + (row.books?.sgst || 0) + (row.books?.igst || 0)) -
                ((row.gstr1?.cgst || 0) + (row.gstr1?.sgst || 0) + (row.gstr1?.igst || 0));

            // GSTR-3B
            totals.gstr3b.taxable += row.gstr3b?.taxable || 0;
            totals.gstr3b.cgst += row.gstr3b?.cgst || 0;
            totals.gstr3b.sgst += row.gstr3b?.sgst || 0;
            totals.gstr3b.igst += row.gstr3b?.igst || 0;
            totals.gstr3b.nilRated += row.gstr3b?.nilRated || 0;
            totals.gstr3b.export += row.gstr3b?.export || 0;
            totals.gstr3b.totalTax += (row.gstr3b?.cgst || 0) + (row.gstr3b?.sgst || 0) + (row.gstr3b?.igst || 0);

            // Diff 3B (Books - GSTR-3B)
            totals.diff3b.taxable += (row.books?.taxable || 0) - (row.gstr3b?.taxable || 0);
            totals.diff3b.cgst += (row.books?.cgst || 0) - (row.gstr3b?.cgst || 0);
            totals.diff3b.sgst += (row.books?.sgst || 0) - (row.gstr3b?.sgst || 0);
            totals.diff3b.igst += (row.books?.igst || 0) - (row.gstr3b?.igst || 0);
            totals.diff3b.nilRated += (row.books?.nilRated || 0) - (row.gstr3b?.nilRated || 0);
            totals.diff3b.export += (row.books?.export || 0) - (row.gstr3b?.export || 0);
            totals.diff3b.totalTax += ((row.books?.cgst || 0) + (row.books?.sgst || 0) + (row.books?.igst || 0)) -
                ((row.gstr3b?.cgst || 0) + (row.gstr3b?.sgst || 0) + (row.gstr3b?.igst || 0));

            // Diff DRC (GSTR-1 - GSTR-3B)
            totals.diffDrc.taxable += (row.gstr1?.taxable || 0) - (row.gstr3b?.taxable || 0);
            totals.diffDrc.cgst += (row.gstr1?.cgst || 0) - (row.gstr3b?.cgst || 0);
            totals.diffDrc.sgst += (row.gstr1?.sgst || 0) - (row.gstr3b?.sgst || 0);
            totals.diffDrc.igst += (row.gstr1?.igst || 0) - (row.gstr3b?.igst || 0);
            totals.diffDrc.nilRated += (row.gstr1?.nilRated || 0) - (row.gstr3b?.nilRated || 0);
            totals.diffDrc.export += (row.gstr1?.export || 0) - (row.gstr3b?.export || 0);
            totals.diffDrc.totalTax += ((row.gstr1?.cgst || 0) + (row.gstr1?.sgst || 0) + (row.gstr1?.igst || 0)) -
                ((row.gstr3b?.cgst || 0) + (row.gstr3b?.sgst || 0) + (row.gstr3b?.igst || 0));
        });

        return totals;
    }, [verification?.sales?.monthlyMatrix]);

    // ─── 3.2 Purchase Register vs GSTR-2B Inward ITC 12-Month Matrix Handlers ──
    const handleUpdatePurchaseMatrixCell = (
        monthIndex: number,
        section: 'books' | 'gstr2b' | 'gstr3b',
        field: keyof MonthlyPurchaseTaxBreakdown,
        rawValue: string | number
    ) => {
        const val = rawValue === '' ? 0 : Number(rawValue) || 0;
        setVerification(prev => {
            const matrix = prev.purchase?.monthlyMatrix && prev.purchase.monthlyMatrix.length === 12
                ? [...prev.purchase.monthlyMatrix]
                : createInitialPurchase3WayMatrix();

            const months = [
                'April', 'May', 'June', 'July', 'August', 'September',
                'October', 'November', 'December', 'January', 'February', 'March'
            ];

            const current = matrix[monthIndex] || {
                month: months[monthIndex],
                books: { cgst: 0, sgst: 0, igst: 0, cess: 0, nilRated: 0 },
                gstr2b: { cgst: 0, sgst: 0, igst: 0, cess: 0, nilRated: 0 },
                gstr3b: { cgst: 0, sgst: 0, igst: 0, cess: 0, nilRated: 0 }
            };

            const updatedRow: MonthPurchase3WayRow = {
                ...current,
                [section]: {
                    ...current[section],
                    [field]: val
                }
            };
            matrix[monthIndex] = updatedRow;

            // Recalculate full FY tax totals from matrix
            let totalBooksTax = 0;
            let total2bTax = 0;
            let total3bTax = 0;

            matrix.forEach(row => {
                totalBooksTax += (row.books?.cgst || 0) + (row.books?.sgst || 0) + (row.books?.igst || 0) + (row.books?.cess || 0);
                total2bTax += (row.gstr2b?.cgst || 0) + (row.gstr2b?.sgst || 0) + (row.gstr2b?.igst || 0) + (row.gstr2b?.cess || 0);
                total3bTax += (row.gstr3b?.cgst || 0) + (row.gstr3b?.sgst || 0) + (row.gstr3b?.igst || 0) + (row.gstr3b?.cess || 0);
            });

            const taxDiff = Math.abs(total3bTax - total2bTax);
            const taxThresholdPct = total2bTax > 0 ? (taxDiff / total2bTax) * 100 : 0;
            const isDrc01c = (total3bTax > total2bTax) && (taxDiff > 25000 || taxThresholdPct > 20);

            return {
                ...prev,
                purchase: {
                    ...prev.purchase,
                    monthlyMatrix: matrix,
                    booksTax: totalBooksTax > 0 ? totalBooksTax : prev.purchase.booksTax,
                    twoBTax: total2bTax > 0 ? total2bTax : prev.purchase.twoBTax,
                    tax3b: total3bTax > 0 ? total3bTax : prev.purchase.tax3b,
                    taxDifference: taxDiff,
                    isDrc01cTriggered: isDrc01c,
                    drc01cReason: isDrc01c
                        ? `GSTR-3B ITC claimed exceeds GSTR-2B by ₹${taxDiff.toLocaleString('en-IN')} (${taxThresholdPct.toFixed(1)}%). Statutory Rule 88D / Form DRC-01C notice risk.`
                        : undefined
                }
            };
        });
    };

    const handleSeedActiveMonthIntoPurchaseMatrix = () => {
        const months = [
            'April', 'May', 'June', 'July', 'August', 'September',
            'October', 'November', 'December', 'January', 'February', 'March'
        ];
        const monthIndex = months.findIndex(m => m.toLowerCase() === selectedMonth.toLowerCase());
        if (monthIndex < 0) {
            toast.warning(`Month "${selectedMonth}" not found in FY calendar`);
            return;
        }

        setVerification(prev => {
            const matrix = prev.purchase?.monthlyMatrix && prev.purchase.monthlyMatrix.length === 12
                ? [...prev.purchase.monthlyMatrix]
                : createInitialPurchase3WayMatrix();

            const current = matrix[monthIndex] || {
                month: months[monthIndex],
                books: { cgst: 0, sgst: 0, igst: 0, cess: 0, nilRated: 0 },
                gstr2b: { cgst: 0, sgst: 0, igst: 0, cess: 0, nilRated: 0 },
                gstr3b: { cgst: 0, sgst: 0, igst: 0, cess: 0, nilRated: 0 }
            };

            const booksTax = prev.purchase.booksTax || 0;
            const twoBTax = prev.purchase.twoBTax || 0;
            const tax3b = prev.purchase.tax3b || twoBTax;

            matrix[monthIndex] = {
                ...current,
                books: {
                    ...current.books,
                    cgst: current.books.cgst || Math.round(booksTax / 2),
                    sgst: current.books.sgst || Math.round(booksTax / 2)
                },
                gstr2b: {
                    ...current.gstr2b,
                    cgst: current.gstr2b.cgst || Math.round(twoBTax / 2),
                    sgst: current.gstr2b.sgst || Math.round(twoBTax / 2)
                },
                gstr3b: {
                    ...current.gstr3b,
                    cgst: current.gstr3b.cgst || Math.round(tax3b / 2),
                    sgst: current.gstr3b.sgst || Math.round(tax3b / 2)
                }
            };

            toast.success(`Populated ${selectedMonth} values from active audit summary into Purchase 3-way matrix!`);
            return {
                ...prev,
                purchase: {
                    ...prev.purchase,
                    monthlyMatrix: matrix
                }
            };
        });
    };

    const handleResetPurchaseMatrix = () => {
        setVerification(prev => ({
            ...prev,
            purchase: {
                ...prev.purchase,
                monthlyMatrix: createInitialPurchase3WayMatrix()
            }
        }));
        toast.info('Purchase Register vs GSTR-2B matrix cleared. Ready for junior manual entry.');
    };

    const handleUpdatePurchaseRemarks = (remarks: string) => {
        setVerification(prev => ({
            ...prev,
            purchase: {
                ...prev.purchase,
                remarks
            }
        }));
    };

    // ─── Purchase Excel Working Paper Attachment Handlers ─────────────────────
    const handlePurchaseFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (evt) => {
            try {
                const arrayBuffer = evt.target?.result as ArrayBuffer;
                let sheetNames: string[] = [];
                try {
                    const wb = XLSX.read(arrayBuffer, { type: 'array' });
                    sheetNames = wb.SheetNames || [];
                } catch (parseErr) {
                    console.warn('[MonthlyAuditSuite] Could not read sheet names from uploaded file:', parseErr);
                }

                const uint8 = new Uint8Array(arrayBuffer);
                let binary = '';
                const len = uint8.byteLength;
                const chunkSize = 0x8000;
                for (let i = 0; i < len; i += chunkSize) {
                    binary += String.fromCharCode.apply(null, uint8.subarray(i, i + chunkSize) as any);
                }
                const base64Data = `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${btoa(binary)}`;

                const attachment: AuditExcelAttachment = {
                    fileName: file.name,
                    fileSize: file.size,
                    uploadedAt: new Date().toLocaleString('en-IN'),
                    uploadedBy: auditHeader.preparedBy || 'Junior Auditor',
                    fileData: base64Data,
                    sheetNames
                };

                setVerification(prev => ({
                    ...prev,
                    purchase: {
                        ...prev.purchase,
                        excelAttachment: attachment
                    }
                }));

                toast.success(`Purchase & 2B Excel working sheet "${file.name}" attached successfully!`);
            } catch (err: any) {
                toast.error(`Failed to process Excel attachment: ${err.message}`);
            }
        };
        reader.readAsArrayBuffer(file);
    };

    const handleLinkPurchaseLocalPath = () => {
        if (!purchaseLocalPathInput.trim()) {
            toast.warning('Please enter a valid file path (e.g. E:\\Purchase_Register.xlsx)');
            return;
        }
        const cleaned = purchaseLocalPathInput.trim();
        const fileName = cleaned.split(/[\/\\]/).pop() || cleaned;

        const attachment: AuditExcelAttachment = {
            fileName,
            filePath: cleaned,
            uploadedAt: new Date().toLocaleString('en-IN'),
            uploadedBy: auditHeader.preparedBy || 'Junior Auditor'
        };

        setVerification(prev => ({
            ...prev,
            purchase: {
                ...prev.purchase,
                excelAttachment: attachment
            }
        }));

        setPurchaseLocalPathInput('');
        toast.success(`Linked Purchase Excel working path: ${fileName}`);
    };

    const handleRemovePurchaseAttachment = () => {
        setVerification(prev => ({
            ...prev,
            purchase: {
                ...prev.purchase,
                excelAttachment: undefined
            }
        }));
        if (purchaseFileInputRef.current) {
            purchaseFileInputRef.current.value = '';
        }
        toast.info('Purchase Excel attachment removed');
    };

    const handleDownloadPurchaseAttachment = () => {
        const att = verification?.purchase?.excelAttachment;
        if (!att) return;

        if (att.fileData) {
            const a = document.createElement('a');
            a.href = att.fileData;
            a.download = att.fileName;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            toast.success(`Downloaded "${att.fileName}"`);
        } else if (att.filePath) {
            toast.info(`Working file is linked to local disk: ${att.filePath}`);
        }
    };

    const purchaseMatrixData = useMemo(() => {
        const list = verification?.purchase?.monthlyMatrix && verification.purchase.monthlyMatrix.length === 12
            ? verification.purchase.monthlyMatrix
            : createInitialPurchase3WayMatrix();
        return list;
    }, [verification?.purchase?.monthlyMatrix]);

    const purchaseMatrixTotals = useMemo(() => {
        const list = verification?.purchase?.monthlyMatrix && verification.purchase.monthlyMatrix.length === 12
            ? verification.purchase.monthlyMatrix
            : createInitialPurchase3WayMatrix();

        const totals = {
            books: { cgst: 0, sgst: 0, igst: 0, cess: 0, nilRated: 0, totalTax: 0 },
            gstr2b: { cgst: 0, sgst: 0, igst: 0, cess: 0, nilRated: 0, totalTax: 0 },
            diff2b: { cgst: 0, sgst: 0, igst: 0, cess: 0, nilRated: 0, totalTax: 0 },
            gstr3b: { cgst: 0, sgst: 0, igst: 0, cess: 0, nilRated: 0, totalTax: 0 },
            diff3b: { cgst: 0, sgst: 0, igst: 0, cess: 0, nilRated: 0, totalTax: 0 },
            diffDrc: { cgst: 0, sgst: 0, igst: 0, cess: 0, nilRated: 0, totalTax: 0 }
        };

        list.forEach(row => {
            const bTax = (row.books?.cgst || 0) + (row.books?.sgst || 0) + (row.books?.igst || 0) + (row.books?.cess || 0);
            const twoBTax = (row.gstr2b?.cgst || 0) + (row.gstr2b?.sgst || 0) + (row.gstr2b?.igst || 0) + (row.gstr2b?.cess || 0);
            const threeBTax = (row.gstr3b?.cgst || 0) + (row.gstr3b?.sgst || 0) + (row.gstr3b?.igst || 0) + (row.gstr3b?.cess || 0);

            // Books
            totals.books.cgst += row.books?.cgst || 0;
            totals.books.sgst += row.books?.sgst || 0;
            totals.books.igst += row.books?.igst || 0;
            totals.books.cess += row.books?.cess || 0;
            totals.books.nilRated += row.books?.nilRated || 0;
            totals.books.totalTax += bTax;

            // GSTR-2B
            totals.gstr2b.cgst += row.gstr2b?.cgst || 0;
            totals.gstr2b.sgst += row.gstr2b?.sgst || 0;
            totals.gstr2b.igst += row.gstr2b?.igst || 0;
            totals.gstr2b.cess += row.gstr2b?.cess || 0;
            totals.gstr2b.nilRated += row.gstr2b?.nilRated || 0;
            totals.gstr2b.totalTax += twoBTax;

            // Diff 2B (Books - 2B)
            totals.diff2b.cgst += (row.books?.cgst || 0) - (row.gstr2b?.cgst || 0);
            totals.diff2b.sgst += (row.books?.sgst || 0) - (row.gstr2b?.sgst || 0);
            totals.diff2b.igst += (row.books?.igst || 0) - (row.gstr2b?.igst || 0);
            totals.diff2b.cess += (row.books?.cess || 0) - (row.gstr2b?.cess || 0);
            totals.diff2b.nilRated += (row.books?.nilRated || 0) - (row.gstr2b?.nilRated || 0);
            totals.diff2b.totalTax += bTax - twoBTax;

            // GSTR-3B
            totals.gstr3b.cgst += row.gstr3b?.cgst || 0;
            totals.gstr3b.sgst += row.gstr3b?.sgst || 0;
            totals.gstr3b.igst += row.gstr3b?.igst || 0;
            totals.gstr3b.cess += row.gstr3b?.cess || 0;
            totals.gstr3b.nilRated += row.gstr3b?.nilRated || 0;
            totals.gstr3b.totalTax += threeBTax;

            // Diff 3B (Books - 3B)
            totals.diff3b.cgst += (row.books?.cgst || 0) - (row.gstr3b?.cgst || 0);
            totals.diff3b.sgst += (row.books?.sgst || 0) - (row.gstr3b?.sgst || 0);
            totals.diff3b.igst += (row.books?.igst || 0) - (row.gstr3b?.igst || 0);
            totals.diff3b.cess += (row.books?.cess || 0) - (row.gstr3b?.cess || 0);
            totals.diff3b.nilRated += (row.books?.nilRated || 0) - (row.gstr3b?.nilRated || 0);
            totals.diff3b.totalTax += bTax - threeBTax;

            // Diff DRC-01C (3B - 2B)
            totals.diffDrc.cgst += (row.gstr3b?.cgst || 0) - (row.gstr2b?.cgst || 0);
            totals.diffDrc.sgst += (row.gstr3b?.sgst || 0) - (row.gstr2b?.sgst || 0);
            totals.diffDrc.igst += (row.gstr3b?.igst || 0) - (row.gstr2b?.igst || 0);
            totals.diffDrc.cess += (row.gstr3b?.cess || 0) - (row.gstr2b?.cess || 0);
            totals.diffDrc.nilRated += (row.gstr3b?.nilRated || 0) - (row.gstr2b?.nilRated || 0);
            totals.diffDrc.totalTax += threeBTax - twoBTax;
        });

        return totals;
    }, [verification?.purchase?.monthlyMatrix]);

    // ─── 3.4 Bank, Borrowings & Investments Handlers ─────────────────────────
    const handleAddBankFacility = (facilityType?: BankFacilityType) => {
        const newFacility: BankFacilityItem = {
            id: `bf_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            facilityType: facilityType || 'Bank Account',
            name: '',
            balance: 0,
            status: 'Not Matched',
            comment: ''
        };

        setVerification(prev => {
            const currentFacilities = prev.bankLoans?.facilities && prev.bankLoans.facilities.length > 0
                ? [...prev.bankLoans.facilities, newFacility]
                : [...createInitialBankFacilities(), newFacility];

            const bankCount = currentFacilities.filter(f => f.facilityType === 'Bank Account').length;
            const loanCount = currentFacilities.filter(f => f.facilityType !== 'Bank Account' && f.facilityType !== 'Fixed Deposit (FD)').length;

            return {
                ...prev,
                bankLoans: {
                    ...prev.bankLoans,
                    facilities: currentFacilities,
                    bankAccountsCount: bankCount,
                    loanAccountsCount: loanCount
                }
            };
        });
        toast.success('New banking/facility account added');
    };

    const handleUpdateBankFacility = (id: string, field: keyof BankFacilityItem, value: any) => {
        setVerification(prev => {
            const list = prev.bankLoans?.facilities && prev.bankLoans.facilities.length > 0
                ? [...prev.bankLoans.facilities]
                : createInitialBankFacilities();

            const idx = list.findIndex(f => f.id === id);
            if (idx === -1) return prev;

            const updatedItem = {
                ...list[idx],
                [field]: field === 'balance' ? (value === '' ? 0 : (isNaN(parseFloat(value)) ? 0 : parseFloat(value))) : value
            };
            list[idx] = updatedItem;

            const bankCount = list.filter(f => f.facilityType === 'Bank Account').length;
            const loanCount = list.filter(f => f.facilityType !== 'Bank Account' && f.facilityType !== 'Fixed Deposit (FD)').length;

            return {
                ...prev,
                bankLoans: {
                    ...prev.bankLoans,
                    facilities: list,
                    bankAccountsCount: bankCount,
                    loanAccountsCount: loanCount
                }
            };
        });
    };

    const handleDeleteBankFacility = (id: string) => {
        setVerification(prev => {
            const list = prev.bankLoans?.facilities && prev.bankLoans.facilities.length > 0
                ? [...prev.bankLoans.facilities]
                : createInitialBankFacilities();

            if (list.length <= 1) {
                toast.warning('At least one account/facility must remain');
                return prev;
            }

            const filtered = list.filter(f => f.id !== id);
            const bankCount = filtered.filter(f => f.facilityType === 'Bank Account').length;
            const loanCount = filtered.filter(f => f.facilityType !== 'Bank Account' && f.facilityType !== 'Fixed Deposit (FD)').length;

            return {
                ...prev,
                bankLoans: {
                    ...prev.bankLoans,
                    facilities: filtered,
                    bankAccountsCount: bankCount,
                    loanAccountsCount: loanCount
                }
            };
        });
        toast.info('Account/facility removed');
    };

    const handleResetBankFacilities = () => {
        const initial = createInitialBankFacilities();
        setVerification(prev => ({
            ...prev,
            bankLoans: {
                ...prev.bankLoans,
                facilities: initial,
                bankAccountsCount: initial.filter(f => f.facilityType === 'Bank Account').length,
                loanAccountsCount: initial.filter(f => f.facilityType !== 'Bank Account' && f.facilityType !== 'Fixed Deposit (FD)').length
            }
        }));
        toast.info('Bank & facility accounts reset to standard firm template');
    };

    // 26AS inputs: mismatch is recomputed here so the card stays in sync with the two entered values.
    const handleUpdate26AS = (field: 'form26AS_TdsCreditBooks' | 'form26AS_TdsCreditPortal', value: string) => {
        setVerification(prev => {
            const entered = Number(value) || 0;
            const books = field === 'form26AS_TdsCreditBooks' ? entered : (Number(prev.bankLoans?.form26AS_TdsCreditBooks) || 0);
            const portal = field === 'form26AS_TdsCreditPortal' ? entered : (Number(prev.bankLoans?.form26AS_TdsCreditPortal) || 0);
            return {
                ...prev,
                bankLoans: {
                    ...prev.bankLoans,
                    [field]: entered,
                    form26AS_MismatchAmount: Math.abs(books - portal)
                }
            };
        });
    };

    const bankFacilitiesData = useMemo(() => {
        return verification?.bankLoans?.facilities && verification.bankLoans.facilities.length > 0
            ? verification.bankLoans.facilities
            : createInitialBankFacilities();
    }, [verification?.bankLoans?.facilities]);

    const bankPartFacilities = useMemo(() => {
        return bankFacilitiesData.filter(f => BANK_PART_TYPES[bankPart].includes(f.facilityType));
    }, [bankFacilitiesData, bankPart]);

    const bankFacilitiesTotals = useMemo(() => {
        const list = bankPartFacilities;
        let totalBalance = 0;
        let matchCount = 0;
        let notMatchedCount = 0;
        let selfCommentCount = 0;

        list.forEach(f => {
            totalBalance += Number(f.balance || 0);
            if (f.status === 'Match') matchCount++;
            else if (f.status === 'Not Matched') notMatchedCount++;
            else if (f.status === 'Self Comment') selfCommentCount++;
        });

        return {
            totalCount: list.length,
            totalBalance,
            matchCount,
            notMatchedCount,
            selfCommentCount,
            isAllMatched: list.length > 0 && notMatchedCount === 0 && selfCommentCount === 0
        };
    }, [bankPartFacilities]);

    // ─── 3.5 ROC Charges & Loans Mapping Handlers ────────────────────────────
    const handleAddRocLoan = (category?: RocLoanCategory) => {
        const newLoan: RocLoanChargeItem = {
            id: `roc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            lenderName: '',
            category: category || 'Secured Term Loan',
            sanctionedAmount: 0,
            disbursedDate: '',
            chargeStatus: 'Charge Created (CHG-1 Filed)',
            mcaSrnOrChgNumber: '',
            isCashReceipt: false,
            remarks: 'Charge registered with MCA within 30 days (Certificate of Registration verified)'
        };

        setVerification(prev => {
            const currentLoans = prev.rocLoans?.loans && prev.rocLoans.loans.length > 0
                ? [...prev.rocLoans.loans, newLoan]
                : [...createInitialRocLoanCharges(), newLoan];

            let cashCount = 0;
            let totalAmt = 0;
            let chg1Pending = 0;
            let chg4Pending = 0;

            currentLoans.forEach(l => {
                totalAmt += Number(l.sanctionedAmount || 0);
                if (l.isCashReceipt && l.sanctionedAmount >= 20000) cashCount++;
                if (l.chargeStatus === 'Charge Pending Creation' || l.chargeStatus === 'Overdue > 30 Days (MCA Violation)') chg1Pending++;
                if (l.chargeStatus === 'Charge Satisfied (CHG-4 Filed)') chg4Pending++;
            });

            return {
                ...prev,
                rocLoans: {
                    ...prev.rocLoans,
                    loans: currentLoans,
                    newLoansCount: currentLoans.length,
                    newLoansTotalAmount: totalAmt,
                    cashLoansSec269SS_Count: cashCount,
                    formCHG1_PendingCount: chg1Pending,
                    formCHG4_PendingCount: chg4Pending
                }
            };
        });
        toast.success('New loan borrowing entry added for ROC charge mapping');
    };

    const handleUpdateRocLoan = (id: string, field: keyof RocLoanChargeItem, value: any) => {
        setVerification(prev => {
            const list = prev.rocLoans?.loans && prev.rocLoans.loans.length > 0
                ? [...prev.rocLoans.loans]
                : createInitialRocLoanCharges();

            const idx = list.findIndex(l => l.id === id);
            if (idx === -1) return prev;

            const updatedItem = {
                ...list[idx],
                [field]: field === 'sanctionedAmount' ? (value === '' ? 0 : (isNaN(parseFloat(value)) ? 0 : parseFloat(value))) : value
            };
            list[idx] = updatedItem;

            let cashCount = 0;
            let totalAmt = 0;
            let chg1Pending = 0;
            let chg4Pending = 0;

            list.forEach(l => {
                totalAmt += Number(l.sanctionedAmount || 0);
                if (l.isCashReceipt && l.sanctionedAmount >= 20000) cashCount++;
                if (l.chargeStatus === 'Charge Pending Creation' || l.chargeStatus === 'Overdue > 30 Days (MCA Violation)') chg1Pending++;
                if (l.chargeStatus === 'Charge Satisfied (CHG-4 Filed)') chg4Pending++;
            });

            return {
                ...prev,
                rocLoans: {
                    ...prev.rocLoans,
                    loans: list,
                    newLoansCount: list.length,
                    newLoansTotalAmount: totalAmt,
                    cashLoansSec269SS_Count: cashCount,
                    formCHG1_PendingCount: chg1Pending,
                    formCHG4_PendingCount: chg4Pending
                }
            };
        });
    };

    const handleDeleteRocLoan = (id: string) => {
        setVerification(prev => {
            const list = prev.rocLoans?.loans && prev.rocLoans.loans.length > 0
                ? [...prev.rocLoans.loans]
                : createInitialRocLoanCharges();

            if (list.length <= 1) {
                toast.warning('At least one loan borrowing entry must remain');
                return prev;
            }

            const filtered = list.filter(l => l.id !== id);
            let cashCount = 0;
            let totalAmt = 0;
            let chg1Pending = 0;
            let chg4Pending = 0;

            filtered.forEach(l => {
                totalAmt += Number(l.sanctionedAmount || 0);
                if (l.isCashReceipt && l.sanctionedAmount >= 20000) cashCount++;
                if (l.chargeStatus === 'Charge Pending Creation' || l.chargeStatus === 'Overdue > 30 Days (MCA Violation)') chg1Pending++;
                if (l.chargeStatus === 'Charge Satisfied (CHG-4 Filed)') chg4Pending++;
            });

            return {
                ...prev,
                rocLoans: {
                    ...prev.rocLoans,
                    loans: filtered,
                    newLoansCount: filtered.length,
                    newLoansTotalAmount: totalAmt,
                    cashLoansSec269SS_Count: cashCount,
                    formCHG1_PendingCount: chg1Pending,
                    formCHG4_PendingCount: chg4Pending
                }
            };
        });
        toast.info('Loan borrowing entry removed');
    };

    const handleResetRocLoans = () => {
        const initial = createInitialRocLoanCharges();
        let cashCount = 0;
        let totalAmt = 0;
        let chg1Pending = 0;
        let chg4Pending = 0;

        initial.forEach(l => {
            totalAmt += Number(l.sanctionedAmount || 0);
            if (l.isCashReceipt && l.sanctionedAmount >= 20000) cashCount++;
            if (l.chargeStatus === 'Charge Pending Creation' || l.chargeStatus === 'Overdue > 30 Days (MCA Violation)') chg1Pending++;
            if (l.chargeStatus === 'Charge Satisfied (CHG-4 Filed)') chg4Pending++;
        });

        setVerification(prev => ({
            ...prev,
            rocLoans: {
                ...prev.rocLoans,
                loans: initial,
                newLoansCount: initial.length,
                newLoansTotalAmount: totalAmt,
                cashLoansSec269SS_Count: cashCount,
                formCHG1_PendingCount: chg1Pending,
                formCHG4_PendingCount: chg4Pending
            }
        }));
        toast.info('ROC loan & charge mappings reset to standard firm template');
    };

    const rocLoansData = useMemo(() => {
        return verification?.rocLoans?.loans && verification.rocLoans.loans.length > 0
            ? verification.rocLoans.loans
            : createInitialRocLoanCharges();
    }, [verification?.rocLoans?.loans]);

    const rocLoansTotals = useMemo(() => {
        const list = rocLoansData;
        let totalSanctioned = 0;
        let createdCount = 0;
        let pendingCount = 0;
        let overdueCount = 0;
        let satisfiedCount = 0;
        let unsecuredCount = 0;
        let cashViolationCount = 0;

        list.forEach(l => {
            totalSanctioned += Number(l.sanctionedAmount || 0);
            if (l.chargeStatus === 'Charge Created (CHG-1 Filed)') createdCount++;
            else if (l.chargeStatus === 'Charge Pending Creation') pendingCount++;
            else if (l.chargeStatus === 'Overdue > 30 Days (MCA Violation)') overdueCount++;
            else if (l.chargeStatus === 'Charge Satisfied (CHG-4 Filed)') satisfiedCount++;
            else if (l.chargeStatus === 'Not Applicable (Unsecured)') unsecuredCount++;

            if (l.isCashReceipt && (l.sanctionedAmount >= 20000)) cashViolationCount++;
        });

        const isFullyCompliant = overdueCount === 0 && pendingCount === 0 && cashViolationCount === 0;

        return {
            totalCount: list.length,
            totalSanctioned,
            createdCount,
            pendingCount,
            overdueCount,
            satisfiedCount,
            unsecuredCount,
            cashViolationCount,
            isFullyCompliant
        };
    }, [rocLoansData]);

    // ─── 3.3 TDS Working (Section-Wise Reconciliation & Discrepancies) ─────────
    const [tdsMatrixFilter, setTdsMatrixFilter] = useState<'all' | 'payable' | 'pending_booking' | 'matched'>('all');

    const tdsSectionMatrixData: TdsSectionWorkingRow[] = useMemo(() => {
        return verification?.journal?.tdsSectionMatrix && verification.journal.tdsSectionMatrix.length > 0
            ? verification.journal.tdsSectionMatrix
            : createDefaultTdsSectionMatrix();
    }, [verification?.journal?.tdsSectionMatrix]);

    const tdsMatrixTotals: TdsMatrixTotals = useMemo(() => {
        return calculateTdsMatrixTotals(tdsSectionMatrixData);
    }, [tdsSectionMatrixData]);

    // ─── 3.3 TDS: load a saved Statutory TDS reconciliation for this FY ─────────
    const [tdsRecoRuns, setTdsRecoRuns] = useState<any[]>([]);
    const [selectedTdsRunId, setSelectedTdsRunId] = useState<string>('');
    const [tdsRecoOverwrite, setTdsRecoOverwrite] = useState<boolean>(false);
    const [isLoadingTdsReco, setIsLoadingTdsReco] = useState<boolean>(false);
    const [tdsRecoSource, setTdsRecoSource] = useState<string>('');

    useEffect(() => {
        setTdsRecoSource('');
        let cancelled = false;
        safeApiFetch('/api/tds/local-snapshots')
            .then(res => (res.ok ? res.json() : []))
            .then(list => {
                if (cancelled) return;
                const runs = (Array.isArray(list) ? list : [])
                    .filter((r: any) => r.moduleType === 'tds-reco' && r.financialYear === selectedFy)
                    .sort((a: any, b: any) => String(b.createdTime || b.createdAt || '').localeCompare(String(a.createdTime || a.createdAt || '')));
                setTdsRecoRuns(runs);
                const legal = (activeClient?.legalName || '').trim().toLowerCase();
                const tally = (activeClient?.tallyCompanyName || '').trim().toLowerCase();
                const match = runs.find((r: any) => {
                    const c = String(r.companyName || '').trim().toLowerCase();
                    return c !== '' && (c === legal || c === tally);
                });
                setSelectedTdsRunId((match || runs[0])?.id ?? '');
            })
            .catch(() => { if (!cancelled) { setTdsRecoRuns([]); setSelectedTdsRunId(''); } });
        return () => { cancelled = true; };
    }, [selectedFy, activeClient?.legalName, activeClient?.tallyCompanyName]);

    // 3.11 TDS reco picker: defaults to this client's latest saved reco; resets when the client changes
    const [partyTdsRunId, setPartyTdsRunId] = useState<string>('');
    const partyTdsClientKey = `${activeClient?.legalName || ''}|${activeClient?.tallyCompanyName || ''}`;
    const lastPartyTdsClientKey = useRef<string>('');
    useEffect(() => {
        const { clientRuns } = splitTdsRunsByClient(tdsRecoRuns, activeClient?.legalName, activeClient?.tallyCompanyName);
        const clientChanged = lastPartyTdsClientKey.current !== partyTdsClientKey;
        lastPartyTdsClientKey.current = partyTdsClientKey;
        setPartyTdsRunId(cur => (!clientChanged && cur && tdsRecoRuns.some((r: any) => r.id === cur) ? cur : (clientRuns[0]?.id ?? '')));
    }, [tdsRecoRuns, partyTdsClientKey]);

    // Rows saved before this reco was picked get its TDS issues as soon as both are available
    const partyRowCount = verification?.cashCompliance?.partyLedgers?.length ?? 0;
    const partyTdsAppliedKey = useRef<string>('');
    useEffect(() => {
        if (!partyTdsRunId) return;
        const key = `${partyTdsRunId}|${partyRowCount}|${partyTdsClientKey}`;
        if (partyTdsAppliedKey.current === key) return;
        partyTdsAppliedKey.current = key;
        applyPartyTdsRun(partyTdsRunId).catch(err => toast.error('Could not apply the TDS reco', { description: String(err) }));
    }, [partyTdsRunId, partyRowCount, partyTdsClientKey]);

    const handleLoadTdsReco = async () => {
        const run = tdsRecoRuns.find((r: any) => r.id === selectedTdsRunId);
        if (!run) { toast.warning('Pick a saved TDS reco first'); return; }
        setIsLoadingTdsReco(true);
        try {
            const res = await safeApiFetch(`/api/tds/local-snapshots/${encodeURIComponent(run.id)}`);
            if (!res.ok) throw new Error(`Server returned ${res.status}`);
            const payload = await res.json();
            const results = Array.isArray(payload?.results) ? payload.results : [];
            if (results.length === 0) { toast.error('This saved TDS reco has no results'); return; }
            const result = fillTdsMatrixFromAggregates(tdsSectionMatrixData, tdsAggregatesFromRecoResults(results), { overwrite: tdsRecoOverwrite });
            setVerification(prev => ({ ...prev, journal: { ...(prev.journal as any), tdsSectionMatrix: result.matrix } }));
            const when = payload?.timestamp ? new Date(payload.timestamp).toLocaleString('en-IN') : '';
            setTdsRecoSource(`TDS reco ${run.companyName || ''} ${when}`.trim());
            toast.success(`Loaded ${result.filled} value(s)` + (result.added ? `, added ${result.added} section(s)` : '') + (result.kept ? `, kept ${result.kept} existing` : ''));
        } catch (err) {
            toast.error('Could not load the saved TDS reco', { description: String(err) });
        } finally {
            setIsLoadingTdsReco(false);
        }
    };

    const handleUpdateTdsSectionRow = (id: string, field: keyof TdsSectionWorkingRow, value: any) => {
        setVerification(prev => {
            const list = prev.journal?.tdsSectionMatrix && prev.journal.tdsSectionMatrix.length > 0
                ? [...prev.journal.tdsSectionMatrix]
                : createDefaultTdsSectionMatrix();

            const idx = list.findIndex(r => r.id === id);
            if (idx === -1) return prev;

            const isNumeric = ['rate', 'booksTaxable', 'booksTds', 'actualTaxable', 'actualTds', 'returnTaxable', 'returnTds'].includes(field);
            const parsedVal = isNumeric
                ? (value === '' ? 0 : (isNaN(parseFloat(value)) ? 0 : parseFloat(value)))
                : value;

            const updatedRow: TdsSectionWorkingRow = {
                ...list[idx],
                [field]: parsedVal
            };

            // Suggested actualTds follows the taxable amount only while it is still the auto value (typed TDS is kept)
            if (field === 'actualTaxable' && updatedRow.rate > 0) {
                updatedRow.actualTds = autoActualTds(list[idx], Number(parsedVal));
            }

            list[idx] = updatedRow;

            return {
                ...prev,
                journal: {
                    ...prev.journal!,
                    tdsSectionMatrix: list
                }
            };
        });
    };

    const handleAddTdsSection = (sectionName = '194C', nature = 'Contractors / Transporters', defaultRate = 2) => {
        const newRow: TdsSectionWorkingRow = {
            id: `tds_sec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            section: sectionName,
            natureOfPayment: nature,
            rate: defaultRate,
            booksTaxable: 0,
            booksTds: 0,
            actualTaxable: 0,
            actualTds: 0,
            returnTaxable: 0,
            returnTds: 0,
            remarks: 'Statutory scrutiny verified'
        };

        setVerification(prev => {
            const list = prev.journal?.tdsSectionMatrix && prev.journal.tdsSectionMatrix.length > 0
                ? [...prev.journal.tdsSectionMatrix, newRow]
                : [...createDefaultTdsSectionMatrix(), newRow];

            return {
                ...prev,
                journal: {
                    ...prev.journal!,
                    tdsSectionMatrix: list
                }
            };
        });
        toast.success(`Added TDS Section ${sectionName} to working matrix`);
    };

    const handleDeleteTdsSection = (id: string) => {
        setVerification(prev => {
            const list = prev.journal?.tdsSectionMatrix && prev.journal.tdsSectionMatrix.length > 0
                ? [...prev.journal.tdsSectionMatrix]
                : createDefaultTdsSectionMatrix();

            if (list.length <= 1) {
                toast.warning('At least one TDS section must remain in the working matrix');
                return prev;
            }

            const filtered = list.filter(r => r.id !== id);
            return {
                ...prev,
                journal: {
                    ...prev.journal!,
                    tdsSectionMatrix: filtered
                }
            };
        });
        toast.info('TDS Section removed from matrix');
    };

    const handleResetTdsMatrix = () => {
        const initial = createDefaultTdsSectionMatrix();
        setVerification(prev => ({
            ...prev,
            journal: {
                ...prev.journal!,
                tdsSectionMatrix: initial
            }
        }));
        toast.info('TDS Section Working Matrix reset to standard statutory template');
    };

    const filteredTdsRows = useMemo(() => {
        return tdsSectionMatrixData.filter(row => {
            const bookingPending = Math.max(0, Number(row.actualTaxable || 0) - Number(row.booksTaxable || 0));
            const tdsPayable = Math.max(0, Number(row.actualTds || 0) - Number(row.returnTds || 0));
            const challanPending = Math.max(0, Number(row.booksTds || 0) - Number(row.returnTds || 0));

            if (tdsMatrixFilter === 'payable') return tdsPayable > 0;
            if (tdsMatrixFilter === 'pending_booking') return bookingPending > 0;
            if (tdsMatrixFilter === 'matched') return bookingPending === 0 && tdsPayable === 0 && challanPending === 0;
            return true;
        });
    }, [tdsSectionMatrixData, tdsMatrixFilter]);

    // ─── TDS Excel Working Paper Attachment Handlers ─────────────────────────
    const handleTdsFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (evt) => {
            try {
                const arrayBuffer = evt.target?.result as ArrayBuffer;
                let sheetNames: string[] = [];
                try {
                    const wb = XLSX.read(arrayBuffer, { type: 'array' });
                    sheetNames = wb.SheetNames || [];
                } catch (parseErr) {
                    console.warn('[MonthlyAuditSuite] Could not read sheet names from uploaded TDS working file:', parseErr);
                }

                const uint8 = new Uint8Array(arrayBuffer);
                let binary = '';
                const len = uint8.byteLength;
                const chunkSize = 0x8000;
                for (let i = 0; i < len; i += chunkSize) {
                    binary += String.fromCharCode.apply(null, uint8.subarray(i, i + chunkSize) as any);
                }
                const base64Data = `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${btoa(binary)}`;

                const attachment: AuditExcelAttachment = {
                    fileName: file.name,
                    fileSize: file.size,
                    uploadedAt: new Date().toLocaleString('en-IN'),
                    uploadedBy: auditHeader.preparedBy || 'Junior Auditor',
                    fileData: base64Data,
                    sheetNames
                };

                setVerification(prev => ({
                    ...prev,
                    journal: {
                        ...prev.journal!,
                        excelAttachment: attachment
                    }
                }));

                toast.success(`TDS Excel working sheet "${file.name}" attached successfully!`);
            } catch (err: any) {
                toast.error(`Failed to process TDS Excel attachment: ${err.message}`);
            }
        };
        reader.readAsArrayBuffer(file);
    };

    const handleLinkTdsLocalPath = () => {
        if (!tdsLocalPathInput.trim()) {
            toast.warning('Please enter a valid file path (e.g. E:\\TDS_Working_26Q.xlsx)');
            return;
        }
        const cleaned = tdsLocalPathInput.trim();
        const fileName = cleaned.split(/[\/\\]/).pop() || cleaned;

        const attachment: AuditExcelAttachment = {
            fileName,
            filePath: cleaned,
            uploadedAt: new Date().toLocaleString('en-IN'),
            uploadedBy: auditHeader.preparedBy || 'Junior Auditor'
        };

        setVerification(prev => ({
            ...prev,
            journal: {
                ...prev.journal!,
                excelAttachment: attachment
            }
        }));

        setTdsLocalPathInput('');
        toast.success(`Linked TDS Excel working path: ${fileName}`);
    };

    const handleRemoveTdsAttachment = () => {
        setVerification(prev => ({
            ...prev,
            journal: {
                ...prev.journal!,
                excelAttachment: undefined
            }
        }));
        if (tdsFileInputRef.current) {
            tdsFileInputRef.current.value = '';
        }
        toast.info('TDS Excel attachment removed');
    };

    const handleDownloadTdsAttachment = () => {
        const att = verification?.journal?.excelAttachment;
        if (!att) return;

        if (att.fileData) {
            const a = document.createElement('a');
            a.href = att.fileData;
            a.download = att.fileName;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            toast.success(`Downloaded "${att.fileName}"`);
        } else if (att.filePath) {
            toast.info(`TDS working file is linked to local disk: ${att.filePath}`);
        }
    };

    // ─── Auto-Populate Orchestrator (Tally & GST) ──────────────────────────────
    const handleAutoPopulate = async () => {
        setIsAutoPopulating(true);
        toast.info('Scanning Tally Port 9000 & GST tables for audit evidence...');
        try {
            const result = await autoPopulateMonthlyAudit({
                clientGstin: selectedClientGstin,
                clientName: activeClient.legalName,
                fy: selectedFy,
                month: selectedMonth
            });

            setAuditHeader(prev => ({
                ...prev,
                turnoverIncGst: result.header.turnoverIncGst,
                turnoverBooks: result.header.turnoverBooks,
                turnoverGst: result.header.turnoverGst,
                turnoverVariance: result.header.turnoverVariance
            }));
            setChecklists(result.checklists);
            setVerification(result.verification);

            if (result.suggestedObservations && result.suggestedObservations.length > 0) {
                const freshObs: AuditObservationItem[] = result.suggestedObservations.map((s, idx) => ({
                    id: `OBS_AUTO_${Date.now()}_${idx}`,
                    auditId: auditHeader.id,
                    clientGstin: selectedClientGstin,
                    sectionKey: s.sectionKey,
                    title: s.title,
                    description: s.description,
                    severity: s.severity,
                    riskCategory: s.riskCategory,
                    financialExposure: s.financialExposure,
                    voucherRef: s.voucherRef,
                    auditorRecommendation: s.suggestedAction,
                    status: 'Open',
                    createdAt: Date.now(),
                    updatedAt: Date.now()
                }));

                setObservations(prev => {
                    const existingTitles = new Set(prev.map(p => p.title));
                    const newToAdd = freshObs.filter(f => !existingTitles.has(f.title));
                    return [...prev, ...newToAdd];
                });
            }

            toast.success('Audit evidence and standard verification checklists populated successfully!');
        } catch (err: any) {
            toast.error(`Auto-population failed: ${err.message || 'Check Tally connection'}`);
        } finally {
            setIsAutoPopulating(false);
        }
    };

    // ─── Save Working Paper (SQLite & Direct Client Directory Auto-Save) ────────
    // The role comes from the signed-in token; there is no role switch on screen (phase 50.2)
    useEffect(() => {
        setCurrentRole(isSeniorUser ? 'senior' : 'junior');
    }, [isSeniorUser]);

    // Escape closes the top-most open modal
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (isTallyModalOpen) setIsTallyModalOpen(false);
            else if (isAddClientModalOpen) setIsAddClientModalOpen(false);
            else if (resolveModalOpen) setResolveModalOpen(false);
            else if (releaseModalOpen) setReleaseModalOpen(false);
            else if (seniorQueueModalOpen) setSeniorQueueModalOpen(false);
            else if (revisionModalOpen) setRevisionModalOpen(false);
            else if (submitReviewModalOpen) setSubmitReviewModalOpen(false);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isTallyModalOpen, isAddClientModalOpen, resolveModalOpen, releaseModalOpen, seniorQueueModalOpen, revisionModalOpen, submitReviewModalOpen]);


    // Cloud approval counts as synced only when Firebase confirms; a timeout or an error is "pending", never success
    const waitForCloud = async (p: Promise<{ success: boolean }>): Promise<'synced' | 'pending'> => {
        const timer = new Promise<'pending'>(resolve => setTimeout(() => resolve('pending'), 3500));
        const done = p.then(r => (r?.success ? 'synced' as const : 'pending' as const)).catch(() => 'pending' as const);
        return Promise.race([done, timer]);
    };

    // A failed request must stop the flow and show why, instead of reporting success
    const requireOk = async (res: Response, label: string): Promise<Response> => {
        if (res.ok) return res;
        const data: any = await res.json().catch(() => ({}));
        throw new Error(`${label} failed (${res.status})${data?.error ? `: ${data.error}` : ''}`);
    };

    // Client and GSTIN for a release or PDF export. No fallback to another client; returns null (and tells the user) when missing.
    const releaseParties = (): { clientName: string; gstin: string; partner: string } | null => {
        const isRealName = (n?: string) => !!n && !['Selected Client', 'No Client Selected', 'Client Entity', 'admin'].includes(n.trim());
        const clientName = isRealName(activeClient?.legalName) ? activeClient!.legalName : (isRealName(auditHeader.clientName) ? auditHeader.clientName : '');
        const gstin = (activeClient?.gstin || auditHeader.clientGstin || '').trim();
        if (!clientName || !gstin) {
            toast.error('Select a client with a GSTIN before releasing or exporting this report.');
            return null;
        }
        const partner = isRealName(auditHeader.reviewedBy) ? auditHeader.reviewedBy! : (isRealName(auditHeader.auditorName) ? auditHeader.auditorName! : 'Engagement Partner');
        return { clientName, gstin, partner };
    };

    // Records on the server whether an approval still needs its cloud copy confirmed
    const setCloudSyncState = async (auditId: string, pending: boolean) => {
        try {
            await requireOk(await safeApiFetch(`/api/monthly-audits/${encodeURIComponent(auditId)}/cloud-sync-state`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ pending })
            }), 'Cloud sync state');
        } catch (err) {
            toast.error('Could not record the cloud sync state', { description: String(err) });
        }
    };

    // Approvals whose cloud copy is not confirmed yet are retried when the suite opens and every 60 seconds
    const retryCloudApprovals = useCallback(async () => {
        if (!selectedClientGstin || !selectedFy) return;
        try {
            const res = await safeApiFetch(`/api/monthly-audits/cloud-sync-pending?client_gstin=${encodeURIComponent(selectedClientGstin)}&fy=${encodeURIComponent(selectedFy)}`);
            if (!res.ok) return;
            const data = await res.json();
            for (const item of (Array.isArray(data?.pending) ? data.pending : [])) {
                const state = await waitForCloud(approveAuditInFirebase({
                    clientGstin: selectedClientGstin,
                    fy: item.fy,
                    month: item.month,
                    reviewedBy: item.reviewed_by || '',
                    seniorReviewNotes: item.senior_review_notes || undefined
                }));
                if (state === 'synced') {
                    await setCloudSyncState(item.id, false);
                    toast.success(`Cloud copy confirmed for ${item.month} ${item.fy}`);
                }
            }
        } catch (err) {
            // Offline or server not reachable: the next tick tries again
            console.warn('[MonthlyAudit] cloud retry skipped:', err);
        }
    }, [selectedClientGstin, selectedFy]);

    useEffect(() => {
        retryCloudApprovals();
        const timer = setInterval(retryCloudApprovals, 60000);
        return () => clearInterval(timer);
    }, [retryCloudApprovals]);

    const handleSaveAudit = async (showNotification = true, statusOverride?: AuditWorkflowStatus) => {
        setIsSaving(true);
        try {
            const apiBase = getApiBase();
            const targetStatus = statusOverride || auditHeader.auditStatus;
            const targetStatusDesc = targetStatus === 'APPROVED' ? 'Completed' : (targetStatus === 'SUBMITTED_FOR_REVIEW' ? 'Under Review' : auditHeader.status);

            const headerPayload = {
                id: auditHeader.id,
                client_gstin: selectedClientGstin,
                clientGstin: selectedClientGstin,
                client_name: activeClient.legalName,
                clientName: activeClient.legalName,
                fy: selectedFy,
                month: selectedMonth,
                auditor_name: auditHeader.auditorName,
                auditorName: auditHeader.auditorName,
                firm_name: auditHeader.firmName,
                firmName: auditHeader.firmName,
                firm_registration_no: auditHeader.firmRegistrationNo,
                firmRegistrationNo: auditHeader.firmRegistrationNo,
                membership_no: auditHeader.membershipNo,
                membershipNo: auditHeader.membershipNo,
                engagement_ref: auditHeader.engagementRef,
                engagementRef: auditHeader.engagementRef,
                period_mode: auditHeader.periodMode || 'single',
                periodMode: auditHeader.periodMode || 'single',
                selected_months: auditHeader.selectedMonths || [selectedMonth],
                selectedMonths: auditHeader.selectedMonths || [selectedMonth],
                audit_start_date: auditHeader.auditStartDate,
                auditStartDate: auditHeader.auditStartDate,
                audit_end_date: auditHeader.auditEndDate,
                auditEndDate: auditHeader.auditEndDate,
                team_members: auditHeader.teamMembers,
                teamMembers: auditHeader.teamMembers,
                audit_type: auditHeader.auditType,
                auditType: auditHeader.auditType,
                turnover_inc_gst: auditHeader.turnoverIncGst,
                turnoverIncGst: auditHeader.turnoverIncGst,
                turnover_books: auditHeader.turnoverBooks,
                turnoverBooks: auditHeader.turnoverBooks,
                turnover_gst: auditHeader.turnoverGst,
                turnoverGst: auditHeader.turnoverGst,
                turnover_variance: auditHeader.turnoverVariance,
                turnoverVariance: auditHeader.turnoverVariance,
                status: targetStatusDesc,
                audit_status: targetStatus,
                auditStatus: targetStatus,
                prepared_by: auditHeader.preparedBy,
                preparedBy: auditHeader.preparedBy,
                reviewed_by: auditHeader.reviewedBy,
                reviewedBy: auditHeader.reviewedBy,
                senior_review_notes: auditHeader.seniorReviewNotes,
                seniorReviewNotes: auditHeader.seniorReviewNotes,
                release_channel: auditHeader.releaseChannel,
                releaseChannel: auditHeader.releaseChannel,
                vouching_registers: registers,
                vouchingRegisters: registers,
                general_summary: auditHeader.generalSummary,
                generalSummary: auditHeader.generalSummary,
                metadata: {
                    ...(auditHeader.metadata || {}),
                    periodMode: auditHeader.periodMode || 'single',
                    selectedMonths: auditHeader.selectedMonths || [selectedMonth],
                    firmName: auditHeader.firmName,
                    firmRegistrationNo: auditHeader.firmRegistrationNo,
                    membershipNo: auditHeader.membershipNo,
                    engagementRef: auditHeader.engagementRef,
                    juniorSectionNotes: auditHeader.juniorSectionNotes || {},
                    partnerReleaseNote: auditHeader.partnerReleaseNote || '',
                    profitability
                }
            };

            // One request for the whole working paper: header, checklists, samples and verification commit together or not at all
            const normalizedChecklists = checklists.map(c => ({
                id: c.id,
                section_key: c.sectionKey,
                sectionKey: c.sectionKey,
                item_key: c.itemKey,
                itemKey: c.itemKey,
                item_title: c.itemTitle,
                itemTitle: c.itemTitle,
                status: c.status,
                sample_checked: c.sampleChecked,
                sampleChecked: c.sampleChecked,
                remarks: c.remarks || '',
                amount_involved: c.amountInvolved || 0,
                amountInvolved: c.amountInvolved || 0
            }));
            const workingPaper = {
                header: headerPayload,
                checklists: normalizedChecklists,
                samples: voucherSamples.map(s => ({
                    id: s.id,
                    register_key: s.registerKey,
                    registerKey: s.registerKey,
                    voucher_id: s.voucherId,
                    voucher_type: s.voucherType,
                    voucher_number: s.voucherNumber,
                    date: s.date,
                    party_name: s.partyName,
                    amount: s.amount,
                    sampling_rule: s.samplingRule,
                    stratum: s.stratum,
                    status: s.status,
                    auditor_remarks: s.auditorRemarks,
                    supporting_doc_ref: s.supportingDocRef,
                    verified_by: s.verifiedBy,
                    verified_at: s.verifiedAt
                })),
                verification: {
                    sales: verification.sales,
                    sales_reco_data: verification.sales,
                    purchase: verification.purchase,
                    purchase_reco_data: verification.purchase,
                    journal: verification.journal,
                    journal_reco_data: verification.journal,
                    bankLoans: verification.bankLoans,
                    bank_loan_data: verification.bankLoans,
                    rocLoans: verification.rocLoans,
                    roc_loan_data: verification.rocLoans,
                    cashCompliance: verification.cashCompliance,
                    cash_compliance_data: verification.cashCompliance,
                    labor: verification.labor,
                    statutory_compliance_data: verification.labor
                }
            };
            await requireOk(await safeApiFetch(`/api/monthly-audits/${encodeURIComponent(auditHeader.id)}/save-working-paper`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(workingPaper)
            }), 'Working paper save');

            const exportBundle: MonthlyAuditExportBundle = {
                header: auditHeader,
                registers,
                checklists,
                verification,
                observations,
                pendingPoints,
                profitability
            };

            const base64Payload = generateMonthlyAuditBase64(exportBundle, { checkExtras });
            const dirRes = await requireOk(await safeApiFetch(`/api/monthly-audits/${encodeURIComponent(auditHeader.id)}/save-directory`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(base64Payload)
            }), 'Client folder save');

            if (dirRes.ok && showNotification) {
                const dirData = await dirRes.json();
                toast.success('Working Paper saved to SQLite and Auto-Saved to client directory!', {
                    description: dirData.savedPath ? `Saved to: ${dirData.savedPath}` : undefined
                });
            } else if (showNotification) {
                toast.success('Working Paper saved successfully');
            }

            setMonthStatuses(prev => ({
                ...prev,
                [selectedMonth]: targetStatus
            }));
            savedWorkingPaperRef.current = serializeWorkingPaperRef.current();
            return true;
        } catch (err: any) {
            if (showNotification) {
                toast.error(`Error saving working paper: ${err.message}`);
            }
            return false;
        } finally {
            setIsSaving(false);
        }
    };

    // Signature leaves out reviewedBy/preparedBy, which are filled in automatically on load
    serializeWorkingPaperRef.current = () => JSON.stringify({
        header: { ...auditHeader, reviewedBy: '', preparedBy: '' },
        checklists, verification, observations, pendingPoints, registers, profitability,
    });

    useEffect(() => {
        if (!captureBaselineRef.current) return;
        captureBaselineRef.current = false;
        savedWorkingPaperRef.current = serializeWorkingPaperRef.current();
    });

    // Unsaved-changes source: "Save and switch" runs handleSaveAudit; "Don't save" resets the baseline
    useEffect(() => registerUnsavedSource('monthly-audit', {
        label: `Monthly audit working paper (${selectedMonth} ${selectedFy})`,
        isDirty: () => cashScanUnsaved || (savedWorkingPaperRef.current !== null && serializeWorkingPaperRef.current() !== savedWorkingPaperRef.current),
        save: () => handleSaveAudit(true),
        discard: () => { savedWorkingPaperRef.current = serializeWorkingPaperRef.current(); },
    }), [cashScanUnsaved, selectedMonth, selectedFy, handleSaveAudit]);

    // Saves the audit after a remark change; runs after the render that holds the new remark
    useEffect(() => {
        if (remarkSaveTick > 0) handleSaveAudit(true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [remarkSaveTick]);

    // ─── Global Ctrl+S Hotkey Handler ──────────────────────────────────────────
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                handleSaveAudit();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [auditHeader, checklists, registers, verification, observations, pendingPoints]);

    // ─── Maker-Checker Review Transitions (with Firebase Cloud Remote Sync) ───
    const handleOpenSubmitReviewModal = () => {
        if (!selectedClientGstin || selectedClientGstin.trim() === '' || activeClient.legalName === 'No Client Selected') {
            toast.error('Please select or add a client first before submitting for review.', {
                action: {
                    label: 'Add Client',
                    onClick: () => setIsAddClientModalOpen(true)
                }
            });
            setIsAddClientModalOpen(true);
            return;
        }

        if (!auditHeader.preparedBy || !auditHeader.preparedBy.trim()) {
            const userTitle = getLoggedInUserTitle();
            if (userTitle) {
                setAuditHeader(prev => ({ ...prev, preparedBy: userTitle }));
            }
        }
        if (auditHeader.reviewedBy && auditHeader.reviewedBy.trim()) {
            setSelectedSenior(auditHeader.reviewedBy.trim());
        } else if (auditHeader.partnerName && auditHeader.partnerName.trim()) {
            setSelectedSenior(auditHeader.partnerName.trim());
        } else if (cloudSeniors.length > 0 && cloudSeniors[0].name) {
            setSelectedSenior(cloudSeniors[0].name);
        } else if (availableSeniorOptions.length > 0) {
            setSelectedSenior(availableSeniorOptions[0]);
        } else {
            setSelectedSenior('');
        }
        setSubmitReviewModalOpen(true);
    };

    const handleConfirmSubmitForReview = async () => {
        if (!selectedClientGstin || selectedClientGstin.trim() === '' || activeClient.legalName === 'No Client Selected') {
            toast.error('Cannot submit: Please select or add a client first.');
            setIsAddClientModalOpen(true);
            return;
        }

        const finalSenior = selectedSenior === '__custom__' ? customSeniorName.trim() : selectedSenior;
        if (!finalSenior) {
            toast.error('Please specify a Senior Partner / Reviewer');
            return;
        }

        try {
            setIsSubmittingCloud(true);
            const apiBase = getApiBase();
            const juniorName = auditHeader.preparedBy || 'Junior Article';

            // 1. Update Local Backend (SQLite)
            const res = await requireOk(await safeApiFetch(`/api/monthly-audits/${encodeURIComponent(auditHeader.id)}/submit-review`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    preparedBy: juniorName,
                    reviewedBy: finalSenior,
                    notes: submissionNotes,
                    priority: reviewPriority
                })
            }), 'Submit for review');

            // 2. Broadcast to Firebase Cloud Firestore for Remote Senior Notification
            await submitAuditForSeniorReviewInFirebase({
                clientGstin: selectedClientGstin,
                fy: selectedFy,
                month: selectedMonth,
                clientName: activeClient.legalName,
                preparedBy: juniorName,
                reviewedBy: finalSenior,
                submissionNotes,
                priority: reviewPriority,
                turnoverBooks: auditHeader.turnoverBooks,
                turnoverGst: auditHeader.turnoverGst,
                observationsCount: observations.length,
                criticalObsCount: observations.filter(o => o.severity === 'Critical').length,
                pendingPointsCount: pendingPoints.length
            });

            toast.success(`Audit submitted to ${finalSenior} via Firebase Cloud!`);
            setAuditHeader(prev => ({
                ...prev,
                auditStatus: 'SUBMITTED_FOR_REVIEW',
                reviewedBy: finalSenior,
                preparedBy: juniorName,
                generalSummary: submissionNotes
            }));
            setSubmitReviewModalOpen(false);
            await handleSaveAudit(false);
        } catch (err: any) {
            toast.error(`Cloud submission failed: ${err.message}`);
        } finally {
            setIsSubmittingCloud(false);
        }
    };

    const handleApprove = async () => {
        if (!isSeniorUser) { toast.error('Only a Senior CA Partner can sign off this audit.'); return; }
        const toastId = toast.loading('Accepting & signing off audit...');
        try {
            const apiBase = getApiBase();
            const seniorName = auditHeader.reviewedBy || selectedSenior || (activeSeniorReviewer !== 'ALL' ? activeSeniorReviewer : '') || 'Senior CA Partner';
            const notes = 'Audit working papers verified and approved for client release.';
            // Reviewer identity is the signed-in user, the same name the server records
            const sessionUser = String(getSessionUserFromToken()?.username || '').trim() || seniorName;

            const targetGstin = (selectedClientGstin || auditHeader.clientGstin || '').trim();
            const targetFy = (selectedFy || auditHeader.fy || '2026-27').trim();
            const targetMonth = (selectedMonth || auditHeader.month || 'April').trim();

            if (!targetGstin) {
                toast.error('Cannot sign off: Missing client GSTIN.', { id: toastId });
                return;
            }

            // 1. Update Local SQLite Backend (must succeed before the audit is marked approved)
            await requireOk(await safeApiFetch(`/api/monthly-audits/${encodeURIComponent(auditHeader.id)}/senior-review`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'APPROVE',
                    reviewedBy: seniorName,
                    seniorReviewNotes: notes,
                    clientGstin: targetGstin,
                    fy: targetFy,
                    month: targetMonth
                })
            }), 'Senior review');

            // 2. Sync Approval to Firebase Cloud with a 3.5s timeout guarantee
            const fbPromise = approveAuditInFirebase({
                clientGstin: targetGstin,
                fy: targetFy,
                month: targetMonth,
                reviewedBy: seniorName,
                seniorReviewNotes: notes
            });
            const cloudState = await waitForCloud(fbPromise);
            await setCloudSyncState(auditHeader.id, cloudState !== 'synced');

            setAuditHeader(prev => ({
                ...prev,
                auditStatus: 'APPROVED',
                reviewedBy: sessionUser,
                reviewedAt: Date.now()
            }));

            // Remove from local pending queue
            setPendingReviewsQueue(prev => prev.filter(p =>
                !(
                    ((p.clientGstin || (p as any).client_gstin) === targetGstin || (p.clientGstin || (p as any).client_gstin) === selectedClientGstin) &&
                    p.fy === targetFy &&
                    p.month === targetMonth
                )
            ));

            if (cloudState === 'synced') {
                toast.success('Accepted & signed off: saved in the cloud and on this PC.', { id: toastId });
            } else {
                toast.warning('Signed off on this PC. Cloud sync is not confirmed, so the cloud copy may be out of date.', { id: toastId });
            }
            await handleSaveAudit(false, 'APPROVED');
        } catch (err: any) {
            toast.error(`Approval failed: ${err.message}`, { id: toastId });
        }
    };

    const handleRequestRevision = async () => {
        if (!isSeniorUser) {
            toast.error('Permission Denied: Only designated Senior CA Partners can request revisions.');
            return;
        }
        try {
            const apiBase = getApiBase();
            const seniorName = auditHeader.reviewedBy || selectedSenior || 'Senior Partner, CA';
            const finalNotes = `[${revisionSeverity.toUpperCase()}] [${revisionSection}]\n${revisionNotes.trim()}`;

            // 1. Update Local SQLite Backend
            const res = await requireOk(await safeApiFetch(`/api/monthly-audits/${encodeURIComponent(auditHeader.id)}/senior-review`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'REQUEST_REVISION',
                    reviewedBy: seniorName,
                    reviewed_by: seniorName,
                    reviewNotes: finalNotes,
                    seniorReviewNotes: finalNotes,
                    senior_review_notes: finalNotes
                })
            }), 'Revision request');

            // 2. Sync Revision Request to Firebase Cloud
            await requestRevisionInFirebase({
                clientGstin: selectedClientGstin,
                fy: selectedFy,
                month: selectedMonth,
                reviewedBy: seniorName,
                revisionNotes: finalNotes
            });

            if (res.ok) {
                toast.info('Revision requested in Firebase Cloud. Working paper unlocked for Junior edits.');
                setAuditHeader(prev => ({
                    ...prev,
                    auditStatus: 'REVISION_REQUESTED',
                    seniorReviewNotes: finalNotes
                }));
                setRevisionModalOpen(false);
                setRevisionNotes('');
                await handleSaveAudit(false);
            }
        } catch (err: any) {
            toast.error(`Revision request failed: ${err.message}`);
        }
    };

    const handleReleaseToClient = async () => {
        if (!isSeniorUser) { toast.error('Only a Senior CA Partner can release this report.'); return; }
        try {
            const apiBase = getApiBase();
            const parties = releaseParties();
            if (!parties) return;
            const resolvedClientName = parties.clientName;
            const resolvedGstin = parties.gstin;
            const resolvedPartner = parties.partner;

            // Save first (still APPROVED) so the server release check and the PDF read the same data
            if (!(await handleSaveAudit(false))) { toast.error('Release stopped: the working paper could not be saved.'); return; }

            // Release copy: drawn as released; Reviewed by stays the stored reviewer
            const releasedHeader = releaseCopyHeader(auditHeader, String(getSessionUserFromToken()?.username || ''));
            const exportBundle: MonthlyAuditExportBundle = {
                header: {
                    ...releasedHeader,
                    clientName: resolvedClientName,
                    clientGstin: resolvedGstin,
                    auditorName: resolvedPartner
                },
                registers,
                checklists,
                verification,
                observations,
                pendingPoints,
                profitability
            };
            const base64Data = generateMonthlyAuditBase64(exportBundle, { checkExtras });
            const pdfData = await generateMonthlyAuditPdfAsync(exportBundle, { autoDownload: false, checkExtras });

            const res = await requireOk(await safeApiFetch(`/api/monthly-audits/${encodeURIComponent(auditHeader.id)}/release-client`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    releasedBy: auditHeader.reviewedBy || 'Senior Partner, CA',
                    released_by: auditHeader.reviewedBy || 'Senior Partner, CA',
                    channel: releaseChannel,
                    workbookBase64: base64Data.workbookBase64,
                    filename: base64Data.filename,
                    pdfBase64: pdfData.base64,
                    pdfFilename: pdfData.fileName,
                    clientName: activeClient.legalName,
                    client_name: activeClient.legalName,
                    gstin: selectedClientGstin,
                    client_gstin: selectedClientGstin,
                    fy: selectedFy,
                    month: selectedMonth
                })
            }), 'Release to client');

            // The server has written RELEASED: mark the page now, so a hung cloud call cannot leave it APPROVED
            setAuditHeader(prev => ({
                ...prev,
                auditStatus: 'RELEASED',
                releasedAt: releasedHeader.releasedAt,
                releasedBy: releasedHeader.releasedBy,
                releaseChannel
            }));

            // Sync to Firebase Cloud
            await releaseAuditInFirebase({
                clientGstin: selectedClientGstin,
                fy: selectedFy,
                month: selectedMonth,
                releasedBy: auditHeader.reviewedBy || 'Senior Partner, CA',
                releaseChannel
            });

            if (res.ok) {
                const data = await res.json();
                toast.success('Monthly Audit Report released to client in Cloud & Local Archive!', {
                    description: `Auto-saved to: ${data.savedPath || 'Client Directory'}`
                });
                setReleaseModalOpen(false);
                await handleSaveAudit(false, 'RELEASED');
            }
        } catch (err: any) {
            toast.error(`Release failed: ${err.message}`);
        }
    };

    // ─── Observations Management ───────────────────────────────────────────────
    const handleAddObservation = async () => {
        if (!newObs.title.trim()) {
            toast.warning('Observation title is required');
            return;
        }

        const obsItem: AuditObservationItem = {
            id: `OBS_${Date.now()}`,
            auditId: auditHeader.id,
            clientGstin: selectedClientGstin,
            sectionKey: newObs.sectionKey,
            title: newObs.title,
            description: newObs.description,
            severity: newObs.severity,
            riskCategory: newObs.riskCategory,
            financialExposure: Number(newObs.financialExposure) || 0,
            voucherRef: newObs.voucherRef,
            auditorRecommendation: newObs.auditorRecommendation,
            status: 'Open',
            createdAt: Date.now(),
            updatedAt: Date.now()
        };

        try {
            await safeApiFetch(`/api/monthly-audits/${encodeURIComponent(auditHeader.id)}/observations`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...obsItem,
                    obsId: obsItem.id,
                    client_gstin: selectedClientGstin,
                    section_key: newObs.sectionKey,
                    risk_category: newObs.riskCategory,
                    financial_exposure: Number(newObs.financialExposure) || 0,
                    voucher_ref: newObs.voucherRef,
                    auditor_recommendation: newObs.auditorRecommendation
                })
            });
            setObservations(prev => [obsItem, ...prev]);
            setNewObs({
                sectionKey: newObs.sectionKey, // retain selected section for fast sequential entry
                title: '',
                description: '',
                severity: newObs.severity, // retain selected severity
                riskCategory: newObs.riskCategory,
                financialExposure: 0,
                voucherRef: '',
                auditorRecommendation: ''
            });
            toast.success('Observation recorded');
        } catch (err: any) {
            toast.error(`Failed to add observation: ${err.message}`);
        }
    };

    const handleUpdateObservationResponse = async (obsId: string, responseText: string) => {
        const targetObs = observations.find(o => o.id === obsId);
        if (!targetObs || targetObs.managementResponse === responseText) return;

        try {
            await safeApiFetch(`/api/monthly-audits/${encodeURIComponent(auditHeader.id)}/observations`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...targetObs,
                    obsId: targetObs.id,
                    client_gstin: selectedClientGstin,
                    section_key: targetObs.sectionKey,
                    risk_category: targetObs.riskCategory,
                    financial_exposure: Number(targetObs.financialExposure) || 0,
                    voucher_ref: targetObs.voucherRef,
                    auditor_recommendation: targetObs.auditorRecommendation,
                    management_response: responseText,
                    managementResponse: responseText
                })
            });
            setObservations(prev => prev.map(o => o.id === obsId ? { ...o, managementResponse: responseText } : o));
            toast.success('Management response saved');
        } catch (err: any) {
            toast.error(`Failed to update response: ${err.message}`);
        }
    };

    const handleDeleteObservation = async (obsId: string) => {
        try {
            await safeApiFetch(`/api/monthly-audits/${encodeURIComponent(auditHeader.id)}/observations/${encodeURIComponent(obsId)}`, {
                method: 'DELETE'
            });
            setObservations(prev => prev.filter(o => o.id !== obsId));
            toast.success('Observation removed');
        } catch (err: any) {
            toast.error(`Failed to delete observation: ${err.message}`);
        }
    };

    const handlePromoteToPendingPoint = async (obs: AuditObservationItem) => {
        const pointItem: AuditPendingPointItem = {
            id: `PEND_${Date.now()}`,
            clientGstin: selectedClientGstin,
            clientName: activeClient.legalName,
            originAuditId: auditHeader.id,
            originFy: selectedFy,
            originMonth: selectedMonth,
            pointTitle: obs.title,
            pointDescription: obs.description,
            category: obs.riskCategory || 'Audit Scrutiny',
            severity: obs.severity === 'Info' ? 'Low' : obs.severity,
            status: 'Pending',
            assignedTo: 'Accountant / Tax Team',
            targetDate: 'Immediate',
            resolutionRemarks: obs.auditorRecommendation,
            createdAt: Date.now(),
            updatedAt: Date.now()
        };

        try {
            await safeApiFetch('/api/audit-pending-points', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...pointItem,
                    client_gstin: selectedClientGstin,
                    client_name: activeClient.legalName,
                    origin_audit_id: auditHeader.id,
                    origin_fy: selectedFy,
                    origin_month: selectedMonth,
                    point_title: obs.title,
                    point_description: obs.description,
                    assigned_to: 'Accountant / Tax Team',
                    target_date: 'Immediate',
                    resolution_remarks: obs.auditorRecommendation
                })
            });
            setPendingPoints(prev => [pointItem, ...prev]);
            toast.success('Observation promoted to Cross-Month Work Pending List!');
        } catch (err: any) {
            toast.error(`Promotion failed: ${err.message}`);
        }
    };

    // ─── Pending Points Resolution ─────────────────────────────────────────────
    const handleUpdatePendingPoint = async () => {
        if (!selectedPendingPoint) return;
        try {
            const payload = {
                status: resolveStatus,
                resolutionRemarks: resolveRemarks,
                resolution_remarks: resolveRemarks,
                resolvedInMonth: resolveStatus === 'Cleared' ? selectedMonth : undefined,
                resolved_in_month: resolveStatus === 'Cleared' ? selectedMonth : undefined,
                verifiedBy: resolveStatus === 'Cleared' ? (auditHeader.reviewedBy || 'Senior Auditor') : undefined,
                verified_by: resolveStatus === 'Cleared' ? (auditHeader.reviewedBy || 'Senior Auditor') : undefined
            };

            await safeApiFetch(`/api/audit-pending-points/${encodeURIComponent(selectedPendingPoint.id)}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            setPendingPoints(prev => prev.map(p =>
                p.id === selectedPendingPoint.id
                    ? {
                        ...p,
                        status: resolveStatus,
                        resolutionRemarks: resolveRemarks,
                        resolvedInMonth: resolveStatus === 'Cleared' ? selectedMonth : p.resolvedInMonth,
                        verifiedBy: resolveStatus === 'Cleared' ? (auditHeader.reviewedBy || 'Senior Auditor') : p.verifiedBy
                    }
                    : p
            ));

            setResolveModalOpen(false);
            setSelectedPendingPoint(null);
            setResolveRemarks('');
            toast.success('Pending Point updated successfully');
        } catch (err: any) {
            toast.error(`Resolution update failed: ${err.message}`);
        }
    };

    // Shared data file: the same bundle the website exports and imports (shared Monthly Audit folder format).
    const handleExportDataFile = async () => {
        try {
            const res = await safeApiFetch('/api/monthly-audits/export-bundle');
            if (!res.ok) throw new Error(`Export failed (${res.status})`);
            const blob = new Blob([JSON.stringify(await res.json(), null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `finpulse-monthly-audit-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
            toast.success('Data file exported');
        } catch (err: any) {
            toast.error(err.message || 'Export failed');
        }
    };

    const handleImportDataFile = async (file: File) => {
        try {
            const body = JSON.parse(await file.text());
            const res = await safeApiFetch('/api/monthly-audits/import-bundle', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) throw new Error(data.error || `Import failed (${res.status})`);
            toast.success('Data file imported');
        } catch (err: any) {
            toast.error(err.message || 'This file could not be imported');
        }
    };

    const pickDataFile = () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.onchange = () => {
            const file = input.files?.[0];
            if (file) void handleImportDataFile(file);
        };
        input.click();
    };

    // ─── Instant Zero-Merge Excel Export ────────────────────────────────────────
    const handleDownloadExcel = () => {
        const bundle: MonthlyAuditExportBundle = {
            header: auditHeader,
            registers,
            checklists,
            verification,
            observations,
            pendingPoints,
            profitability
        };
        exportMonthlyAuditToExcel(bundle, undefined, { checkExtras });
        toast.success('Zero-Merge Excel Working Paper downloaded!');
    };

    // ─── Professional Corporate PDF Export ─────────────────────────────────────
    const handleDownloadPdf = async () => {
        const parties = releaseParties();
        if (!parties) return;
        const resolvedClientName = parties.clientName;
        const resolvedGstin = parties.gstin;
        const resolvedPartner = parties.partner;

        const bundle: MonthlyAuditExportBundle = {
            header: {
                ...auditHeader,
                clientName: resolvedClientName,
                clientGstin: resolvedGstin,
                auditorName: resolvedPartner
            },
            registers,
            checklists,
            verification,
            observations,
            pendingPoints,
            profitability
        };
        try {
            await exportMonthlyAuditToPdfAsync(bundle, { checkExtras });
            toast.success('Corporate Executive Audit Report (PDF) downloaded!');
        } catch {
            toast.error('Could not generate the PDF report. Please try again.');
        }
    };

    // ─── Tally SA 530 Voucher Sampling Handlers (Approach A) ───────────────────
    const handlePullAndSampleFromTally = async () => {
        setIsSamplingTally(true);
        try {
            const res = await pullAndSampleFromTally({
                auditId: auditHeader.id,
                clientGstin: selectedClientGstin,
                clientName: activeClient.legalName,
                fy: selectedFy,
                month: selectedMonth,
                existingRegisters: registers,
                existingSamples: voucherSamples
            });

            setRegisters(res.updatedRegisters);
            setVoucherSamples(res.samples);

            // Automatically persist to SQLite DB backend
            try {
                await safeApiFetch(`/api/monthly-audits/${encodeURIComponent(auditHeader.id)}/samples/batch`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        replaceAll: true,
                        samples: res.samples.map(s => ({
                            id: s.id,
                            register_key: s.registerKey,
                            voucher_id: s.voucherId,
                            voucher_type: s.voucherType,
                            voucher_number: s.voucherNumber,
                            date: s.date,
                            party_name: s.partyName,
                            amount: s.amount,
                            sampling_rule: s.samplingRule,
                            stratum: s.stratum,
                            status: s.status,
                            auditor_remarks: s.auditorRemarks,
                            supporting_doc_ref: s.supportingDocRef,
                            verified_by: s.verifiedBy,
                            verified_at: s.verifiedAt
                        }))
                    })
                });
            } catch (saveErr) {
                console.warn('[Voucher Sampling] Backend save error:', saveErr);
            }

            if (res.isOnline) {
                toast.success('Live Tally Vouchers Pulled & Sampled!', {
                    description: `Extracted live vouchers from Port 9000. Generated ${res.totalSampleCount} SA 530 samples.`
                });
            } else {
                toast.info('Tally Port 9000 Offline — Demo Mode Active', {
                    description: `Generated ${res.totalSampleCount} simulated test samples across all 5 registers for ${selectedMonth} ${selectedFy}.`
                });
            }
        } catch (err: any) {
            toast.error(`Sampling failed: ${err.message}`);
        } finally {
            setIsSamplingTally(false);
        }
    };

    const handleUpdateSampleStatus = async (sampleId: string, status: AuditVoucherSample['status']) => {
        const userTitle = getLoggedInUserTitle() || 'Auditor';
        setVoucherSamples(prev => prev.map(s => {
            if (s.id === sampleId) {
                return {
                    ...s,
                    status,
                    verifiedBy: status === 'Verified' ? userTitle : s.verifiedBy,
                    verifiedAt: status === 'Verified' ? Date.now() : s.verifiedAt
                };
            }
            return s;
        }));

        try {
            await safeApiFetch(`/api/monthly-audits/${encodeURIComponent(auditHeader.id)}/samples/${encodeURIComponent(sampleId)}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    status,
                    verified_by: status === 'Verified' ? userTitle : undefined
                })
            });
        } catch (err) {
            console.warn('[Update Sample Status] Error:', err);
        }
    };

    const handleUpdateSampleRemarks = (sampleId: string, remarks: string) => {
        setVoucherSamples(prev => prev.map(s => s.id === sampleId ? { ...s, auditorRemarks: remarks } : s));
    };

    const handleUpdateSampleDocRef = (sampleId: string, ref: string) => {
        setVoucherSamples(prev => prev.map(s => s.id === sampleId ? { ...s, supportingDocRef: ref } : s));
    };

    const handleMarkAllFilteredVerified = async () => {
        const userTitle = getLoggedInUserTitle() || 'Auditor';
        const filteredIds = new Set(
            voucherSamples
                .filter(s => activeSampleRegisterKey === 'all' || s.registerKey === activeSampleRegisterKey)
                .map(s => s.id)
        );

        setVoucherSamples(prev => prev.map(s => {
            if (filteredIds.has(s.id)) {
                return { ...s, status: 'Verified', verifiedBy: userTitle, verifiedAt: Date.now() };
            }
            return s;
        }));

        toast.success(`Marked all ${filteredIds.size} samples as Verified`);
    };

    const handlePushSampleToObservation = async (sample: AuditVoucherSample) => {
        const obsId = `OBS_${Date.now()}`;
        const exposure = Number(sample.amount) || 0;
        const newFinding: AuditObservationItem = {
            id: obsId,
            auditId: auditHeader.id,
            clientGstin: selectedClientGstin,
            sectionKey: sample.registerKey === 'sales' ? 'sales' : (sample.registerKey === 'purchase' ? 'purchase' : 'journal'),
            title: `Vouching Query: ${sample.voucherType} #${sample.voucherNumber} (${sample.partyName})`,
            description: `Audit sample scrutiny under ${sample.samplingRule} (${sample.stratum || 'General'}). Auditor remark: ${sample.auditorRemarks || 'Supporting documentation / tax discrepancy under audit scrutiny.'}`,
            severity: exposure >= 100000 ? 'High' : 'Medium',
            riskCategory: sample.registerKey === 'sales' ? 'GST Outward' : (sample.registerKey === 'purchase' ? 'ITC Blocked/Eligibility' : 'Internal Controls'),
            financialExposure: exposure,
            voucherRef: `${sample.voucherType} #${sample.voucherNumber} Dt: ${sample.date}`,
            auditorRecommendation: 'Obtain vendor confirmation, e-way bill / physical GRN, and reconcile with GST returns.',
            status: 'Open',
            createdAt: Date.now(),
            updatedAt: Date.now()
        };

        setObservations(prev => [newFinding, ...prev]);

        try {
            await safeApiFetch(`/api/monthly-audits/${encodeURIComponent(auditHeader.id)}/observations`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...newFinding,
                    obsId: newFinding.id,
                    client_gstin: selectedClientGstin,
                    section_key: newFinding.sectionKey,
                    risk_category: newFinding.riskCategory,
                    financial_exposure: newFinding.financialExposure,
                    voucher_ref: newFinding.voucherRef,
                    auditor_recommendation: newFinding.auditorRecommendation
                })
            });
            toast.success(`Created observation for voucher ${sample.voucherNumber}`, {
                description: 'Finding linked to Section 4. Current Period Observations'
            });
        } catch (err: any) {
            toast.error(`Could not save observation: ${err.message}`);
        }
    };

    const handleExportSamplingExcel = () => {
        try {
            exportVoucherSamplesToExcel(
                voucherSamples,
                registers,
                activeClient.legalName,
                `${selectedMonth} ${selectedFy}`
            );
            toast.success('Downloaded SA 530 Voucher Samples Excel Paper (Zero-Merge)');
        } catch (err: any) {
            toast.error(`Export failed: ${err.message}`);
        }
    };

    // ─── Permissions Logic ─────────────────────────────────────────────────────
    const isJuniorAllowedToEdit = canJuniorEdit(auditHeader.auditStatus);
    const isSeniorReviewAllowed = auditHeader.auditStatus !== 'APPROVED';
    const isReleaseAllowed = canReleaseToClient(auditHeader.auditStatus);

    // ─── 5 Core Registers Vouching Scope Checklist Section Renderer ────────────
    const renderVouchingScopeSection = () => {
        const shownRegisters = registers.filter(r => r.key !== 'bank_loans');
        const totalPopCount = shownRegisters.reduce((sum, r) => sum + (Number(r.totalVouchers) || 0), 0);
        const totalSampleCount = voucherSamples.length;
        const totalAuditedVal = shownRegisters.reduce((sum, r) => sum + (Number(r.auditedAmount) || 0), 0);
        const totalVerifiedCount = voucherSamples.filter(s => s.status === 'Verified').length;
        const totalQueryCount = voucherSamples.filter(s => s.status === 'Query Raised').length;
        const totalDocMissingCount = voucherSamples.filter(s => s.status === 'Document Missing').length;

        const filteredSamples = voucherSamples.filter(s => {
            const matchesReg = activeSampleRegisterKey === 'all' || s.registerKey === activeSampleRegisterKey;
            const matchesStatus = sampleStatusFilter === 'all' || s.status === sampleStatusFilter;
            const query = sampleSearchQuery.trim().toLowerCase();
            const matchesQuery = !query ||
                (s.partyName && s.partyName.toLowerCase().includes(query)) ||
                (s.voucherNumber && s.voucherNumber.toLowerCase().includes(query)) ||
                (s.voucherType && s.voucherType.toLowerCase().includes(query)) ||
                (s.auditorRemarks && s.auditorRemarks.toLowerCase().includes(query)) ||
                String(s.amount).includes(query);
            return matchesReg && matchesStatus && matchesQuery;
        });

        return (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-3 mb-2">
                    <div>
                        <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                            <Layers className="w-4 h-4 text-indigo-600" />
                            <span>3. 4 Core Registers Vouching Scope Checklist</span>
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Substantive audit sampling framework under ICAI Standards (SA 530) across 4 core business registers
                        </p>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-mono text-indigo-700 bg-indigo-50 px-2.5 py-1.5 rounded-lg border border-indigo-200 font-bold uppercase tracking-wider">
                            ICAI SA 530 Sampling
                        </span>

                        {/* Pull & Sample from Tally Button */}
                        <button
                            type="button"
                            onClick={handlePullAndSampleFromTally}
                            disabled={isSamplingTally || !isJuniorAllowedToEdit}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
                            title="Connects to Tally Prime Port 9000, pulls register vouchers, and runs ICAI SA 530 sampling"
                        >
                            <RotateCcw className={`w-3.5 h-3.5 ${isSamplingTally ? 'animate-spin' : ''}`} />
                            <span>{isSamplingTally ? 'Sampling from Tally...' : 'Pull & Sample from Tally'}</span>
                        </button>

                        {/* View Samples Drawer Button */}
                        <button
                            type="button"
                            onClick={() => {
                                setActiveSampleRegisterKey('all');
                                setSampleDrawerOpen(true);
                            }}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition border border-slate-200 shadow-2xs cursor-pointer"
                        >
                            <Eye className="w-3.5 h-3.5 text-slate-600" />
                            <span>View Samples ({voucherSamples.length})</span>
                        </button>

                        {/* Export SA 530 Excel */}
                        <button
                            type="button"
                            onClick={handleExportSamplingExcel}
                            disabled={voucherSamples.length === 0}
                            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-xl text-xs font-bold transition border border-emerald-200 cursor-pointer disabled:opacity-40"
                            title="Export SA 530 Voucher Working Papers to Zero-Merge Excel"
                        >
                            <Download className="w-3.5 h-3.5 text-emerald-600" />
                            <span className="hidden sm:inline">Export Samples</span>
                        </button>
                    </div>
                </div>

                {/* Vouching Key Metrics Ribbon */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                    <div className="space-y-0.5">
                        <span className="text-[10px] uppercase font-bold text-slate-500">Total Population</span>
                        <div className="text-sm font-bold text-slate-800 font-mono">
                            {totalPopCount.toLocaleString('en-IN')} <span className="text-[10px] text-slate-500 font-normal">vouchers</span>
                        </div>
                    </div>
                    <div className="space-y-0.5">
                        <span className="text-[10px] uppercase font-bold text-slate-500">Sample Drawn (SA 530)</span>
                        <div className="text-sm font-bold text-indigo-700 font-mono">
                            {totalSampleCount} <span className="text-[10px] text-indigo-500 font-normal">({totalPopCount > 0 ? Math.round((totalSampleCount / totalPopCount) * 100) : 0}%)</span>
                        </div>
                    </div>
                    <div className="space-y-0.5">
                        <span className="text-[10px] uppercase font-bold text-slate-500">Audited Sample Value</span>
                        <div className="text-sm font-bold text-slate-900 font-mono">
                            ₹{totalAuditedVal.toLocaleString('en-IN')}
                        </div>
                    </div>
                    <div className="space-y-0.5">
                        <span className="text-[10px] uppercase font-bold text-slate-500">Audit Scrutiny Status</span>
                        <div className="text-xs font-semibold flex items-center gap-2 flex-wrap">
                            <span className="text-emerald-700 font-mono">{totalVerifiedCount} Verified</span>
                            {totalQueryCount > 0 && <span className="text-amber-700 font-mono">({totalQueryCount} Queries)</span>}
                            {totalDocMissingCount > 0 && <span className="text-rose-700 font-mono">({totalDocMissingCount} Missing)</span>}
                        </div>
                    </div>
                </div>

                {/* Register Names Tabs Navigation */}
                <div className="flex items-center gap-1.5 border-b border-slate-200 overflow-x-auto pb-0 pt-1">
                    <button
                        type="button"
                        onClick={() => setActiveVouchingRegisterTab('all')}
                        className={`flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-t-xl transition border-b-2 whitespace-nowrap cursor-pointer ${
                            activeVouchingRegisterTab === 'all'
                                ? 'border-indigo-600 text-indigo-700 bg-indigo-50/70 shadow-2xs'
                                : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                        }`}
                    >
                        <Layers className="w-3.5 h-3.5" />
                        <span>All 5 Registers (Overview)</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-slate-200/70 text-slate-700">5</span>
                    </button>
                    {shownRegisters.map(r => {
                        const count = voucherSamples.filter(s => s.registerKey === r.key).length;
                        const verified = voucherSamples.filter(s => s.registerKey === r.key && s.status === 'Verified').length;
                        const queries = voucherSamples.filter(s => s.registerKey === r.key && s.status === 'Query Raised').length;
                        const isSelected = activeVouchingRegisterTab === r.key;
                        return (
                            <button
                                key={r.key}
                                type="button"
                                onClick={() => setActiveVouchingRegisterTab(r.key as any)}
                                className={`flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-t-xl transition border-b-2 whitespace-nowrap cursor-pointer ${
                                    isSelected
                                        ? 'border-indigo-600 text-indigo-700 bg-indigo-50/70 shadow-2xs'
                                        : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                                }`}
                            >
                                <span>{r.registerName}</span>
                                {count > 0 ? (
                                    <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
                                        isSelected ? 'bg-indigo-200/80 text-indigo-800 font-bold' : 'bg-slate-100 text-slate-600'
                                    }`}>
                                        {count}{verified > 0 ? ` (${verified}✓)` : ''}{queries > 0 ? ` (${queries}⚠️)` : ''}
                                    </span>
                                ) : null}
                            </button>
                        );
                    })}
                </div>

                {/* TAB CONTENT 1: ALL 5 REGISTERS OVERVIEW TABLE */}
                {activeVouchingRegisterTab === 'all' && (
                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[11px] border-b border-slate-200">
                                <tr>
                                    <th className="py-3 px-4 whitespace-normal break-words">Register Name</th>
                                    <th className="py-3 px-4 whitespace-normal break-words">Sampling Technique Used (SA 530)</th>
                                    <th className="py-3 px-4 whitespace-normal break-words">Sample % Checked</th>
                                    <th className="py-3 px-4 whitespace-normal break-words">Total Vouchers</th>
                                    <th className="py-3 px-4 whitespace-normal break-words">Audited Amount (₹)</th>
                                    <th className="py-3 px-4 whitespace-normal break-words">Voucher Samples</th>
                                    <th className="py-3 px-4 whitespace-normal break-words">Auditor Notes &amp; Observations</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {shownRegisters.map((r, idx) => {
                                    const regSamples = voucherSamples.filter(s => s.registerKey === r.key);
                                    const regVerifiedCount = regSamples.filter(s => s.status === 'Verified').length;
                                    const regQueryCount = regSamples.filter(s => s.status === 'Query Raised').length;

                                    return (
                                        <tr key={r.key} className="hover:bg-slate-50/80 transition-colors">
                                            <td className="py-3 px-4 font-bold text-slate-900 whitespace-normal break-words">
                                                <button
                                                    type="button"
                                                    onClick={() => setActiveVouchingRegisterTab(r.key as any)}
                                                    className="flex items-center gap-1.5 text-left text-slate-900 hover:text-indigo-600 transition font-bold group cursor-pointer"
                                                    title={`Open ${r.registerName} Tab`}
                                                >
                                                    <span>{r.registerName}</span>
                                                    <ExternalLink className="w-3 h-3 text-slate-500 group-hover:text-indigo-600 opacity-60 group-hover:opacity-100 transition" />
                                                </button>
                                            </td>
                                            <td className="py-3 px-4">
                                                <select
                                                    disabled={!isJuniorAllowedToEdit}
                                                    value={r.samplingTechnique || 'Stratified Sampling'}
                                                    onChange={(e) => {
                                                        const updated = [...shownRegisters];
                                                        updated[idx].samplingTechnique = e.target.value;
                                                        updated[idx].vouched = e.target.value.includes('100%') ? 'Yes' : 'Partial';
                                                        setRegisters(updated);
                                                    }}
                                                    className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-semibold focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition cursor-pointer max-w-full sm:w-[280px]"
                                                >
                                                    <option value="Random Selection (Simple Random Sampling)">
                                                        Random Selection (Simple Random Sampling)
                                                    </option>
                                                    <option value="Systematic Selection (Interval Sampling)">
                                                        Systematic Selection (Interval Sampling)
                                                    </option>
                                                    <option value="Stratified Sampling">
                                                        Stratified Sampling (Value-Stratified)
                                                    </option>
                                                    <option value="Monetary Unit Sampling (MUS)">
                                                        Monetary Unit Sampling (MUS)
                                                    </option>
                                                    <option value="100% Comprehensive Examination">
                                                        100% Comprehensive Examination
                                                    </option>
                                                    <option value="Haphazard Selection">
                                                        Haphazard Selection
                                                    </option>
                                                </select>
                                            </td>
                                            <td className="py-3 px-4">
                                                <input
                                                    type="text"
                                                    disabled={!isJuniorAllowedToEdit}
                                                    value={r.sampleChecked}
                                                    onChange={(e) => {
                                                        const updated = [...shownRegisters];
                                                        updated[idx].sampleChecked = e.target.value;
                                                        setRegisters(updated);
                                                    }}
                                                    className="bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-xs text-slate-900 font-mono w-28 focus:outline-none"
                                                />
                                            </td>
                                            <td className="py-3 px-4">
                                                <input
                                                    type="number"
                                                    disabled={!isJuniorAllowedToEdit}
                                                    value={r.totalVouchers}
                                                    onChange={(e) => {
                                                        const updated = [...shownRegisters];
                                                        updated[idx].totalVouchers = Number(e.target.value) || 0;
                                                        setRegisters(updated);
                                                    }}
                                                    className="bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-xs text-slate-900 font-mono w-24 focus:outline-none"
                                                />
                                            </td>
                                            <td className="py-3 px-4">
                                                <input
                                                    type="number"
                                                    disabled={!isJuniorAllowedToEdit}
                                                    value={r.auditedAmount}
                                                    onChange={(e) => {
                                                        const updated = [...shownRegisters];
                                                        updated[idx].auditedAmount = Number(e.target.value) || 0;
                                                        setRegisters(updated);
                                                    }}
                                                    className="bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-xs text-slate-900 font-mono w-32 focus:outline-none"
                                                />
                                            </td>
                                            <td className="py-3 px-4">
                                                {regSamples.length > 0 ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => setActiveVouchingRegisterTab(r.key as any)}
                                                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition shadow-2xs cursor-pointer"
                                                        title={`Inspect ${regSamples.length} sampled vouchers in ${r.registerName} Tab`}
                                                    >
                                                        <Eye className="w-3 h-3" />
                                                        <span>{regSamples.length} Samples</span>
                                                        <span className="text-[10px] text-emerald-600 font-mono font-normal">({regVerifiedCount}✓)</span>
                                                        {regQueryCount > 0 && <span className="text-[10px] text-amber-600 font-mono font-bold">({regQueryCount}⚠️)</span>}
                                                    </button>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={handlePullAndSampleFromTally}
                                                        disabled={isSamplingTally || !isJuniorAllowedToEdit}
                                                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-500 hover:text-indigo-600 hover:bg-slate-50 border border-dashed border-slate-300 transition cursor-pointer"
                                                    >
                                                        <Zap className="w-3 h-3 text-amber-500" />
                                                        <span>Pull Samples</span>
                                                    </button>
                                                )}
                                            </td>
                                            <td className="py-3 px-4">
                                                <input
                                                    type="text"
                                                    disabled={!isJuniorAllowedToEdit}
                                                    value={r.remarks}
                                                    onChange={(e) => {
                                                        const updated = [...shownRegisters];
                                                        updated[idx].remarks = e.target.value;
                                                        setRegisters(updated);
                                                    }}
                                                    className="bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-xs text-slate-900 w-full focus:outline-none"
                                                    placeholder="Vouching notes..."
                                                />
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}

                {/* TAB CONTENT 2: SPECIFIC REGISTER FOCUSED WORKING PAPER VIEW */}
                {activeVouchingRegisterTab !== 'all' && (() => {
                    const activeReg = shownRegisters.find(r => r.key === activeVouchingRegisterTab) || shownRegisters[0];
                    const activeRegIdx = shownRegisters.findIndex(r => r.key === activeVouchingRegisterTab);
                    const regVouchers = voucherSamples.filter(s => s.registerKey === activeVouchingRegisterTab);
                    const regVerified = regVouchers.filter(s => s.status === 'Verified').length;
                    const regQueries = regVouchers.filter(s => s.status === 'Query Raised').length;
                    const regMissing = regVouchers.filter(s => s.status === 'Document Missing').length;

                    const regFilteredVouchers = regVouchers.filter(s => {
                        const matchesStatus = sampleStatusFilter === 'all' || s.status === sampleStatusFilter;
                        const query = sampleSearchQuery.trim().toLowerCase();
                        const matchesQuery = !query ||
                            (s.partyName && s.partyName.toLowerCase().includes(query)) ||
                            (s.voucherNumber && s.voucherNumber.toLowerCase().includes(query)) ||
                            (s.voucherType && s.voucherType.toLowerCase().includes(query)) ||
                            (s.auditorRemarks && s.auditorRemarks.toLowerCase().includes(query)) ||
                            String(s.amount).includes(query);
                        return matchesStatus && matchesQuery;
                    });

                    return (
                        <div className="space-y-4 animate-fade-in">
                            {/* Focused Register Substantive Parameters Card */}
                            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/90 space-y-3">
                                <div className="flex items-center justify-between flex-wrap gap-2">
                                    <div className="flex items-center gap-2">
                                        <h3 className="text-sm font-bold text-slate-900 uppercase">
                                            {activeReg.registerName} — Substantive Audit Working Paper
                                        </h3>
                                        <span className="text-[10px] font-mono text-indigo-700 bg-indigo-100 px-2 py-0.5 rounded font-bold uppercase">
                                            {activeReg.samplingTechnique || 'Stratified Sampling'}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setActiveVouchingRegisterTab('all')}
                                            className="px-2.5 py-1 text-xs font-semibold text-slate-600 hover:text-indigo-600 bg-white border border-slate-200 rounded-lg transition"
                                        >
                                            ← Back to Overview Table
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleMarkAllFilteredVerified}
                                            disabled={!isJuniorAllowedToEdit || regVouchers.length === 0}
                                            className="flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-bold transition border border-slate-200 cursor-pointer disabled:opacity-40"
                                            title="Mark all samples in this register as Verified"
                                        >
                                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                            <span>Mark All Verified</span>
                                        </button>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-5 gap-3 pt-1">
                                    <div className="space-y-1">
                                        <label className="text-[11px] font-bold text-slate-500 uppercase">Sampling Technique</label>
                                        <select
                                            disabled={!isJuniorAllowedToEdit}
                                            value={activeReg.samplingTechnique || 'Stratified Sampling'}
                                            onChange={(e) => {
                                                const updated = [...shownRegisters];
                                                if (activeRegIdx >= 0) {
                                                    updated[activeRegIdx].samplingTechnique = e.target.value;
                                                    updated[activeRegIdx].vouched = e.target.value.includes('100%') ? 'Yes' : 'Partial';
                                                    setRegisters(updated);
                                                }
                                            }}
                                            className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-semibold focus:outline-none focus:border-indigo-500 transition"
                                        >
                                            <option value="Stratified Sampling">Stratified Sampling (Value-Stratified)</option>
                                            <option value="100% Comprehensive Examination">100% Comprehensive Examination</option>
                                            <option value="Random Selection (Simple Random Sampling)">Random Selection (Simple Random Sampling)</option>
                                            <option value="Systematic Selection (Interval Sampling)">Systematic Selection (Interval Sampling)</option>
                                            <option value="Monetary Unit Sampling (MUS)">Monetary Unit Sampling (MUS)</option>
                                            <option value="Haphazard Selection">Haphazard Selection</option>
                                        </select>
                                    </div>

                                    <div className="space-y-1">
                                        <label className="text-[11px] font-bold text-slate-500 uppercase">Sample % Checked</label>
                                        <input
                                            type="text"
                                            disabled={!isJuniorAllowedToEdit}
                                            value={activeReg.sampleChecked}
                                            onChange={(e) => {
                                                const updated = [...shownRegisters];
                                                if (activeRegIdx >= 0) {
                                                    updated[activeRegIdx].sampleChecked = e.target.value;
                                                    setRegisters(updated);
                                                }
                                            }}
                                            className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-mono focus:outline-none focus:border-indigo-500 transition"
                                        />
                                    </div>

                                    <div className="space-y-1">
                                        <label className="text-[11px] font-bold text-slate-500 uppercase">Total Population</label>
                                        <input
                                            type="number"
                                            disabled={!isJuniorAllowedToEdit}
                                            value={activeReg.totalVouchers}
                                            onChange={(e) => {
                                                const updated = [...shownRegisters];
                                                if (activeRegIdx >= 0) {
                                                    updated[activeRegIdx].totalVouchers = Number(e.target.value) || 0;
                                                    setRegisters(updated);
                                                }
                                            }}
                                            className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-mono focus:outline-none focus:border-indigo-500 transition"
                                        />
                                    </div>

                                    <div className="space-y-1">
                                        <label className="text-[11px] font-bold text-slate-500 uppercase">Audited Amount (₹)</label>
                                        <input
                                            type="number"
                                            disabled={!isJuniorAllowedToEdit}
                                            value={activeReg.auditedAmount}
                                            onChange={(e) => {
                                                const updated = [...shownRegisters];
                                                if (activeRegIdx >= 0) {
                                                    updated[activeRegIdx].auditedAmount = Number(e.target.value) || 0;
                                                    setRegisters(updated);
                                                }
                                            }}
                                            className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-mono focus:outline-none focus:border-indigo-500 transition"
                                        />
                                    </div>

                                    <div className="space-y-1">
                                        <label className="text-[11px] font-bold text-slate-500 uppercase">Auditor Notes</label>
                                        <input
                                            type="text"
                                            disabled={!isJuniorAllowedToEdit}
                                            value={activeReg.remarks}
                                            onChange={(e) => {
                                                const updated = [...shownRegisters];
                                                if (activeRegIdx >= 0) {
                                                    updated[activeRegIdx].remarks = e.target.value;
                                                    setRegisters(updated);
                                                }
                                            }}
                                            className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-indigo-500 transition"
                                            placeholder="Vouching notes..."
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Register Sampled Vouchers Inline Section */}
                            <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                                <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <div className="flex items-center gap-2">
                                        <span className="font-bold text-slate-800">
                                            {activeReg.registerName} Samples ({regVouchers.length})
                                        </span>
                                        <span className="text-slate-500">•</span>
                                        <span className="text-emerald-700 font-semibold">{regVerified} Verified</span>
                                        {regQueries > 0 && <span className="text-amber-700 font-bold">({regQueries} Queries)</span>}
                                        {regMissing > 0 && <span className="text-rose-700 font-bold">({regMissing} Missing)</span>}
                                    </div>

                                    {/* Register Filter Controls */}
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <div className="relative">
                                            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
                                            <input
                                                type="text"
                                                placeholder="Search in this register..."
                                                value={sampleSearchQuery}
                                                onChange={e => setSampleSearchQuery(e.target.value)}
                                                className="bg-white border border-slate-200 rounded-lg pl-8 pr-2.5 py-1 text-xs text-slate-900 focus:outline-none focus:border-indigo-500 transition w-48 sm:w-56"
                                            />
                                        </div>
                                        <div className="flex items-center gap-1 bg-slate-200/60 p-0.5 rounded-lg text-xs font-semibold">
                                            {(['all', 'Pending', 'Verified', 'Query Raised', 'Document Missing'] as const).map(st => (
                                                <button
                                                    key={st}
                                                    type="button"
                                                    onClick={() => setSampleStatusFilter(st)}
                                                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                                                        sampleStatusFilter === st
                                                            ? 'bg-white text-slate-900 shadow-2xs'
                                                            : 'text-slate-500 hover:text-slate-900'
                                                    }`}
                                                >
                                                    {st === 'all' ? 'All' : st}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </div>

                                <div className="p-3.5 space-y-2.5 max-h-[500px] overflow-y-auto bg-[#F8FAFC]">
                                    {regFilteredVouchers.length === 0 ? (
                                        <div className="text-center py-10 text-slate-500 text-xs">
                                            {regVouchers.length === 0 ? (
                                                <div className="space-y-2">
                                                    <Layers className="w-8 h-8 text-slate-700 mx-auto" />
                                                    <p className="font-semibold text-slate-600">No samples drawn for {activeReg.registerName} yet.</p>
                                                    <p>Click "Pull &amp; Sample from Tally" to extract live or test vouchers under SA 530.</p>
                                                    <button
                                                        type="button"
                                                        onClick={handlePullAndSampleFromTally}
                                                        className="mt-2 px-3.5 py-1.5 bg-indigo-600 text-white rounded-xl text-xs font-bold transition hover:bg-indigo-700 cursor-pointer"
                                                    >
                                                        Pull &amp; Sample Now
                                                    </button>
                                                </div>
                                            ) : (
                                                <p>No vouchers in {activeReg.registerName} match your current filter.</p>
                                            )}
                                        </div>
                                    ) : (
                                        regFilteredVouchers.map((sample) => (
                                            <div
                                                key={sample.id}
                                                className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-3 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:border-indigo-300 transition"
                                            >
                                                {/* Voucher Metadata */}
                                                <div className="space-y-1 min-w-0 sm:min-w-[220px] flex-1">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <span className="font-mono text-[11px] font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                                                            {sample.voucherNumber}
                                                        </span>
                                                        <span className="text-xs font-semibold text-slate-500 font-mono">
                                                            {sample.date}
                                                        </span>
                                                        <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded font-bold bg-slate-100 text-slate-700">
                                                            {sample.voucherType}
                                                        </span>
                                                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                                            sample.stratum?.includes('High') ? 'bg-red-50 text-red-700 border-red-200' :
                                                            sample.stratum?.includes('Medium') ? 'bg-amber-50 text-amber-700 border-amber-200' :
                                                            'bg-slate-100 text-slate-700 border-slate-200'
                                                        }`}>
                                                            {sample.stratum || 'General Stratum'}
                                                        </span>
                                                    </div>
                                                    <div className="text-xs font-bold text-slate-900">
                                                        {sample.partyName}
                                                    </div>
                                                    <div className="text-[11px] font-mono font-bold text-indigo-700">
                                                        ₹{sample.amount.toLocaleString('en-IN')}
                                                    </div>
                                                </div>

                                                {/* Inputs: Remarks & Doc Ref */}
                                                <div className="flex-1 space-y-1.5 min-w-0 sm:min-w-[200px]">
                                                    <input
                                                        type="text"
                                                        placeholder="Auditor scrutiny remarks / findings..."
                                                        value={sample.auditorRemarks || ''}
                                                        onChange={e => handleUpdateSampleRemarks(sample.id, e.target.value)}
                                                        disabled={!isJuniorAllowedToEdit}
                                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-indigo-500 transition"
                                                    />
                                                    <input
                                                        type="text"
                                                        placeholder="Supporting Doc Ref (Invoice / EWB / GRN #)..."
                                                        value={sample.supportingDocRef || ''}
                                                        onChange={e => handleUpdateSampleDocRef(sample.id, e.target.value)}
                                                        disabled={!isJuniorAllowedToEdit}
                                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-[11px] font-mono text-slate-900 focus:outline-none focus:bg-white focus:border-indigo-500 transition"
                                                    />
                                                </div>

                                                {/* Status Selector & Push to Obs Button */}
                                                <div className="flex md:flex-col items-center md:items-end gap-2 shrink-0">
                                                    <select
                                                        value={sample.status}
                                                        disabled={!isJuniorAllowedToEdit}
                                                        onChange={e => handleUpdateSampleStatus(sample.id, e.target.value as any)}
                                                        className={`border rounded-lg px-2.5 py-1 text-xs font-bold focus:outline-none cursor-pointer transition w-full ${
                                                            sample.status === 'Verified' ? 'bg-emerald-50 text-emerald-800 border-emerald-300' :
                                                            sample.status === 'Query Raised' ? 'bg-amber-50 text-amber-800 border-amber-300' :
                                                            sample.status === 'Document Missing' ? 'bg-rose-50 text-rose-800 border-rose-300' :
                                                            'bg-slate-50 text-slate-800 border-slate-300'
                                                        }`}
                                                    >
                                                        <option value="Pending">Pending</option>
                                                        <option value="Verified">Verified ✓</option>
                                                        <option value="Query Raised">Query Raised ⚠️</option>
                                                        <option value="Document Missing">Document Missing 📄</option>
                                                    </select>

                                                    <div className="flex items-center gap-1.5">
                                                        {/* Quick Tick Box (Verify Voucher) */}
                                                        <label
                                                            className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] font-bold transition cursor-pointer select-none ${
                                                                sample.status === 'Verified'
                                                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-300 shadow-2xs'
                                                                    : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200'
                                                            }`}
                                                            title={sample.status === 'Verified' ? 'Voucher Verified (Click to uncheck)' : 'Click to tick & verify voucher'}
                                                        >
                                                            <input
                                                                type="checkbox"
                                                                disabled={!isJuniorAllowedToEdit}
                                                                checked={sample.status === 'Verified'}
                                                                onChange={(e) => handleUpdateSampleStatus(sample.id, e.target.checked ? 'Verified' : 'Pending')}
                                                                className="w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 cursor-pointer accent-emerald-600"
                                                            />
                                                            <span>Verify</span>
                                                        </label>

                                                        <button
                                                            type="button"
                                                            onClick={() => handlePushSampleToObservation(sample)}
                                                            className="flex items-center gap-1 text-[11px] font-bold text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2 py-1 rounded-lg transition cursor-pointer"
                                                            title="Push this voucher deficiency into Section 4. Current Period Observations"
                                                        >
                                                            <AlertTriangle className="w-3 h-3 text-amber-600" />
                                                            <span>Push to Obs</span>
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>
                        </div>
                    );
                })()}

                {/* ICAI SA 530 Audit Sampling Technical Reference Callout */}
                <div className="mt-4 p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-2.5">
                    <div className="font-bold text-slate-900 flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-indigo-600" />
                        <span>ICAI SA 530 — Standardized Audit Sampling Techniques Guide:</span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] text-slate-600">
                        <div className="p-3 rounded-lg bg-white border border-slate-200 shadow-2xs">
                            <span className="font-bold text-slate-900 block mb-1">
                                • Random Selection (Simple Random Sampling):
                            </span>
                            <span>Items are selected using random number tables or computer generators (like audit software). Every single voucher in the population has an equal chance of selection.</span>
                        </div>
                        <div className="p-3 rounded-lg bg-white border border-slate-200 shadow-2xs">
                            <span className="font-bold text-slate-900 block mb-1">
                                • Systematic Selection (Interval Sampling):
                            </span>
                            <span>The auditor selects items at regular intervals determined by a calculated sampling gap (e.g., checking every 20th invoice voucher) after a randomly chosen starting point.</span>
                        </div>
                        <div className="p-3 rounded-lg bg-white border border-slate-200 shadow-2xs">
                            <span className="font-bold text-slate-900 block mb-1">
                                • Stratified Sampling:
                            </span>
                            <span>The population is divided into separate groups (strata) based on specific characteristics—such as grouping vouchers by monetary value (e.g., above ₹1,00,000). Random or systematic sampling is then applied to each group.</span>
                        </div>
                        <div className="p-3 rounded-lg bg-white border border-slate-200 shadow-2xs">
                            <span className="font-bold text-slate-900 block mb-1">
                                • Monetary Unit Sampling (MUS):
                            </span>
                            <span>A value-weighted selection method where the sample size, selection, and evaluation result in a conclusion in monetary amounts rather than transaction counts.</span>
                        </div>
                    </div>
                </div>

                {/* ─── MODAL / DRAWER: SA 530 SUBSTANTIVE VOUCHER SAMPLES ─────────── */}
                {sampleDrawerOpen && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-50/60 backdrop-blur-xs animate-fade-in">
                        <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
                            {/* Drawer Header */}
                            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/80">
                                <div>
                                    <div className="flex items-center gap-2">
                                        <Layers className="w-5 h-5 text-indigo-600" />
                                        <h3 className="text-base font-bold text-slate-900 uppercase tracking-wide">
                                            SA 530 Substantive Audit Voucher Samples
                                        </h3>
                                        <span className="text-[11px] font-mono text-indigo-700 bg-indigo-100 px-2.5 py-0.5 rounded-full font-bold">
                                            {voucherSamples.length} Samples
                                        </span>
                                    </div>
                                    <p className="text-xs text-slate-500 mt-1">
                                        Client: <strong className="text-slate-800">{activeClient.legalName}</strong> | Period: <strong className="text-slate-800">{selectedMonth} {selectedFy}</strong> | Standard on Auditing (SA 530)
                                    </p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={handleExportSamplingExcel}
                                        disabled={voucherSamples.length === 0}
                                        className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
                                        title="Export Zero-Merge Excel Working Paper"
                                    >
                                        <Download className="w-3.5 h-3.5" />
                                        <span>Export Excel</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setSampleDrawerOpen(false)}
                                        className="w-8 h-8 rounded-xl bg-slate-200/80 hover:bg-slate-300 text-slate-600 flex items-center justify-center transition cursor-pointer"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>

                            {/* Register Filter Tabs */}
                            <div className="px-5 pt-3 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto bg-white shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setActiveSampleRegisterKey('all')}
                                    className={`px-3 py-2 text-xs font-bold rounded-t-lg transition border-b-2 whitespace-nowrap cursor-pointer ${
                                        activeSampleRegisterKey === 'all'
                                            ? 'border-indigo-600 text-indigo-700 bg-indigo-50/50'
                                            : 'border-transparent text-slate-500 hover:text-slate-800'
                                    }`}
                                >
                                    All Registers ({voucherSamples.length})
                                </button>
                                {shownRegisters.map(r => {
                                    const count = voucherSamples.filter(s => s.registerKey === r.key).length;
                                    return (
                                        <button
                                            key={r.key}
                                            type="button"
                                            onClick={() => setActiveSampleRegisterKey(r.key)}
                                            className={`px-3 py-2 text-xs font-bold rounded-t-lg transition border-b-2 whitespace-nowrap cursor-pointer ${
                                                activeSampleRegisterKey === r.key
                                                    ? 'border-indigo-600 text-indigo-700 bg-indigo-50/50'
                                                    : 'border-transparent text-slate-500 hover:text-slate-800'
                                            }`}
                                        >
                                            {r.registerName} ({count})
                                        </button>
                                    );
                                })}
                            </div>

                            {/* Toolbar: Search, Status Filter & Bulk Actions */}
                            <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-white shrink-0">
                                <div className="flex items-center gap-2 flex-1 min-w-0 sm:min-w-[260px]">
                                    <div className="relative flex-1">
                                        <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                                        <input
                                            type="text"
                                            placeholder="Search by party, voucher no., amount..."
                                            value={sampleSearchQuery}
                                            onChange={e => setSampleSearchQuery(e.target.value)}
                                            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-indigo-500 focus:bg-white transition"
                                        />
                                    </div>
                                    {sampleSearchQuery && (
                                        <button
                                            type="button"
                                            onClick={() => setSampleSearchQuery('')}
                                            className="text-xs text-slate-500 hover:text-slate-600 font-bold"
                                        >
                                            Clear
                                        </button>
                                    )}
                                </div>

                                <div className="flex items-center gap-2 flex-wrap">
                                    {/* Status Filter Dropdown / Pills */}
                                    <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs font-semibold">
                                        {(['all', 'Pending', 'Verified', 'Query Raised', 'Document Missing'] as const).map(st => (
                                            <button
                                                key={st}
                                                type="button"
                                                onClick={() => setSampleStatusFilter(st)}
                                                className={`px-2.5 py-1 rounded-lg transition text-[11px] font-bold cursor-pointer ${
                                                    sampleStatusFilter === st
                                                        ? 'bg-white text-slate-900 shadow-2xs'
                                                        : 'text-slate-500 hover:text-slate-900'
                                                }`}
                                            >
                                                {st === 'all' ? 'All' : st}
                                            </button>
                                        ))}
                                    </div>

                                    {/* Mark All Filtered as Verified */}
                                    <button
                                        type="button"
                                        onClick={handleMarkAllFilteredVerified}
                                        disabled={!isJuniorAllowedToEdit || filteredSamples.length === 0}
                                        className="flex items-center gap-1 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition border border-slate-200 cursor-pointer disabled:opacity-40"
                                        title="Mark all currently visible samples as Verified"
                                    >
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                        <span>Mark Visible Verified</span>
                                    </button>
                                </div>
                            </div>

                            {/* Samples Table / List */}
                            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F8FAFC]">
                                {filteredSamples.length === 0 ? (
                                    <div className="text-center py-12 text-slate-500 text-xs">
                                        {voucherSamples.length === 0 ? (
                                            <div className="space-y-2">
                                                <Layers className="w-8 h-8 text-slate-700 mx-auto" />
                                                <p className="font-semibold text-slate-600">No voucher samples pulled yet.</p>
                                                <p>Click "Pull &amp; Sample from Tally" to extract live or test vouchers under SA 530.</p>
                                                <button
                                                    type="button"
                                                    onClick={handlePullAndSampleFromTally}
                                                    className="mt-2 px-3.5 py-1.5 bg-indigo-600 text-white rounded-xl text-xs font-bold transition hover:bg-indigo-700 cursor-pointer"
                                                >
                                                    Pull &amp; Sample Now
                                                </button>
                                            </div>
                                        ) : (
                                            <p>No vouchers match your current register and search filters.</p>
                                        )}
                                    </div>
                                ) : (
                                    filteredSamples.map((sample) => (
                                        <div
                                            key={sample.id}
                                            className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:border-indigo-300 transition"
                                        >
                                            {/* Voucher Metadata */}
                                            <div className="space-y-1 min-w-0 sm:min-w-[240px] flex-1">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="font-mono text-[11px] font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                                                        {sample.voucherNumber}
                                                    </span>
                                                    <span className="text-xs font-semibold text-slate-500">
                                                        {sample.date}
                                                    </span>
                                                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded font-bold bg-slate-100 text-slate-700">
                                                        {sample.voucherType}
                                                    </span>
                                                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                                        sample.stratum?.includes('High') ? 'bg-red-50 text-red-700 border-red-200' :
                                                        sample.stratum?.includes('Medium') ? 'bg-amber-50 text-amber-700 border-amber-200' :
                                                        'bg-slate-100 text-slate-700 border-slate-200'
                                                    }`}>
                                                        {sample.stratum || 'General Stratum'}
                                                    </span>
                                                </div>
                                                <div className="text-xs font-bold text-slate-900">
                                                    {sample.partyName}
                                                </div>
                                                <div className="text-[11px] font-mono font-bold text-indigo-700">
                                                    ₹{sample.amount.toLocaleString('en-IN')}
                                                </div>
                                            </div>

                                            {/* Inputs: Auditor Remarks & Supporting Doc */}
                                            <div className="flex-1 space-y-1.5 min-w-0 sm:min-w-[220px]">
                                                <input
                                                    type="text"
                                                    placeholder="Auditor scrutiny remarks / findings..."
                                                    value={sample.auditorRemarks || ''}
                                                    onChange={e => handleUpdateSampleRemarks(sample.id, e.target.value)}
                                                    disabled={!isJuniorAllowedToEdit}
                                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-indigo-500 transition"
                                                />
                                                <input
                                                    type="text"
                                                    placeholder="Supporting Doc Ref (Invoice / EWB / GRN #)..."
                                                    value={sample.supportingDocRef || ''}
                                                    onChange={e => handleUpdateSampleDocRef(sample.id, e.target.value)}
                                                    disabled={!isJuniorAllowedToEdit}
                                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-[11px] font-mono text-slate-900 focus:outline-none focus:bg-white focus:border-indigo-500 transition"
                                                />
                                            </div>

                                                {/* Status Selector & Push to Obs Button */}
                                                <div className="flex md:flex-col items-center md:items-end gap-2 shrink-0">
                                                    <select
                                                        value={sample.status}
                                                        disabled={!isJuniorAllowedToEdit}
                                                        onChange={e => handleUpdateSampleStatus(sample.id, e.target.value as any)}
                                                        className={`border rounded-lg px-2.5 py-1 text-xs font-bold focus:outline-none cursor-pointer transition w-full ${
                                                            sample.status === 'Verified' ? 'bg-emerald-50 text-emerald-800 border-emerald-300' :
                                                            sample.status === 'Query Raised' ? 'bg-amber-50 text-amber-800 border-amber-300' :
                                                            sample.status === 'Document Missing' ? 'bg-rose-50 text-rose-800 border-rose-300' :
                                                            'bg-slate-50 text-slate-800 border-slate-300'
                                                        }`}
                                                    >
                                                        <option value="Pending">Pending</option>
                                                        <option value="Verified">Verified ✓</option>
                                                        <option value="Query Raised">Query Raised ⚠️</option>
                                                        <option value="Document Missing">Document Missing 📄</option>
                                                    </select>

                                                    <div className="flex items-center gap-1.5">
                                                        {/* Quick Tick Box (Verify Voucher) */}
                                                        <label
                                                            className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] font-bold transition cursor-pointer select-none ${
                                                                sample.status === 'Verified'
                                                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-300 shadow-2xs'
                                                                    : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200'
                                                            }`}
                                                            title={sample.status === 'Verified' ? 'Voucher Verified (Click to uncheck)' : 'Click to tick & verify voucher'}
                                                        >
                                                            <input
                                                                type="checkbox"
                                                                disabled={!isJuniorAllowedToEdit}
                                                                checked={sample.status === 'Verified'}
                                                                onChange={(e) => handleUpdateSampleStatus(sample.id, e.target.checked ? 'Verified' : 'Pending')}
                                                                className="w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 cursor-pointer accent-emerald-600"
                                                            />
                                                            <span>Verify</span>
                                                        </label>

                                                        <button
                                                            type="button"
                                                            onClick={() => handlePushSampleToObservation(sample)}
                                                            className="flex items-center gap-1 text-[11px] font-bold text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2 py-1 rounded-lg transition cursor-pointer"
                                                            title="Push this voucher deficiency into Section 4. Current Period Observations"
                                                        >
                                                            <AlertTriangle className="w-3 h-3 text-amber-600" />
                                                            <span>Push to Obs</span>
                                                        </button>
                                                    </div>
                                                </div>
                                        </div>
                                    ))
                                )}
                            </div>

                            {/* Drawer Footer */}
                            <div className="p-3.5 border-t border-slate-200 flex items-center justify-between bg-slate-50/80 text-xs text-slate-500">
                                <div>
                                    Showing <strong className="text-slate-800">{filteredSamples.length}</strong> of <strong className="text-slate-800">{voucherSamples.length}</strong> total samples
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setSampleDrawerOpen(false)}
                                    className="px-4 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
                                >
                                    Close Working Paper
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        );
    };

    // Status of each verification check, from data already entered (phase 50.3).
    // Default bank and ROC rows are not counted as entered data.
    // Same inputs feed the PDF glance cards (handleReleaseToClient, handleDownloadPdf)
    const checkExtras = {
        vouchingStarted: voucherSamples.length > 0,
        tdsStarted: tdsSectionMatrixData.some(r => r.booksTaxable > 0 || r.actualTds > 0 || r.returnTds > 0),
        tdsIssue: tdsSectionMatrixData.some(r => tdsRowWarnings(r).length > 0),
        cashLoaded: !!cashScan,
        cashIssue: (cashScan?.observations?.length || 0) > 0,
    };
    const checkStatus: Record<string, 'todo' | 'started' | 'issue'> = computeCheckStatus(verification, checkExtras);
    const startedChecks = Object.values(checkStatus).filter(v => v !== 'todo').length;

    // "Mark as done" is stored as a checklist item (section 'checks'), so the existing save writes it.
    const CHECK_SECTION = 'checks';
    const checkDone = useMemo(() => {
        const done: Record<string, boolean> = {};
        checklists.forEach(c => {
            if (c.sectionKey === CHECK_SECTION) done[c.itemKey] = c.status === 'Verified';
        });
        return done;
    }, [checklists]);
    const handleJuniorNoteChange = (checkId: string, note: string) =>
        setAuditHeader(prev => ({ ...prev, juniorSectionNotes: { ...(prev.juniorSectionNotes || {}), [checkId]: note } }));
    // Release is refused while any High query in 3.12 or 3.13 is open (the server checks the same)
    const openHighCount = useMemo(() => openHighQueryCount(verification), [verification]);
    const handleToggleCheckDone = (checkId: string, done: boolean) => {
        const def = CHECK_DEFS.find(d => d.id === checkId);
        const itemId = `${auditHeader.id}_${CHECK_SECTION}_${checkId}`;
        const status = done ? 'Verified' : 'Pending';
        setChecklists(prev => {
            if (prev.some(c => c.id === itemId)) {
                return prev.map(c => (c.id === itemId ? { ...c, status } : c));
            }
            return [...prev, { id: itemId, sectionKey: CHECK_SECTION, itemKey: checkId, itemTitle: def?.title || checkId, status, sampleChecked: '', remarks: '', amountInvolved: 0 }];
        });
    };

    // Plain-language hint under each step title (phase 51: full redesign)
    const STEP_HINTS: Record<string, string> = {
        scope: 'Confirm the client, the period and the team. Then move to the checks.',
        profitability: 'Enter the profit and loss figures, or load them from a file.',
        verification: 'Work through each check. Each one shows its status. Load data where a button says so.',
        ratio: 'Key ratios calculated from this audit’s figures. Coming next.',
        observations: 'Write down what you found. Every observation needs a severity and a recommendation.',
        pending: 'Points from earlier months that are still open. Clear them before sign-off.',
    };
    const currentStep = auditNavTabs.find(t => t.id === activeTab) || auditNavTabs[0];
    const currentStepName = currentStep.label.replace(/^\d+\.\s*/, '');
    // One status pill for the whole audit (phase 51)
    const statusPill = (() => {
        const st = auditHeader.auditStatus;
        if (st === 'RELEASED') return { label: 'Released to client', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
        if (st === 'APPROVED') return { label: 'Approved', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
        if (st === 'SUBMITTED_FOR_REVIEW') return { label: 'Waiting for senior review', cls: 'bg-amber-50 text-amber-900 border-amber-200' };
        if (st === 'REVISION_REQUESTED') return { label: 'Changes requested', cls: 'bg-rose-50 text-rose-800 border-rose-200' };
        return { label: 'Draft', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
    })();

    // One main action for this audit, chosen by role and status (phase 51, pure logic in lib/monthlyAuditNextStep)
    // Motion: short and subtle; off when the user has asked for reduced motion (phase 51)
    const reduceMotion = useReducedMotion();
    const motionProps = (y: number) => (reduceMotion ? {} : { initial: { opacity: 0, y }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0 }, transition: { duration: 0.2, ease: 'easeOut' as const } });
    const nextStep = chooseNextStep(auditHeader.auditStatus, isSeniorUser);
    const nextStepOnClick = {
        release: () => setReleaseModalOpen(true),
        approve: handleApprove as (() => void),
        submit: handleOpenSubmitReviewModal as (() => void),
        none: undefined,
    }[nextStep.action];
    return (
        <div className="min-h-screen w-full text-slate-900 font-sans pb-16 animate-fade-in" style={SUITE_BACKGROUND}>
            {/* ─── TOP ELEVATED NAVBAR (Refined Executive Style) ─────────────────── */}
            {activeTab === 'overview' && (
            <header className={`sticky top-0 px-4 sm:px-6 pt-1 pb-2 border-b border-slate-200/70 shadow-[0_10px_30px_-18px_rgba(15,23,42,0.35)] backdrop-blur-xl ${isClientDropdownOpen ? 'z-50' : 'z-30'}`} style={{ backgroundColor: 'rgba(250,250,247,0.82)', backgroundImage: 'linear-gradient(90deg, rgba(129,140,248,0.05), rgba(255,255,255,0) 60%)' }}>
                <div className={`w-full min-h-16 bg-white/95 backdrop-blur-xl shadow-[0_4px_24px_rgba(0,0,0,0.06)] rounded-2xl px-5 py-2.5 flex flex-wrap items-center justify-between gap-3 border border-slate-200/80 relative ${isClientDropdownOpen ? 'z-50' : 'z-10'}`}>
                    {/* Client Info (ALL CAPS, enlarged, prominent) */}
                    <div className="flex items-center gap-3 min-w-0">
                        {onBack && (
                            <button
                                onClick={onBack}
                                className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 flex items-center justify-center text-slate-600 hover:text-slate-900 transition shrink-0"
                                title="Back to Workspace"
                            >
                                <ArrowLeft className="w-5 h-5" />
                            </button>
                        )}
                        <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-200/70 flex items-center justify-center text-indigo-600 shrink-0 shadow-2xs">
                            <ClipboardCheck className="w-5 h-5" />
                        </div>
                        <div className="flex flex-col text-left min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                                <h1 className="text-base sm:text-lg font-bold tracking-wide uppercase text-slate-900 leading-tight truncate" title="Report Client Entity">
                                    {auditHeader.clientName || activeClient.legalName}
                                </h1>
                                {isTallyOnline && tallyCompanyName && (
                                    auditHeader.clientName === tallyCompanyName ? (
                                        <span className="flex items-center gap-1 text-[10px] font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 font-bold uppercase tracking-wider shrink-0" title="Tally Prime Company Synced with Report">
                                            <Check className="w-3 h-3 text-emerald-600" />
                                            <span>Tally Synced: {tallyCompanyName}</span>
                                        </span>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={syncActiveTallyCompanyAsClient}
                                            className="flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 px-2 py-0.5 rounded border border-amber-200 transition shadow-2xs shrink-0 cursor-pointer"
                                            title="Click to put active Tally company name on this report"
                                        >
                                            <Sparkles className="w-3 h-3 text-amber-600" />
                                            <span>Use Tally Company: {tallyCompanyName}</span>
                                        </button>
                                    )
                                )}
                                <span className={`text-[10px] font-mono px-2 py-0.5 rounded border font-bold uppercase tracking-wider shrink-0 ${
                                    auditHeader.auditStatus === 'RELEASED' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                                    auditHeader.auditStatus === 'APPROVED' ? 'bg-indigo-50 text-indigo-700 border-indigo-200' :
                                    auditHeader.auditStatus === 'SUBMITTED_FOR_REVIEW' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                                    'bg-blue-50 text-blue-700 border-blue-200'
                                }`}>
                                    {auditHeader.auditStatus}
                                </span>
                            </div>
                            <div className="flex items-center gap-2 text-xs text-slate-500 font-mono flex-wrap">
                                <span>GST No. <strong className="text-slate-700">{selectedClientGstin}</strong></span>
                                <span className="text-slate-700 hidden sm:inline">•</span>
                                <span className="hidden sm:inline text-slate-600 truncate max-w-md">
                                    Period: <strong>
                                        {auditHeader.periodMode === 'multiple'
                                            ? `Multi-Month (${(auditHeader.selectedMonths || [selectedMonth]).length}M: ${(auditHeader.selectedMonths || [selectedMonth]).map(m => m.slice(0, 3)).join(', ')}) ${selectedFy}`
                                            : `${selectedMonth} ${selectedFy}`}
                                    </strong>
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Switch Client, FY Dropdown, Tally Status & Action Deck */}
                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                        {/* Switch Client Popover Dropdown */}
                        <div className={`relative ${isClientDropdownOpen ? 'z-50' : ''}`}>
                            <button
                                type="button"
                                onClick={() => setIsClientDropdownOpen(prev => !prev)}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 hover:text-slate-900 shadow-2xs hover:shadow-xs transition-all text-xs font-semibold"
                            >
                                <Users className="w-3.5 h-3.5 text-slate-500" />
                                <span className="hidden sm:inline">Switch Client</span>
                                <span className="text-[10px] font-mono font-bold bg-slate-100 text-slate-700 px-1.5 py-0.2 rounded-full">
                                    {clients.length}
                                </span>
                                <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform ${isClientDropdownOpen ? 'rotate-180' : ''}`} />
                            </button>

                            {isClientDropdownOpen && (
                                <>
                                    <div className="fixed inset-0 z-40" onClick={() => setIsClientDropdownOpen(false)} />
                                    <div className="absolute left-0 top-full mt-2 w-[calc(100vw-3rem)] sm:w-96 max-w-sm sm:max-w-md bg-white border border-slate-200 rounded-2xl shadow-2xl p-3 z-50 animate-pop-in ring-1 ring-slate-200">
                                        <div className="flex items-center justify-between mb-2 px-1">
                                            <span className="text-[10px] font-bold uppercase text-slate-500 tracking-wider">
                                                Monthly Audit Client Master
                                            </span>
                                            <span className="text-[10px] font-mono font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded">
                                                Dedicated DB
                                            </span>
                                        </div>

                                        {/* Tally Active Company Quick-Sync Card */}
                                        {isTallyOnline && tallyCompanyName && (
                                            <div className="mb-2 p-2 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2">
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-1.5 text-[10px] font-bold text-emerald-800 uppercase tracking-wider">
                                                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                                        <span>Active in Tally</span>
                                                    </div>
                                                    <div className="text-xs font-bold text-emerald-950 truncate font-mono">
                                                        {tallyCompanyName}
                                                    </div>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        syncActiveTallyCompanyAsClient();
                                                        setIsClientDropdownOpen(false);
                                                    }}
                                                    className="shrink-0 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold shadow-2xs transition cursor-pointer"
                                                    title="Sets this Tally company as the active client for this Monthly Audit and puts it on the report"
                                                >
                                                    Set on Report
                                                </button>
                                            </div>
                                        )}

                                        <div className="relative mb-2">
                                            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                                            <input
                                                type="text"
                                                value={clientSearchQuery}
                                                onChange={e => setClientSearchQuery(e.target.value)}
                                                placeholder="Search monthly audit clients..."
                                                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 placeholder-slate-400 outline-none focus:border-indigo-500 transition-colors"
                                                autoFocus
                                            />
                                        </div>

                                        <div className="max-h-72 overflow-y-auto py-1 space-y-1 divide-y divide-slate-100 custom-scrollbar">
                                            {filteredClients.length === 0 ? (
                                                <div className="p-4 text-center text-xs text-slate-500">
                                                    No monthly audit clients registered yet.
                                                </div>
                                            ) : (
                                                filteredClients.map(c => {
                                                    const isCurrent = selectedClientGstin === c.gstin || (c.id && selectedClientGstin === c.id);
                                                    return (
                                                        <div
                                                            key={c.id || c.gstin}
                                                            className={`w-full p-2.5 rounded-xl transition-all flex items-center justify-between gap-2.5 ${
                                                                isCurrent
                                                                    ? 'bg-indigo-50 border border-indigo-200 text-indigo-900 font-semibold shadow-2xs'
                                                                    : 'hover:bg-slate-50 text-slate-700'
                                                            }`}
                                                        >
                                                            <button
                                                                type="button"
                                                                onClick={() => handleSelectClient(c)}
                                                                className="truncate min-w-0 flex-1 text-left cursor-pointer"
                                                            >
                                                                <div className="text-xs font-bold text-slate-900 truncate flex items-center gap-1.5">
                                                                    <Building2 className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                                                    <span className="truncate">{c.tradeName || c.legalName}</span>
                                                                </div>
                                                                <div className="text-[11px] font-mono text-slate-500 mt-0.5 flex items-center gap-2">
                                                                    <span>{c.gstin && c.gstin.length === 15 ? c.gstin : 'Non-GST Client'}</span>
                                                                    {c.tallyCompanyName && (
                                                                        <span className="text-[9px] text-emerald-700 bg-emerald-50 px-1 rounded border border-emerald-200 font-semibold">
                                                                            Tally: {c.tallyCompanyName}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </button>
                                                            <div className="flex items-center gap-1 shrink-0">
                                                                {isCurrent && (
                                                                    <span className="flex items-center gap-1 text-[10px] font-bold text-indigo-700 bg-white px-2 py-0.5 rounded-md border border-indigo-200 shadow-2xs">
                                                                        <Check className="w-3 h-3 text-indigo-600" />
                                                                        <span>Active</span>
                                                                    </span>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => handleDeleteClient(c.gstin, c.legalName, c.id)}
                                                                    className="p-1 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                                                    title="Delete client from Monthly Audit DB"
                                                                >
                                                                    <Trash2 className="w-3.5 h-3.5" />
                                                                </button>
                                                            </div>
                                                        </div>
                                                    );
                                                })
                                            )}
                                        </div>

                                        <div className="pt-2 mt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                                            {isTallyOnline && tallyCompanyName ? (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        syncActiveTallyCompanyAsClient();
                                                        setIsClientDropdownOpen(false);
                                                    }}
                                                    className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition cursor-pointer"
                                                    title="Sync open Tally company"
                                                >
                                                    <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                                                    <span>Import Tally</span>
                                                </button>
                                            ) : (
                                                <span className="text-[10px] text-slate-500 font-mono">Tally: {isTallyOnline ? 'Online' : 'Offline'}</span>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setIsClientDropdownOpen(false);
                                                    setIsAddClientModalOpen(true);
                                                }}
                                                className="flex items-center gap-1 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold rounded-xl shadow-2xs transition cursor-pointer"
                                            >
                                                <Plus className="w-3.5 h-3.5" />
                                                <span>Add Client</span>
                                            </button>
                                        </div>
                                    </div>
                                </>
                            )}
                        </div>

                        {/* FY Selector Dropdown */}
                        <div className="relative">
                            <select
                                value={selectedFy}
                                onChange={(e) => { const fy = e.target.value; guardedChange(() => setSelectedFy(fy)); }}
                                className="appearance-none bg-slate-100 hover:bg-slate-200/80 focus:bg-white text-slate-900 font-mono font-bold text-xs border border-slate-200 rounded-xl pl-3 pr-8 py-1.5 shadow-2xs transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                title="Select Financial Year"
                            >
                                {availableFinancialYears.map(fy => (
                                    <option key={fy} value={fy}>FY {fy}</option>
                                ))}
                            </select>
                            <ChevronDown className="w-3.5 h-3.5 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
                        </div>

                        {/* Month: a single select instead of twelve pills (multi-month is set in the Scope step) */}
                        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                            <span className="hidden sm:inline">Month</span>
                            <select
                                value={selectedMonth}
                                disabled={auditHeader.periodMode === 'multiple'}
                                title={auditHeader.periodMode === 'multiple' ? 'Multi-month audit: pick the months in the Start step' : undefined}
                                onChange={(e) => {
                                    const m = e.target.value;
                                    guardedChange(() => {
                                        setSelectedMonth(m);
                                        setAuditHeader(prev => ({ ...prev, periodMode: 'single', selectedMonths: [m] }));
                                    });
                                }}
                                className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600"
                            >
                                {MONTHS.map(m => {
                                    const st = monthStatuses[m];
                                    const label = st === 'RELEASED' ? 'Released' : st === 'APPROVED' ? 'Approved' : st === 'SUBMITTED_FOR_REVIEW' ? 'In review' : (st === 'DRAFT' || st === 'REVISION_REQUESTED') ? 'Draft' : '';
                                    return <option key={m} value={m}>{label ? `${m} (${label})` : m}</option>;
                                })}
                            </select>
                        </label>
                        {/* Save Working Sheet (Ctrl+S) */}
                        <button
                            type="button"
                            onClick={() => handleSaveAudit(true)}
                            disabled={isSaving}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl border border-slate-200 transition shadow-2xs cursor-pointer disabled:opacity-50"
                            title="Save Working Sheet (Ctrl+S)"
                        >
                            <Save className={`w-3.5 h-3.5 text-slate-600 ${isSaving ? 'animate-spin' : ''}`} />
                            <span className="hidden sm:inline">Save</span>
                        </button>

                        {/* Secondary actions in one menu: keeps the top bar to Switch Client, Save and More */}
                        <details className="relative">
                            <summary className="list-none flex items-center gap-1.5 px-3.5 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 rounded-xl text-xs font-bold cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-indigo-600">
                                <span>More</span>
                                <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                            </summary>
                            <div className="absolute right-0 top-full mt-2 w-64 bg-white border border-slate-200 rounded-xl shadow-xl p-1.5 z-50 flex flex-col gap-1">
                                <button
                                    type="button"
                                    onClick={handleAutoPopulate}
                                    disabled={isAutoPopulating}
                                    className="text-left px-3 py-2 rounded-lg text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-indigo-600"
                                >
                                    Auto-Populate from Tally and saved data
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setIsTallyModalOpen(true)}
                                    className="text-left px-3 py-2 rounded-lg text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer flex items-center justify-between gap-2 focus-visible:outline-2 focus-visible:outline-indigo-600"
                                    title="Tally Port 9000 XML Connection & Client Sync"
                                >
                                    <span>Tally connection</span>
                                    <span className={`text-[11px] font-bold ${isTallyOnline ? 'text-emerald-700' : 'text-slate-500'}`}>{isTallyOnline ? 'Online' : 'Offline'}</span>
                                </button>
                                <div className="my-1 border-t border-slate-100" />
                                <button type="button" onClick={handleDownloadExcel} className="text-left px-3 py-2 rounded-lg text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-indigo-600">
                                    Working paper (Excel, multi-tab)
                                </button>
                                <button type="button" onClick={handleDownloadPdf} className="text-left px-3 py-2 rounded-lg text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-indigo-600">
                                    Export client report (PDF)
                                </button>
                                <div className="my-1 border-t border-slate-100" />
                                <button type="button" onClick={() => void handleExportDataFile()} className="text-left px-3 py-2 rounded-lg text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-indigo-600">
                                    Export data file (JSON)
                                </button>
                                <button type="button" onClick={pickDataFile} className="text-left px-3 py-2 rounded-lg text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-indigo-600">
                                    Import data file (JSON)
                                </button>
                            </div>
                        </details>
                    </div>
                </div>

                {/* Empty State Banner if no clients exist */}
                {clients.length === 0 && (
                    <div className="w-full mt-2 p-3.5 bg-gradient-to-r from-amber-500/10 via-indigo-500/10 to-transparent border border-amber-200/80 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs shadow-2xs animate-fade-in">
                        <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                                <Building2 className="w-4 h-4 text-amber-700" />
                            </div>
                            <div>
                                <h4 className="font-bold text-slate-900 text-xs">No Clients Configured in Master Vault</h4>
                                <p className="text-slate-600 text-[11px]">Register a client or open Client Master in System Settings to import clients from Excel.</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setIsAddClientModalOpen(true)}
                                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-2xs transition cursor-pointer flex items-center gap-1.5 text-xs"
                            >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Add Client</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => window.dispatchEvent(new CustomEvent('open-settings', { detail: { tab: 'clients' } }))}
                                className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 font-bold rounded-xl border border-slate-200 shadow-2xs transition cursor-pointer flex items-center gap-1.5 text-xs"
                            >
                                <Settings className="w-3.5 h-3.5 text-slate-500" />
                                <span>Open Client Master</span>
                            </button>
                        </div>
                    </div>
                )}

            </header>
            )}

            <div className="w-full mt-4 grid gap-4 grid-cols-[minmax(0,1fr)] lg:grid-cols-[196px_minmax(0,1fr)] items-start">
                <aside aria-label="Audit steps" className={`space-y-4 lg:sticky lg:overflow-y-auto min-w-0 ${activeTab === 'overview' ? 'lg:top-[132px] lg:max-h-[calc(100vh-148px)]' : 'lg:top-4 lg:max-h-[calc(100vh-32px)]'}`}>
                    <div className="bg-white rounded-2xl border border-slate-200 p-3 space-y-2">
                        <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">Next step</div>
                        <button
                            type="button"
                            onClick={nextStepOnClick}
                            disabled={nextStep.disabled}
                            className={`w-full min-h-[38px] px-3 py-2 rounded-xl text-xs font-bold transition active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-indigo-600 ${nextStep.disabled ? 'bg-slate-100 text-slate-500 border border-slate-200 cursor-not-allowed' : 'bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer'}`}
                        >
                            <AnimatePresence mode="wait" initial={false}>
                                <motion.span key={nextStep.label} className="inline-block" {...motionProps(4)}>{nextStep.label}</motion.span>
                            </AnimatePresence>
                        </button>
                        {nextStep.askForChanges && (
                            <button type="button" onClick={() => setRevisionModalOpen(true)} className="w-full px-4 py-2 rounded-xl text-sm font-semibold border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer">
                                Ask for changes
                            </button>
                        )}
                        {isSeniorUser && pendingReviewsQueue.length > 0 && (
                            <button type="button" onClick={() => setSeniorQueueModalOpen(true)} className="w-full px-4 py-2 rounded-xl text-sm font-semibold border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 cursor-pointer">
                                Review requests ({pendingReviewsQueue.length})
                            </button>
                        )}
                    </div>
                    <nav aria-label="Steps" className="bg-white rounded-2xl border border-slate-200 p-2">
                        <ol className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible">
                            {auditNavTabs.map((tab, i) => {
                                const isActive = activeTab === tab.id;
                                const name = (tab as { short?: string }).short ?? tab.label.replace(/^\d+\.\s*/, '');
                                const detail = tab.id === 'verification' ? `${startedChecks}/${CHECK_DEFS.length}` : (tab.count !== undefined ? String(tab.count) : '');
                                return (
                                    <li key={tab.id} className="shrink-0 lg:shrink">
                                        <button
                                            type="button"
                                            onClick={() => setActiveTab(tab.id as any)}
                                            aria-current={isActive ? 'step' : undefined}
                                            className={`relative w-full min-h-[32px] flex items-center gap-2 px-2 py-1 rounded-lg text-left text-[12px] font-semibold transition cursor-pointer focus-visible:outline-2 focus-visible:outline-indigo-600 ${isActive ? 'text-white' : 'text-slate-700 hover:bg-slate-100'}`}
                                        >
                                            {isActive && <motion.span layoutId="audit-step-active" className="absolute inset-0 rounded-xl bg-indigo-600" transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 500, damping: 40 }} aria-hidden="true" />}
                                            <span className={`relative w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-bold shrink-0 ${isActive ? 'bg-white text-indigo-700' : 'bg-slate-100 text-slate-600'}`}>{i + 1}</span>
                                            <span className="relative flex-1 min-w-0 leading-snug">{name}</span>
                                            {detail && <span className={`relative shrink-0 whitespace-nowrap text-[11px] font-mono ${isActive ? 'text-indigo-100' : 'text-slate-500'}`}>{detail}</span>}
                                        </button>
                                    </li>
                                );
                            })}
                        </ol>
                    </nav>
                </aside>

                <main className="min-w-0 space-y-5">
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-xl font-bold tracking-tight text-slate-900">{auditNavTabs.findIndex(t => t.id === activeTab) + 1}. {currentStepName}</h2>
                            <motion.span key={statusPill.label} initial={reduceMotion ? false : { opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.2 }} className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${statusPill.cls}`}>{statusPill.label}</motion.span>
                            {activeTab !== 'overview' && (
                                <button type="button" onClick={() => handleSaveAudit(true)} disabled={isSaving} title="Save Working Sheet (Ctrl+S)" className="ml-auto flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold rounded-xl border border-slate-200 shadow-2xs disabled:opacity-50 cursor-pointer">
                                    <Save className="w-3.5 h-3.5" />
                                    <span>Save</span>
                                </button>
                            )}
                            {isCloudLive && (
                                <span className="flex items-center gap-1 text-[10px] font-bold text-sky-700 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-full">
                                    <Cloud className="w-2.5 h-2.5 text-sky-500" />
                                    <span>Firebase Live</span>
                                </span>
                            )}
                        </div>
                        <p className="text-sm text-slate-500 mt-1 max-w-2xl leading-relaxed">{STEP_HINTS[activeTab]}</p>
                        {activeTab === 'verification' && (
                            <div className="mt-3 max-w-md">
                                <div className="flex justify-between text-xs font-semibold text-slate-600 mb-1"><span>Checks started</span><span>{startedChecks} of {CHECK_DEFS.length}</span></div>
                                <div role="progressbar" aria-label="Checks started" aria-valuemin={0} aria-valuemax={CHECK_DEFS.length} aria-valuenow={startedChecks} className="h-2 rounded-full bg-slate-200 overflow-hidden">
                                    <motion.div className="h-full rounded-full bg-indigo-600" initial={false} animate={{ width: `${Math.round((startedChecks / CHECK_DEFS.length) * 100)}%` }} transition={{ duration: reduceMotion ? 0 : 0.4, ease: 'easeOut' }} />
                                </div>
                            </div>
                        )}
                    </div>
                {/* ─── Remote Review Notification Banners ─────────────────────────── */}
                {currentRole === 'senior' && auditHeader.auditStatus === 'SUBMITTED_FOR_REVIEW' && (
                    <div className="w-full mt-2 bg-gradient-to-r from-amber-50 via-orange-50 to-amber-50 border border-amber-300 rounded-2xl p-4 shadow-xs flex items-center justify-between flex-wrap gap-3 animate-in fade-in">
                        <div className="flex items-start gap-3">
                            <div className="p-2.5 bg-amber-200/70 text-amber-900 rounded-xl">
                                <Clock className="w-5 h-5 text-amber-800 animate-pulse" />
                            </div>
                            <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-xs font-bold text-amber-950 uppercase tracking-wider">
                                        Cloud Review Assignment Pending Your Sign-Off
                                    </span>
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-200 text-amber-900">
                                        {cloudAuditRecord?.priority || reviewPriority || 'Standard Review'}
                                    </span>
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 flex items-center gap-1">
                                        <Cloud className="w-2.5 h-2.5" /> Firebase Cloud Synced
                                    </span>
                                </div>
                                <p className="text-xs text-slate-700 mt-1">
                                    Submitted by Article: <strong className="text-slate-900">{auditHeader.preparedBy || 'Junior Article'}</strong> to Senior Partner: <strong className="text-indigo-900">{auditHeader.reviewedBy || 'Senior CA Partner'}</strong>
                                </p>
                                {(auditHeader.generalSummary || cloudAuditRecord?.submissionNotes) && (
                                    <div className="mt-2 text-xs text-amber-950 bg-white/80 border border-amber-200 rounded-xl p-2.5 font-medium shadow-2xs">
                                        <span className="font-bold text-amber-900">Junior Handover Note: </span>
                                        {auditHeader.generalSummary || cloudAuditRecord?.submissionNotes}
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={handleApprove}
                                className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer transition active:scale-95"
                            >
                                <CheckCircle2 className="w-4 h-4" />
                                <span>Accept &amp; Sign-Off</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setRevisionModalOpen(true)}
                                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 shadow-2xs cursor-pointer transition active:scale-95"
                            >
                                <AlertCircle className="w-4 h-4 text-rose-600" />
                                <span>Request Revision</span>
                            </button>
                        </div>
                    </div>
                )}

                {currentRole === 'junior' && auditHeader.auditStatus === 'SUBMITTED_FOR_REVIEW' && (
                    <div className="w-full mt-2 bg-blue-50/80 border border-blue-200 rounded-2xl p-3 shadow-2xs flex items-center justify-between flex-wrap gap-2 text-xs">
                        <div className="flex items-center gap-2.5">
                            <div className="p-1.5 bg-blue-100 text-blue-700 rounded-lg">
                                <Cloud className="w-4 h-4 text-blue-600" />
                            </div>
                            <div>
                                <span className="font-bold text-blue-900">Submitted to Senior Partner: </span>
                                <strong className="text-indigo-900">{auditHeader.reviewedBy || 'Senior CA Partner'}</strong>
                                <span className="text-slate-500 ml-2">Audit working papers are synchronized in Firebase Cloud and locked for Junior editing during review.</span>
                            </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 font-bold text-[11px] flex items-center gap-1">
                            <Clock className="w-3 h-3 text-blue-600" /> Under Senior Review
                        </span>
                    </div>
                )}

                {auditHeader.auditStatus === 'REVISION_REQUESTED' && (
                    <div className="w-full mt-2 bg-gradient-to-r from-rose-50 via-pink-50 to-rose-50 border border-rose-300 rounded-2xl p-4 shadow-xs space-y-3 animate-in fade-in">
                        <div className="flex items-start justify-between flex-wrap gap-3">
                            <div className="flex items-start gap-3">
                                <div className="p-2.5 bg-rose-200/70 text-rose-900 rounded-xl">
                                    <AlertCircle className="w-5 h-5 text-rose-700 animate-pulse" />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-xs font-bold text-rose-950 uppercase tracking-wider">
                                            Senior Working Paper Revision Requested
                                        </span>
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-200 text-rose-900">
                                            By {auditHeader.reviewedBy || 'Senior Partner'}
                                        </span>
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                                            🔓 Unlocked for Junior Edits
                                        </span>
                                    </div>
                                    <p className="text-xs text-rose-900/80 mt-0.5">
                                        Please address all senior review queries below before re-submitting for sign-off.
                                    </p>
                                </div>
                            </div>

                            {currentRole === 'junior' && (
                                <button
                                    type="button"
                                    onClick={handleOpenSubmitReviewModal}
                                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white shadow-xs cursor-pointer transition"
                                >
                                    <Send className="w-3.5 h-3.5" />
                                    <span>Re-Submit for Senior Review</span>
                                </button>
                            )}
                        </div>

                        {/* Structured Feedback & Junior Checkoff Tracker */}
                        <div className="bg-white/90 border border-rose-200 rounded-xl p-3 text-xs space-y-2">
                            <div className="font-bold text-rose-950 flex items-center justify-between">
                                <span className="flex items-center gap-1.5">
                                    <ListChecks className="w-4 h-4 text-rose-600" />
                                    <span>Senior Review Queries &amp; Action Items:</span>
                                </span>
                                <span className="text-[11px] text-slate-500 font-normal">
                                    Check off items as you resolve them in the working papers
                                </span>
                            </div>

                            <div className="space-y-1.5 text-slate-800 font-mono text-[11px] bg-rose-50/50 p-2.5 rounded-lg border border-rose-100">
                                {(auditHeader.seniorReviewNotes || 'Please rectify findings and re-submit.')
                                    .split('\n')
                                    .filter(line => line.trim())
                                    .map((line, idx) => (
                                        <label
                                            key={idx}
                                            className="flex items-start gap-2 cursor-pointer hover:bg-rose-100/50 p-1 rounded transition"
                                        >
                                            <input
                                                type="checkbox"
                                                checked={!!resolvedRevisionPoints[`point_${idx}`]}
                                                onChange={(e) => setResolvedRevisionPoints(prev => ({
                                                    ...prev,
                                                    [`point_${idx}`]: e.target.checked
                                                }))}
                                                className="mt-0.5 rounded border-rose-300 text-rose-600 focus:ring-rose-500"
                                            />
                                            <span className={resolvedRevisionPoints[`point_${idx}`] ? 'line-through text-slate-500' : 'text-slate-800'}>
                                                {line}
                                            </span>
                                        </label>
                                    ))}
                            </div>
                        </div>
                    </div>
                )}
                {activeTab === 'overview' && (
                    <OverviewStep
                        periodLabel={`${selectedMonth} ${selectedFy}`}
                        statusLabel={getStatusBadgeInfo(auditHeader.auditStatus).label}
                        startedChecks={startedChecks}
                        issueChecks={Object.values(checkStatus).filter(v => v === 'issue').length}
                        openObservations={observations.filter(o => o.status === 'Open').length}
                        openPendingPoints={pendingPoints.filter(p => p.status !== 'Cleared').length}
                        onGoTo={target => setActiveTab(target)}
                    />
                )}

                {/* ─── TAB 1: Basic Details & Scope ─────────────────────────────────── */}
                <AnimatePresence mode="wait" initial={false}>
                <motion.div key={activeTab} className="space-y-5" {...motionProps(8)}>
                {activeTab === 'scope' && (
                    <StartStep auditHeader={auditHeader} availableSeniorOptions={availableSeniorOptions} customSeniorName={customSeniorName} handleAddTeamMember={handleAddTeamMember} handleApplyPreset={handleApplyPreset} handleRemoveTeamMember={handleRemoveTeamMember} handleToggleMonthInMultiMode={handleToggleMonthInMultiMode} handleUpdateTeamMember={handleUpdateTeamMember} isJuniorAllowedToEdit={isJuniorAllowedToEdit} normalizedTeamMembers={normalizedTeamMembers} observations={observations} selectedFy={selectedFy} selectedMonth={selectedMonth} selectedSenior={selectedSenior} setActiveTab={setActiveTab} setAuditHeader={setAuditHeader} setCustomSeniorName={setCustomSeniorName} setSelectedMonth={(m: string) => guardedChange(() => setSelectedMonth(m))} setSelectedSenior={setSelectedSenior} />
                )}

                {/* ─── TAB 2: Profitability Status (Schedule III P&L) ────────── */}
                {activeTab === 'profitability' && (
                    <ProfitStep activeClient={activeClient} handleLoadProfitabilityFromFile={handleLoadProfitabilityFromFile} handleResetProfitability={handleResetProfitability} handleUpdateProfitabilityItem={handleUpdateProfitabilityItem} handleUpdateProfitabilityRemark={handleUpdateProfitabilityRemark} loadingProfitability={loadingProfitability} profitability={profitability} profitabilityFilePath={profitabilityFilePath} selectedFy={selectedFy} selectedMonth={selectedMonth} setProfitabilityFilePath={setProfitabilityFilePath} setShowNotesGuidance={setShowNotesGuidance} showNotesGuidance={showNotesGuidance} />
                )}

                {/* ─── TAB 3: Core Verification Workings (3.1–3.13) ────────────────── */}
                {activeTab === 'verification' && (
                    <VerificationStep checkStatus={checkStatus} checkDone={checkDone} onToggleCheckDone={handleToggleCheckDone} onJuniorNoteChange={handleJuniorNoteChange} handleLoadPurchaseRecoRun={handleLoadPurchaseRecoRun} isLoadingPurchaseReco={isLoadingPurchaseReco} purchaseRecoOverwrite={purchaseRecoOverwrite} setPurchaseRecoOverwrite={setPurchaseRecoOverwrite} purchaseRecoSource={purchaseRecoSource} handleLoadSalesRecoFolderRun={handleLoadSalesRecoFolderRun} handleUpdateFixedAsset={handleUpdateFixedAsset} handleSyncProvisionsFromTally={handleSyncProvisionsFromTally} handleUpdateProvisionFlag={handleUpdateProvisionFlag} handleUpdateProvisionRemark={handleUpdateProvisionRemark} handleSyncCapitalFromTally={handleSyncCapitalFromTally} isSyncingCapital={isSyncingCapital} handleSyncLoansFromTally={handleSyncLoansFromTally} isSyncingLoans={isSyncingLoans} handleSyncDebtorsFromTally={handleSyncDebtorsFromTally} handleUpdatePartyRemark={handleUpdatePartyRemark} handleSelectPartyTdsRun={handleSelectPartyTdsRun} partyTdsRunId={partyTdsRunId} isSyncingParties={isSyncingParties} isSyncingExpenses={isSyncingExpenses} handleSyncExpensesFromTally={handleSyncExpensesFromTally} handleSaveQueryRemark={handleSaveQueryRemark} tdsRecon={verification?.bankLoans?.tdsRecon} handleScanTdsLedgers={handleScanTdsLedgers} isScanningTdsLedgers={isScanningTdsLedgers} tdsLedgerOptions={tdsLedgerOptions} handleSelectTdsLedger={handleSelectTdsLedger} isSyncingTds={isSyncingTds} handleUpload26AS={handleUpload26AS} isUploadingTds={isUploadingTds} handleToggleQueryCleared={handleToggleQueryCleared}isSyncingProvisions={isSyncingProvisions} handleConnectTally={handleConnectTally} handleSyncBanksFromTally={handleSyncBanksFromTally} isTallyOnline={isTallyOnline} isPingingTally={isPingingTally} isSyncingBanks={isSyncingBanks} tallyCompanyName={tallyCompanyName} gstClients={gstClients} recoClientGstin={recoClientGstin} setRecoClientGstin={setRecoClientGstin} purchaseRecoRuns={purchaseRecoRuns} selectedPurchaseRunId={selectedPurchaseRunId} setSelectedPurchaseRunId={setSelectedPurchaseRunId}activeGstSubTab={activeGstSubTab} auditHeader={auditHeader} bankAddType={bankAddType} bankFacilitiesTotals={bankFacilitiesTotals} bankPart={bankPart} bankPartFacilities={bankPartFacilities} cashScan={cashScan} cashScanUnsaved={cashScanUnsaved} cashSyncNote={cashSyncNote} filteredTdsRows={filteredTdsRows} handleAddBankFacility={handleAddBankFacility} handleAddRocLoan={handleAddRocLoan} handleAddTdsSection={handleAddTdsSection} handleCashCancel={handleCashCancel} handleCashSave={handleCashSave} handleCashSync={handleCashSync} handleDeleteBankFacility={handleDeleteBankFacility} handleDeleteRocLoan={handleDeleteRocLoan} handleDeleteTdsSection={handleDeleteTdsSection} handleDownloadExcel={handleDownloadExcel} handleDownloadPurchaseAttachment={handleDownloadPurchaseAttachment} handleDownloadSalesAttachment={handleDownloadSalesAttachment} handleDownloadTdsAttachment={handleDownloadTdsAttachment} handleLinkPurchaseLocalPath={handleLinkPurchaseLocalPath} handleLinkSalesLocalPath={handleLinkSalesLocalPath} handleLinkTdsLocalPath={handleLinkTdsLocalPath} handleLoadSalesRecoRun={handleLoadSalesRecoRun} handleLoadTdsReco={handleLoadTdsReco} handlePurchaseFileUpload={handlePurchaseFileUpload} handleRemovePurchaseAttachment={handleRemovePurchaseAttachment} handleRemoveSalesAttachment={handleRemoveSalesAttachment} handleRemoveTdsAttachment={handleRemoveTdsAttachment} handleResetBankFacilities={handleResetBankFacilities} handleResetPurchaseMatrix={handleResetPurchaseMatrix} handleResetRocLoans={handleResetRocLoans} handleResetSalesMatrix={handleResetSalesMatrix} handleResetTdsMatrix={handleResetTdsMatrix} handleSalesFileUpload={handleSalesFileUpload} handleSeedActiveMonthIntoPurchaseMatrix={handleSeedActiveMonthIntoPurchaseMatrix} handleSeedActiveMonthIntoSalesMatrix={handleSeedActiveMonthIntoSalesMatrix} handleTdsFileUpload={handleTdsFileUpload} handleUpdate26AS={handleUpdate26AS} handleUpdateBankFacility={handleUpdateBankFacility} handleUpdatePurchaseMatrixCell={handleUpdatePurchaseMatrixCell} handleUpdatePurchaseRemarks={handleUpdatePurchaseRemarks} handleUpdateRocLoan={handleUpdateRocLoan} handleUpdateSalesMatrixCell={handleUpdateSalesMatrixCell} handleUpdateSalesRemarks={handleUpdateSalesRemarks} handleUpdateTdsSectionRow={handleUpdateTdsSectionRow} isBankActive={isBankActive} isCashSaving={isCashSaving} isCashSyncing={isCashSyncing} isGstActive={isGstActive} isJuniorAllowedToEdit={isJuniorAllowedToEdit} isLoadingSalesReco={isLoadingSalesReco} isLoadingTdsReco={isLoadingTdsReco} isVerificationSubTabOpen={isVerificationSubTabOpen} matrixData={matrixData} matrixTotals={matrixTotals} observations={observations} purchaseFileInputRef={purchaseFileInputRef} purchaseLocalPathInput={purchaseLocalPathInput} purchaseMatrixData={purchaseMatrixData} purchaseMatrixTotals={purchaseMatrixTotals} purchaseMatrixViewMode={purchaseMatrixViewMode} purchaseSelectedPeriod={purchaseSelectedPeriod} renderVouchingScopeSection={renderVouchingScopeSection} rocLoansData={rocLoansData} rocLoansTotals={rocLoansTotals} salesFileInputRef={salesFileInputRef} salesLocalPathInput={salesLocalPathInput} salesMatrixViewMode={salesMatrixViewMode} salesRecoOverwrite={salesRecoOverwrite} salesRecoRuns={salesRecoRuns} salesRecoSource={salesRecoSource} salesSelectedPeriod={salesSelectedPeriod} selectedFy={selectedFy} selectedMonth={selectedMonth} selectedSalesRunId={selectedSalesRunId} selectedTdsRunId={selectedTdsRunId} setGstSubTab={setGstSubTab} setIsVerificationSubTabOpen={setIsVerificationSubTabOpen} setPurchaseLocalPathInput={setPurchaseLocalPathInput} setPurchaseMatrixViewMode={setPurchaseMatrixViewMode} setPurchaseSelectedPeriod={setPurchaseSelectedPeriod} setSalesLocalPathInput={setSalesLocalPathInput} setSalesMatrixViewMode={setSalesMatrixViewMode} setSalesRecoOverwrite={setSalesRecoOverwrite} setSalesSelectedPeriod={setSalesSelectedPeriod} setSelectedSalesRunId={setSelectedSalesRunId} setSelectedTdsRunId={setSelectedTdsRunId} setTdsLocalPathInput={setTdsLocalPathInput} setTdsMatrixFilter={setTdsMatrixFilter} setTdsRecoOverwrite={setTdsRecoOverwrite} setVerificationSubTab={setVerificationSubTab} tdsFileInputRef={tdsFileInputRef} tdsLocalPathInput={tdsLocalPathInput} tdsMatrixFilter={tdsMatrixFilter} tdsMatrixTotals={tdsMatrixTotals} tdsRecoOverwrite={tdsRecoOverwrite} tdsRecoRuns={tdsRecoRuns} tdsRecoSource={tdsRecoSource} tdsSectionMatrixData={tdsSectionMatrixData} verification={verification} verificationSubTab={verificationSubTab} verificationSubTabs={verificationSubTabs} />
                )}

                {/* ─── TAB 4: Ratio Analysis (placeholder; ratio calculations to be built) ─── */}
                {activeTab === 'ratio' && <RatiosPanel port={Number(tallyPort) || 9000} />}

                {/* ─── TAB 4: Current Period Observations ─────────────────────────── */}
                {activeTab === 'observations' && (
                    <ObservationsStep handleAddObservation={handleAddObservation} handleDeleteObservation={handleDeleteObservation} handlePromoteToPendingPoint={handlePromoteToPendingPoint} handleUpdateObservationResponse={handleUpdateObservationResponse} isJuniorAllowedToEdit={isJuniorAllowedToEdit} newObs={newObs} observations={observations} setNewObs={setNewObs} />
                )}

                {/* ─── TAB 5: Previous Audit Pending Points ────────────────────────── */}
                {activeTab === 'pending' && (
                    <div className="space-y-4">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                            <div>
                                <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                    Pending points from previous months
                                </h2>
                                <p className="text-xs text-slate-500">
                                    Open queries carried forward from earlier months. Clear each one when resolved.
                                </p>
                            </div>

                            {/* Filter Chips */}
                            <div className="flex items-center gap-1 bg-slate-100 border border-slate-200 rounded-xl p-1 text-xs font-semibold">
                                {(['All', 'Pending', 'In Progress', 'Cleared'] as const).map(f => (
                                    <button
                                        key={f}
                                        type="button"
                                        onClick={() => setPendingFilter(f)}
                                        className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                                            pendingFilter === f
                                                ? 'bg-white text-slate-900 shadow-xs font-bold'
                                                : 'text-slate-600 hover:text-slate-900'
                                        }`}
                                    >
                                        {f}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Pending Points List */}
                        <div className="space-y-3">
                            {(pendingPoints || [])
                                .filter(p => pendingFilter === 'All' || p.status === pendingFilter)
                                .map(point => (
                                    <div key={point.id} className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 space-y-3 text-xs">
                                        <div className="flex items-start justify-between gap-4">
                                            <div className="space-y-1">
                                                <div className="flex items-center gap-2">
                                                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase font-mono ${
                                                        point.status === 'Cleared'
                                                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                            : point.status === 'In Progress'
                                                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                                                    }`}>
                                                        {point.status}
                                                    </span>
                                                    <span className="text-slate-500 font-mono text-[11px]">{point.originMonth} {point.originFy}</span>
                                                    <h3 className="text-sm font-bold text-slate-900">{point.pointTitle}</h3>
                                                </div>
                                                <CollapsibleDescription text={point.pointDescription} />
                                            </div>

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setSelectedPendingPoint(point);
                                                    setResolveStatus(point.status === 'Cleared' ? 'Cleared' : 'In Progress');
                                                    setResolveRemarks(point.resolutionRemarks || '');
                                                    setResolveModalOpen(true);
                                                }}
                                                className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 text-xs font-bold transition shadow-2xs cursor-pointer"
                                            >
                                                Update Status
                                            </button>
                                        </div>

                                        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-3 border-t border-slate-100 text-[11px]">
                                            <div>
                                                <span className="text-slate-500 font-semibold block mb-0.5">Assigned To</span>
                                                <span className="text-slate-900 font-medium">{point.assignedTo || 'Unassigned'}</span>
                                            </div>
                                            <div>
                                                <span className="text-slate-500 font-semibold block mb-0.5">Target Date</span>
                                                <span className="text-slate-700 font-mono">{point.targetDate || 'Immediate'}</span>
                                            </div>
                                            <div>
                                                <span className="text-slate-500 font-semibold block mb-0.5">Resolution Remarks</span>
                                                <span className="text-slate-600 italic">{point.resolutionRemarks || 'Open'}</span>
                                            </div>
                                            <div>
                                                <span className="text-slate-500 font-semibold block mb-0.5">Resolution Trail</span>
                                                <span className="text-emerald-700 font-semibold">
                                                    {point.status === 'Cleared' ? `Cleared in ${point.resolvedInMonth} by ${point.verifiedBy}` : 'Pending Action'}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                        </div>
                    </div>
                )}
                </motion.div>
                </AnimatePresence>
                </main>
            </div>

            {/* ─── Modal 0: Submit for Senior Review Modal (Junior -> Senior Selection with Firebase Cloud Sync) ─── */}
            {submitReviewModalOpen && (
                <div role="dialog" aria-modal="true" className="fixed inset-0 bg-slate-50/40 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
                    <div className="bg-white border border-slate-200 rounded-2xl max-w-xl w-full p-6 space-y-4 shadow-2xl">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <div className="flex items-center gap-2.5">
                                <div className="p-2 bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-xl shadow-xs">
                                    <Cloud className="w-5 h-5 text-slate-900" />
                                </div>
                                <div>
                                    <h3 className="text-sm font-bold text-slate-900">Submit for Senior Partner Review</h3>
                                    <p className="text-xs text-slate-500">Firebase Cloud Remote Maker-Checker Submission</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSubmitReviewModalOpen(false)}
                                className="text-slate-500 hover:text-slate-600 cursor-pointer p-1 rounded-lg hover:bg-slate-100 transition"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="space-y-3.5 text-xs">
                            {/* Client & Period Header Card */}
                            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between">
                                <div>
                                    <span className="text-[10px] uppercase font-bold text-slate-500">Client &amp; Period</span>
                                    <div className="font-bold text-slate-900">{activeClient.legalName}</div>
                                    <div className="text-[11px] text-slate-500 font-mono">{selectedClientGstin} | {selectedMonth} {selectedFy}</div>
                                </div>
                                <div className="text-right">
                                    <span className="text-[10px] uppercase font-bold text-slate-500">Total Observations</span>
                                    <div className="font-bold text-amber-700">{observations.length} Findings</div>
                                </div>
                            </div>

                            {/* Senior Selection Dropdown */}
                            <div>
                                <label className="block text-slate-700 font-bold mb-1">
                                    Select Senior CA Reviewer / Partner: <span className="text-rose-500">*</span>
                                </label>
                                <select
                                    value={selectedSenior}
                                    onChange={(e) => setSelectedSenior(e.target.value)}
                                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                                >
                                    {availableSeniorOptions.length > 0 ? (
                                        availableSeniorOptions.map((opt) => (
                                            <option key={opt} value={opt}>{opt}</option>
                                        ))
                                    ) : (
                                        <option value="" disabled>-- No Senior Auditors Configured --</option>
                                    )}
                                    <option value="__custom__">➕ Custom Senior Partner / Manager...</option>
                                </select>

                                {selectedSenior === '__custom__' && (
                                    <input
                                        type="text"
                                        value={customSeniorName}
                                        onChange={(e) => setCustomSeniorName(e.target.value)}
                                        placeholder="Enter Senior CA / Partner Full Name"
                                        className="mt-2 w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                                    />
                                )}
                            </div>

                            {/* Junior Name & Priority */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-slate-700 font-semibold mb-1">Prepared By (Junior Article):</label>
                                    <input
                                        type="text"
                                        value={auditHeader.preparedBy || ''}
                                        onChange={(e) => setAuditHeader(prev => ({ ...prev, preparedBy: e.target.value }))}
                                        placeholder="Junior Article Name"
                                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-slate-700 font-semibold mb-1">Review Urgency:</label>
                                    <select
                                        value={reviewPriority}
                                        onChange={(e) => setReviewPriority(e.target.value as any)}
                                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                                    >
                                        <option value="Normal">🟢 Standard Review</option>
                                        <option value="High">🟠 High Priority (Variances)</option>
                                        <option value="Urgent (GST Deadline)">🔴 Urgent (GST 20th Filing Deadline)</option>
                                    </select>
                                </div>
                            </div>

                            {/* Handover Scrutiny Notes */}
                            <div>
                                <label className="block text-slate-700 font-semibold mb-1">
                                    Handover Notes &amp; Specific Areas for Partner Attention:
                                </label>
                                <textarea
                                    rows={3}
                                    value={submissionNotes}
                                    onChange={(e) => setSubmissionNotes(e.target.value)}
                                    placeholder="e.g. Sales Reco 12M checked with Books; DRC-01B variance of ₹90k observed in October; 2B missing credits listed in OBS-01; please verify before final sign-off."
                                    className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500 resize-none"
                                />

                                {/* Quick Presets */}
                                <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                                    <span className="text-[10px] text-slate-500 font-semibold">Quick Presets:</span>
                                    {[
                                        'All 5 registers vouching completed with zero discrepancies.',
                                        'DRC-01B sales tax variance requires partner review.',
                                        'Inward 2B missing ITC flagged to management.',
                                        'Schedule III P&L numbers cross-verified with client trial balance.'
                                    ].map((preset) => (
                                        <button
                                            key={preset}
                                            type="button"
                                            onClick={() => setSubmissionNotes(prev => prev ? `${prev}\n• ${preset}` : `• ${preset}`)}
                                            className="text-[10px] bg-slate-100 hover:bg-amber-50 hover:text-amber-800 text-slate-600 px-2 py-0.5 rounded-lg border border-slate-200 transition cursor-pointer"
                                        >
                                            + {preset.slice(0, 32)}...
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Remote Notice */}
                            <div className="p-2.5 bg-amber-50/70 border border-amber-200/80 rounded-xl flex items-start gap-2 text-[11px] text-amber-900">
                                <Cloud className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                                <span>
                                    Submitting will instantly broadcast this working paper to <strong>Firebase Cloud</strong>. The selected Senior Partner will receive a real-time alert and can review and approve remotely from any device.
                                </span>
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                            <button
                                type="button"
                                onClick={() => setSubmitReviewModalOpen(false)}
                                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmSubmitForReview}
                                disabled={isSubmittingCloud}
                                className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white transition shadow-sm cursor-pointer disabled:opacity-50"
                            >
                                {isSubmittingCloud ? (
                                    <>
                                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                        <span>Broadcasting to Firebase...</span>
                                    </>
                                ) : (
                                    <>
                                        <Send className="w-3.5 h-3.5" />
                                        <span>Confirm &amp; Submit to Senior</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ─── Modal 1: Request Revision Modal (Senior) ──────────────────────── */}
            {revisionModalOpen && (
                <div role="dialog" aria-modal="true" className="fixed inset-0 bg-slate-50/40 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
                    <div className="bg-white border border-slate-200 rounded-2xl max-w-xl w-full p-6 space-y-4 shadow-2xl">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <div className="flex items-center gap-2.5">
                                <div className="p-2 bg-gradient-to-br from-rose-500 to-red-600 text-white rounded-xl shadow-xs">
                                    <AlertCircle className="w-5 h-5 text-slate-900" />
                                </div>
                                <div>
                                    <h3 className="text-sm font-bold text-slate-900">Request Working Paper Revision</h3>
                                    <p className="text-xs text-slate-500">Provide structured comments &amp; instructions for the Junior Article</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setRevisionModalOpen(false)}
                                className="text-slate-500 hover:text-slate-600 cursor-pointer p-1 rounded-lg hover:bg-slate-100 transition"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="space-y-3.5 text-xs">
                            {/* Target Section & Severity Controls */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-slate-700 font-bold mb-1">Target Section:</label>
                                    <select
                                        value={revisionSection}
                                        onChange={(e) => setRevisionSection(e.target.value)}
                                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500"
                                    >
                                        <option value="General Scrutiny / Overall Working Paper">General Scrutiny / Overall</option>
                                        <option value="3.1 Sales Reco (Books vs GSTR-1 vs 3B)">3.1 Sales Reco &amp; Turnover</option>
                                        <option value="3.2 Purchase Reco (Books vs GSTR-2B)">3.2 Purchase Reco &amp; 2B ITC</option>
                                        <option value="3.3 TDS Working & Form 26Q">3.3 TDS Working</option>
                                        <option value="3.4 Bank Statements, BRS & AIS/26AS">3.4 Bank Statements &amp; AIS</option>
                                        <option value="3.5 New Loans & ROC Charges CHG-1/4">3.5 Loans &amp; ROC Charges</option>
                                        <option value="3.6 Cash 40A(3) Compliance & Negative Cash">3.6 Cash 40A(3) Compliance</option>
                                        <option value="4.1 PF, ESIC & PT Salary Compliances">4.1 PF, ESIC &amp; PT Deadlines</option>
                                        <option value="4.2 Categorized Audit Observations">4.2 Audit Observations</option>
                                        <option value="5.1 Previous Pending Points">5.1 Pending Points Tracker</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-slate-700 font-bold mb-1">Query Severity:</label>
                                    <select
                                        value={revisionSeverity}
                                        onChange={(e) => setRevisionSeverity(e.target.value as any)}
                                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500"
                                    >
                                        <option value="Mandatory Fix">🔴 Mandatory Rectification</option>
                                        <option value="Clarification">🟠 Clarification / Vouchers Needed</option>
                                        <option value="Advisory">🟡 Advisory / Client Recommendation</option>
                                    </select>
                                </div>
                            </div>

                            {/* Detailed Instructions Editor */}
                            <div>
                                <label className="block text-slate-700 font-bold mb-1">
                                    Review Instructions &amp; Action Items for Junior: <span className="text-rose-500">*</span>
                                </label>
                                <textarea
                                    rows={4}
                                    value={revisionNotes}
                                    onChange={(e) => setRevisionNotes(e.target.value)}
                                    placeholder="Enter point-by-point instructions for the junior auditor (e.g. • Purchase 2B missing ITC bills must be verified. • Cash payment over ₹10k needs PAN declaration)..."
                                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-xs text-slate-900 focus:outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20 resize-none font-mono"
                                />

                                {/* Quick Presets for Senior */}
                                <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                                    <span className="text-[10px] text-slate-500 font-semibold">Quick Query Presets:</span>
                                    {[
                                        'Inward 2B missing ITC requires vendor tax invoices before claim.',
                                        'Cash payment exceeding ₹10,000 u/s 40A(3) requires justification.',
                                        'DRC-01B turnover variance between Books & GSTR-1 requires reconciliation.',
                                        'PF deposit past 15th flagged for Section 36(1)(va) disallowance.',
                                        'Bank reconciliation statement (BRS) missing supporting confirmation.'
                                    ].map((preset) => (
                                        <button
                                            key={preset}
                                            type="button"
                                            onClick={() => setRevisionNotes(prev => prev ? `${prev}\n• ${preset}` : `• ${preset}`)}
                                            className="text-[10px] bg-slate-100 hover:bg-rose-50 hover:text-rose-800 text-slate-600 px-2 py-0.5 rounded-lg border border-slate-200 transition cursor-pointer"
                                        >
                                            + {preset.slice(0, 32)}...
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 text-[11px] text-rose-900">
                                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                                <span>
                                    Sending this revision request will automatically update Firebase Cloud, alert the Junior Article, and <strong>unlock the working papers</strong> for data corrections.
                                </span>
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                            <button
                                type="button"
                                onClick={() => setRevisionModalOpen(false)}
                                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 text-xs font-semibold hover:bg-slate-200 cursor-pointer transition"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleRequestRevision}
                                disabled={!revisionNotes.trim()}
                                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 shadow-sm cursor-pointer disabled:opacity-50 transition"
                            >
                                Send Revision Request
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ─── Modal 1.5: Senior Review Requests Hub (Pending Queue Inbox) ───── */}
            {seniorQueueModalOpen && (
                <div role="dialog" aria-modal="true" className="fixed inset-0 bg-slate-50/40 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
                    <div className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
                        {/* Header */}
                        <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                            <div className="flex items-center gap-3">
                                <div className="p-2.5 bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-xl shadow-xs">
                                    <Inbox className="w-5 h-5 text-slate-900" />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h3 className="text-base font-bold text-slate-900">Senior Review Requests Hub</h3>
                                        <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                                            {pendingReviewsQueue.length} Pending
                                        </span>
                                    </div>
                                    <p className="text-xs text-slate-500">
                                        Audits submitted by Junior Articles awaiting senior partner review &amp; sign-off
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSeniorQueueModalOpen(false)}
                                className="text-slate-500 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        {/* Search & Senior Filter Toolbar */}
                        <div className="p-3 border-b border-slate-100 bg-white space-y-2.5">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-2">
                                    <UserCheck className="w-4 h-4 text-indigo-600 shrink-0" />
                                    <span className="text-xs font-bold text-slate-700">Filter By Assigned Senior:</span>
                                    <select
                                        value={activeSeniorReviewer}
                                        onChange={(e) => setActiveSeniorReviewer(e.target.value)}
                                        className="bg-indigo-50/70 border border-indigo-200 text-indigo-950 text-xs font-bold rounded-lg px-2.5 py-1 focus:outline-none cursor-pointer"
                                    >
                                        <option value="ALL">🌟 All Senior Partners (Firm Wide)</option>
                                        {availableSeniorOptions.map(opt => (
                                            <option key={opt} value={opt}>{opt}</option>
                                        ))}
                                    </select>
                                </div>
                                <div className="text-xs font-semibold text-slate-500">
                                    {pendingReviewsQueue.length} Audit{pendingReviewsQueue.length === 1 ? '' : 's'} Pending Sign-Off
                                </div>
                            </div>
                            <input
                                type="text"
                                value={queueSearchQuery}
                                onChange={(e) => setQueueSearchQuery(e.target.value)}
                                placeholder="Filter pending reviews by client name, GSTIN, period or article..."
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                        </div>

                        {/* Content Body */}
                        <div className="p-5 overflow-y-auto space-y-3.5 flex-1 bg-slate-50/30">
                            {(() => {
                                const q = queueSearchQuery.toLowerCase().trim();
                                const filtered = pendingReviewsQueue.filter(item => {
                                    if (activeSeniorReviewer !== 'ALL') {
                                        if (!isSeniorAssigned(item.reviewedBy, activeSeniorReviewer)) return false;
                                    }
                                    if (!q) return true;
                                    return (item.clientName || '').toLowerCase().includes(q) ||
                                        (item.clientGstin || '').toLowerCase().includes(q) ||
                                        (item.month || '').toLowerCase().includes(q) ||
                                        (item.preparedBy || '').toLowerCase().includes(q) ||
                                        (item.reviewedBy || '').toLowerCase().includes(q);
                                });

                                if (filtered.length === 0) {
                                    return (
                                        <div className="py-12 text-center space-y-3">
                                            <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto border border-amber-200">
                                                <FileCheck2 className="w-6 h-6" />
                                            </div>
                                            <div className="font-bold text-slate-700 text-sm">
                                                {pendingReviewsQueue.length === 0 ? 'All Caught Up! No Pending Reviews' : 'No matching audits found'}
                                            </div>
                                            <p className="text-xs text-slate-500 max-w-sm mx-auto">
                                                {pendingReviewsQueue.length === 0
                                                    ? 'When Junior Articles submit monthly audits for your review via Firebase Cloud, they will appear here instantly.'
                                                    : 'Try adjusting your search query filter.'}
                                            </p>
                                        </div>
                                    );
                                }

                                return filtered.map((item) => {
                                    const { targetGstin, targetFy, targetMonth, targetClientName } = resolveAuditIdentifiers(item);
                                    return (
                                    <div
                                        key={item.id}
                                        className="bg-white border border-slate-200 hover:border-amber-300 rounded-2xl p-4 shadow-2xs hover:shadow-sm transition space-y-3"
                                    >
                                        <div className="flex items-start justify-between flex-wrap gap-2">
                                            <div>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="font-bold text-slate-900 text-sm">
                                                        {targetGstin ? (item.clientName || targetClientName) : (
                                                            <span className="text-amber-800 flex items-center gap-1.5">
                                                                <span>{item.clientName || 'Unassigned Client'}</span>
                                                                <span className="text-[10px] font-bold text-amber-700 bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded-md">
                                                                    No Client Master
                                                                </span>
                                                            </span>
                                                        )}
                                                    </span>
                                                    <span className={`font-mono text-[11px] px-2 py-0.5 rounded-lg border ${
                                                        targetGstin
                                                            ? 'text-slate-500 bg-slate-100 border-slate-200'
                                                            : 'text-amber-800 bg-amber-50 border-amber-300 font-semibold'
                                                    }`}>
                                                        {targetGstin || 'No GSTIN'}
                                                    </span>
                                                    <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-lg">
                                                        {item.month || targetMonth} {item.fy || targetFy}
                                                    </span>
                                                </div>
                                                <div className="text-xs text-slate-500 mt-1 flex items-center gap-2">
                                                    <span>Submitted by Article: <strong className="text-slate-800">{item.preparedBy || 'Junior Article'}</strong></span>
                                                    <span>•</span>
                                                    <span>Assigned to: <strong className="text-indigo-900">{item.reviewedBy || 'Senior Partner'}</strong></span>
                                                    {item.preparedAt && (
                                                        <>
                                                            <span>•</span>
                                                            <span className="text-slate-500">{new Date(item.preparedAt).toLocaleDateString()}</span>
                                                        </>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-2">
                                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                                    item.priority?.includes('Urgent')
                                                        ? 'bg-rose-100 text-rose-800 border border-rose-200 animate-pulse'
                                                        : item.priority?.includes('High')
                                                        ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                                        : 'bg-slate-100 text-slate-700'
                                                }`}>
                                                    {item.priority || 'Normal Priority'}
                                                </span>
                                            </div>
                                        </div>

                                        {/* Handover Note */}
                                        {item.submissionNotes && (
                                            <div className="text-xs text-amber-950 bg-amber-50/70 border border-amber-200 rounded-xl p-2.5">
                                                <span className="font-bold text-amber-900">Junior Article Note: </span>
                                                <span>{item.submissionNotes}</span>
                                            </div>
                                        )}

                                        {/* Warning for audits submitted before client creation */}
                                        {(!targetGstin || item.clientName === 'No Client Selected') && (
                                            <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-2.5 flex items-center justify-between gap-2 flex-wrap">
                                                <div className="flex items-center gap-2">
                                                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                                                    <span>This draft was submitted without selecting a client. Add a client to review, or dismiss this entry.</span>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setSeniorQueueModalOpen(false);
                                                        setIsAddClientModalOpen(true);
                                                    }}
                                                    className="text-xs font-bold text-indigo-700 hover:text-indigo-900 underline cursor-pointer"
                                                >
                                                    + Add Client Now
                                                </button>
                                            </div>
                                        )}

                                        {/* Metrics and Action Footer */}
                                        <div className="flex items-center justify-between pt-2 border-t border-slate-100 flex-wrap gap-2 text-xs">
                                            <div className="flex items-center gap-3 text-slate-600">
                                                <span>Total Findings: <strong className="text-slate-900">{item.observationsCount || 0}</strong></span>
                                                {Number(item.criticalObsCount || 0) > 0 && (
                                                    <span className="text-rose-700 font-bold">Critical: {item.criticalObsCount}</span>
                                                )}
                                                {Number(item.turnoverVariance || 0) !== 0 && (
                                                    <span className="text-amber-700">Turnover Diff: ₹{Math.abs(item.turnoverVariance || 0).toLocaleString('en-IN')}</span>
                                                )}
                                            </div>

                                            <div className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => handleDismissCloudAudit(item)}
                                                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 shadow-2xs cursor-pointer transition active:scale-95"
                                                    title="Dismiss or delete this invalid request from review inbox"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                    <span>Dismiss</span>
                                                </button>

                                                <button
                                                    type="button"
                                                    onClick={() => handleDirectAcceptAndApprove(item)}
                                                    className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer transition active:scale-95"
                                                    title="Accept audit and immediately sign off in cloud & local database"
                                                >
                                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                                    <span>Accept &amp; Sign-Off</span>
                                                </button>

                                                <button
                                                    type="button"
                                                    onClick={() => handleAcceptAndReview(item)}
                                                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 shadow-2xs cursor-pointer transition active:scale-95"
                                                    title="Open working papers in Senior Review mode to inspect substantive verifications"
                                                >
                                                    <Eye className="w-3.5 h-3.5" />
                                                    <span>Open &amp; Review</span>
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                );
                            });
                        })()}
                        </div>

                        {/* Footer */}
                        <div className="p-3 border-t border-slate-100 bg-white flex justify-end">
                            <button
                                type="button"
                                onClick={() => setSeniorQueueModalOpen(false)}
                                className="px-4 py-1.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ─── Modal 2: Release to Client Modal ──────────────────────────────── */}
            {releaseModalOpen && (
                <div role="dialog" aria-modal="true" className="fixed inset-0 bg-slate-50/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
                        <div className="flex items-center justify-between">
                            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                                <Send className="w-5 h-5 text-indigo-600" />
                                <span>Release Working Paper to Client</span>
                            </h3>
                            <button type="button" onClick={() => setReleaseModalOpen(false)} className="text-slate-500 hover:text-slate-600">
                                <X className="w-5 h-5" />
                            </button>
                        </div>
                        <p className="text-xs text-slate-500 leading-relaxed">
                            Releasing will auto-save the official Zero-Merge Excel report to the client's <strong>Released to Client</strong> folder and stamp the audit sign-off.
                        </p>

                        <div className="space-y-2 text-xs">
                            <label className="block text-slate-700 font-semibold">Release Channel:</label>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                {(['Directory', 'WhatsApp', 'Email'] as const).map(c => (
                                    <button
                                        key={c}
                                        type="button"
                                        onClick={() => setReleaseChannel(c)}
                                        className={`py-2 px-3 rounded-xl border font-bold text-xs transition cursor-pointer ${
                                            releaseChannel === c
                                                ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
                                                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                                        }`}
                                    >
                                        {c}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="space-y-2 text-xs">
                            <label htmlFor="partner-release-note" className="block text-slate-700 font-semibold">Partner release note:</label>
                            <textarea
                                id="partner-release-note"
                                rows={3}
                                value={auditHeader.partnerReleaseNote || ''}
                                onChange={e => setAuditHeader(prev => ({ ...prev, partnerReleaseNote: e.target.value }))}
                                className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-[13px] text-slate-800 focus-visible:outline-2 focus-visible:outline-indigo-600"
                            />
                        </div>

                        {openHighCount > 0 && (
                            <p role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-semibold text-rose-800">
                                Release blocked: {openHighCount} High {openHighCount === 1 ? 'query' : 'queries'} open in 3.12 or 3.13. Clear them first.
                            </p>
                        )}

                        <div className="flex justify-end gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => setReleaseModalOpen(false)}
                                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 text-xs font-semibold hover:bg-slate-200"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleReleaseToClient}
                                disabled={openHighCount > 0}
                                className="px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-600 text-white text-xs font-bold hover:from-indigo-500 hover:to-indigo-500 shadow-md shadow-indigo-200 disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                                Confirm &amp; Release
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ─── Modal 4: Resolve Pending Point Modal ──────────────────────────── */}
            {resolveModalOpen && selectedPendingPoint && (
                <div role="dialog" aria-modal="true" className="fixed inset-0 bg-slate-50/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
                        <div className="flex items-center justify-between">
                            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                                <Clock className="w-5 h-5 text-indigo-600" />
                                <span>Update Pending Action Item</span>
                            </h3>
                            <button type="button" onClick={() => setResolveModalOpen(false)} className="text-slate-500 hover:text-slate-600">
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="space-y-3 text-xs">
                            <div>
                                <span className="text-slate-500 font-semibold block mb-0.5">Point:</span>
                                <span className="text-slate-900 font-bold">{selectedPendingPoint.pointTitle}</span>
                            </div>

                            <div>
                                <label className="block text-slate-600 font-semibold mb-1">Status</label>
                                <select
                                    value={resolveStatus}
                                    onChange={(e) => setResolveStatus(e.target.value as any)}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:border-indigo-500"
                                >
                                    <option value="In Progress">In Progress</option>
                                    <option value="Cleared">Cleared</option>
                                </select>
                            </div>

                            <div>
                                <label className="block text-slate-600 font-semibold mb-1">Resolution Remarks</label>
                                <textarea
                                    rows={3}
                                    value={resolveRemarks}
                                    onChange={(e) => setResolveRemarks(e.target.value)}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-slate-900 focus:outline-none focus:border-indigo-500"
                                    placeholder="Enter resolution notes and voucher reference..."
                                />
                            </div>
                        </div>

                        <div className="flex justify-end gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => setResolveModalOpen(false)}
                                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 text-xs font-semibold hover:bg-slate-200"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleUpdatePendingPoint}
                                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 shadow-sm"
                            >
                                Update Item
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ─── Modal: Add New Client Master ─────────────────────────────────── */}
            {isAddClientModalOpen && (
                <div role="dialog" aria-modal="true" className="fixed inset-0 bg-slate-50/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl animate-pop-in">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <div className="flex items-center gap-2">
                                <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
                                    <Building2 className="w-4 h-4" />
                                </div>
                                <div>
                                    <h3 className="text-sm font-bold text-slate-900">Add New Monthly Audit Client</h3>
                                    <p className="text-[11px] text-slate-500">Dedicated Client Master for Statutory &amp; Monthly Audit (Independent from GST)</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsAddClientModalOpen(false)}
                                className="text-slate-500 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        {/* Tally Live Autofill Banner */}
                        {isTallyOnline && tallyCompanyName && (
                            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <span className="text-[10px] font-bold text-emerald-800 uppercase block tracking-wider flex items-center gap-1">
                                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                        Live Tally Company Detected
                                    </span>
                                    <span className="text-xs font-mono font-bold text-emerald-950 truncate block">{tallyCompanyName}</span>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setNewClientLegalName(tallyCompanyName);
                                        setNewClientTradeName(tallyCompanyName);
                                        if (tallyGstin) setNewClientGstin(tallyGstin);
                                    }}
                                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg transition shrink-0 cursor-pointer shadow-2xs"
                                >
                                    ⚡ Fill from Tally
                                </button>
                            </div>
                        )}

                        <form onSubmit={handleSaveNewClient} className="space-y-3.5 text-xs">
                            <div>
                                <label className="block text-slate-700 font-bold mb-1">
                                    Business / Company Name: <span className="text-rose-500">*</span>
                                </label>
                                <input
                                    type="text"
                                    value={newClientLegalName}
                                    onChange={(e) => setNewClientLegalName(e.target.value)}
                                    placeholder="e.g. DYP INFRAPROJECTS PVT.LTD."
                                    className="w-full bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                                    required
                                    autoFocus
                                />
                            </div>

                            <div>
                                <label className="block text-slate-700 font-semibold mb-1">
                                    Trade / Tally Company Name:
                                </label>
                                <input
                                    type="text"
                                    value={newClientTradeName}
                                    onChange={(e) => setNewClientTradeName(e.target.value)}
                                    placeholder="e.g. DYP Infra (Defaults to Company Name)"
                                    className="w-full bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-indigo-500"
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-slate-700 font-semibold mb-1">
                                        Client GSTIN: <span className="text-slate-500 text-[10px] font-normal">(Optional)</span>
                                    </label>
                                    <input
                                        type="text"
                                        value={newClientGstin}
                                        maxLength={15}
                                        onChange={(e) => setNewClientGstin(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                                        placeholder="e.g. 27AAGCD4105L1ZO"
                                        className="w-full bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-900 uppercase focus:outline-none focus:border-indigo-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-slate-700 font-semibold mb-1">
                                        Client PAN: <span className="text-slate-500 text-[10px] font-normal">(Optional)</span>
                                    </label>
                                    <input
                                        type="text"
                                        value={newClientPan}
                                        maxLength={10}
                                        onChange={(e) => setNewClientPan(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                                        placeholder="e.g. AAGCD4105L"
                                        className="w-full bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-900 uppercase focus:outline-none focus:border-indigo-500"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-slate-700 font-semibold mb-1">Contact Email:</label>
                                    <input
                                        type="email"
                                        value={newClientEmail}
                                        onChange={(e) => setNewClientEmail(e.target.value)}
                                        placeholder="accounts@dypinfra.com"
                                        className="w-full bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-indigo-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-slate-700 font-semibold mb-1">Phone / Mobile:</label>
                                    <input
                                        type="text"
                                        value={newClientPhone}
                                        onChange={(e) => setNewClientPhone(e.target.value)}
                                        placeholder="9876543210"
                                        className="w-full bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-indigo-500"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-slate-700 font-semibold mb-1">Address / Registered Office:</label>
                                <input
                                    type="text"
                                    value={newClientAddress}
                                    onChange={(e) => setNewClientAddress(e.target.value)}
                                    placeholder="e.g. Navi Mumbai, Maharashtra"
                                    className="w-full bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-indigo-500"
                                />
                            </div>

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setIsAddClientModalOpen(false)}
                                    className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 text-xs font-semibold hover:bg-slate-200 transition cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSavingClient}
                                    className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                    {isSavingClient ? (
                                        <>
                                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                            <span>Saving...</span>
                                        </>
                                    ) : (
                                        <>
                                            <Check className="w-4 h-4" />
                                            <span>Save &amp; Select Client</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Tally Prime Gateway & Client Sync Modal */}
            {isTallyModalOpen && (
                <div role="dialog" aria-modal="true" className="fixed inset-0 bg-slate-50/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl animate-pop-in">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <div className="flex items-center gap-2">
                                <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs">
                                    <Activity className="w-4 h-4" />
                                </div>
                                <div>
                                    <h3 className="text-sm font-bold text-slate-900">Tally Prime Live XML Connection</h3>
                                    <p className="text-[11px] text-slate-500">Port {tallyPort} · Direct Client &amp; Voucher Link</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsTallyModalOpen(false)}
                                className="text-slate-500 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        {/* Connection Status Banner */}
                        <div className={`p-4 rounded-xl border ${
                            isTallyOnline 
                                ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950' 
                                : 'bg-rose-50/80 border-rose-200 text-rose-950'
                        }`}>
                            <div className="flex items-center justify-between mb-2">
                                <span className="flex items-center gap-2 text-xs font-bold">
                                    <span className={`w-2.5 h-2.5 rounded-full ${isTallyOnline ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`} />
                                    <span>Status: {isTallyOnline ? 'Tally Prime Connected (Online)' : 'Tally Prime Offline'}</span>
                                </span>
                                <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-white border border-slate-200 font-bold text-slate-700">
                                    Port {tallyPort}
                                </span>
                            </div>

                            {isTallyOnline ? (
                                <div className="space-y-1.5 text-xs">
                                    <div className="text-slate-600">Active Company in Tally:</div>
                                    <div className="text-sm font-extrabold text-emerald-900 font-mono tracking-tight bg-white/80 p-2 rounded-lg border border-emerald-200">
                                        {tallyCompanyName || 'Unknown / No Company Loaded'}
                                    </div>
                                    {tallyBooksFrom && (
                                        <div className="text-[11px] text-emerald-700 font-mono">
                                            Books Beginning From: <strong>{tallyBooksFrom}</strong>
                                        </div>
                                    )}
                                    {tallyGstin && (
                                        <div className="text-[11px] text-emerald-700 font-mono">
                                            Company GSTIN: <strong>{tallyGstin}</strong>
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <div className="text-[11px] text-rose-700 space-y-1">
                                    <p>Cannot connect to Tally Prime on <strong>127.0.0.1:{tallyPort}</strong>.</p>
                                    <ul className="list-disc list-inside space-y-0.5 text-[10px] text-rose-600">
                                        <li>Ensure TallyPrime is open on this computer.</li>
                                        <li>Enable ODBC/XML Server in Tally: <strong>F1 (Help) &gt; Settings &gt; Connectivity &gt; Port 9000</strong>.</li>
                                    </ul>
                                </div>
                            )}
                        </div>

                        {/* Port Config */}
                        <div className="flex items-center gap-2 text-xs">
                            <label className="text-slate-700 font-bold shrink-0">Tally Port:</label>
                            <input
                                type="number"
                                min={9000}
                                max={9010}
                                value={tallyPort}
                                onChange={(e) => setTallyPort(parseInt(e.target.value, 10) || 9000)}
                                className="w-24 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono text-xs font-bold text-slate-800"
                            />
                            <button
                                type="button"
                                onClick={() => pingTally(tallyPort)}
                                disabled={isPingingTally}
                                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-bold transition cursor-pointer"
                            >
                                <RefreshCw className={`w-3.5 h-3.5 ${isPingingTally ? 'animate-spin' : ''}`} />
                                <span>Re-Scan</span>
                            </button>
                        </div>

                        {/* Actions */}
                        <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                            <button
                                type="button"
                                onClick={() => setIsTallyModalOpen(false)}
                                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 text-xs font-semibold hover:bg-slate-200 transition cursor-pointer"
                            >
                                Close
                            </button>
                            {isTallyOnline && tallyCompanyName && (
                                <button
                                    type="button"
                                    onClick={async () => {
                                        await syncActiveTallyCompanyAsClient();
                                        setIsTallyModalOpen(false);
                                    }}
                                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                                >
                                    <Check className="w-4 h-4" />
                                    <span>Set as Client on Report</span>
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
