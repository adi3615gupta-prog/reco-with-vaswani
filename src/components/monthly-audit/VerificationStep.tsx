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
import { CHECK_DEFS, CHECK_GROUP_TITLES, type CheckId } from './checkDefs';
import RecoRunPicker from './RecoRunPicker';

/** One-click junior notes; each click adds a line to the note (saved with the check) */
const JUNIOR_NOTE_PRESETS = [
    'Sample vouched, no exceptions',
    'Query raised, awaiting client reply',
    'Client documents pending',
    'Tally reconciled, difference explained',
    'Discussed with senior, action pending',
];
import { PARTY_REMARK_PRESETS } from '@/lib/partyLedgerScan';
import PartyWorkspace from './PartyWorkspace';
import ExpenseAnalysisPanel from './ExpenseAnalysisPanel';
import TdsReceivablePanel from './TdsReceivablePanel';
import SalaryPaymentsPanel from './SalaryPaymentsPanel';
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
} from '@/lib/firebaseAuditSync';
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
    canSubmitForReview,
    canSeniorReview,
    canReleaseToClient,
    type BankFacilityType,
    type BankMatchStatus,
    type BankFacilityItem,
    BANK_FACILITY_TYPES,
    BANK_PART_TYPES,
    BANK_MATCH_STATUSES,
    STANDARD_BANK_AUDIT_COMMENTS,
    createInitialBankFacilities,
    PROVISION_REMARK_PRESETS,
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
import {
    exportMonthlyAuditToExcel,
    generateMonthlyAuditBase64,
    type MonthlyAuditExportBundle
} from '@/lib/monthlyAuditExcel';
import { runMonthlyCashScan, observationsForMonth, summarizeCashObservations, type CashScanSnapshot } from '@/lib/cashScan';
import { salesRowsFromRunSummaries, fillSalesMatrixFromRows, salesTotalsFromMatrix, formatRunDate, runRecordCount, type SavedRecoRun } from '@/lib/salesRecoSource';
import { tdsRowWarnings, tdsAggregatesFromRecoResults, fillTdsMatrixFromAggregates, autoActualTds } from '@/lib/tdsWorking';
import {
    exportMonthlyAuditToPdf,
    generateMonthlyAuditPdf
} from '@/lib/monthlyAuditPdf';
import {
    type AuditVoucherSample,
    pullAndSampleFromTally,
    exportVoucherSamplesToExcel
} from '@/lib/tallySampling';
// Parent state and handlers, passed through unchanged. Tightened in phase 50.7.
export interface VerificationStepProps {
  activeGstSubTab: any;
  auditHeader: any;
  bankAddType: any;
  bankFacilitiesTotals: any;
  bankPart: any;
  bankPartFacilities: any;
  cashScan: any;
  cashScanUnsaved: any;
  cashSyncNote: any;
  filteredTdsRows: any;
  handleAddBankFacility: any;
  handleAddRocLoan: any;
  handleAddTdsSection: any;
  handleCashCancel: any;
  handleCashSave: any;
  handleCashSync: any;
  handleDeleteBankFacility: any;
  handleDeleteRocLoan: any;
  handleDeleteTdsSection: any;
  handleDownloadExcel: any;
  handleDownloadPurchaseAttachment: any;
  handleDownloadSalesAttachment: any;
  handleDownloadTdsAttachment: any;
  handleLinkPurchaseLocalPath: any;
  handleLinkSalesLocalPath: any;
  handleLinkTdsLocalPath: any;
  handleLoadSalesRecoRun: any;
  handleLoadTdsReco: any;
  handlePurchaseFileUpload: any;
  handleRemovePurchaseAttachment: any;
  handleRemoveSalesAttachment: any;
  handleRemoveTdsAttachment: any;
  handleResetBankFacilities: any;
  handleResetPurchaseMatrix: any;
  handleResetRocLoans: any;
  handleResetSalesMatrix: any;
  handleResetTdsMatrix: any;
  handleSalesFileUpload: any;
  handleSeedActiveMonthIntoPurchaseMatrix: any;
  handleSeedActiveMonthIntoSalesMatrix: any;
  handleTdsFileUpload: any;
  handleUpdate26AS: any;
  handleUpdateBankFacility: any;
  handleUpdatePurchaseMatrixCell: any;
  handleUpdatePurchaseRemarks: any;
  handleUpdateRocLoan: any;
  handleUpdateSalesMatrixCell: any;
  handleUpdateSalesRemarks: any;
  handleUpdateTdsSectionRow: any;
  isBankActive: any;
  isCashSaving: any;
  isCashSyncing: any;
  isGstActive: any;
  isJuniorAllowedToEdit: any;
  isLoadingSalesReco: any;
  isLoadingTdsReco: any;
  isVerificationSubTabOpen: any;
  matrixData: any;
  matrixTotals: any;
  observations: any;
  purchaseFileInputRef: any;
  purchaseLocalPathInput: any;
  purchaseMatrixData: any;
  purchaseMatrixTotals: any;
  purchaseMatrixViewMode: any;
  purchaseSelectedPeriod: any;
  renderVouchingScopeSection: any;
  rocLoansData: any;
  rocLoansTotals: any;
  salesFileInputRef: any;
  salesLocalPathInput: any;
  salesMatrixViewMode: any;
  salesRecoOverwrite: any;
  salesRecoRuns: any;
  handleLoadPurchaseRecoRun: any;
  isLoadingPurchaseReco: any;
  purchaseRecoOverwrite: any;
  setPurchaseRecoOverwrite: any;
  purchaseRecoSource: any;
  handleLoadSalesRecoFolderRun: any;
  handleUpdateFixedAsset: any;
  handleSyncProvisionsFromTally: any;
  handleUpdateProvisionFlag: any;
  handleUpdateProvisionRemark: any;
  handleSyncCapitalFromTally: any;
  isSyncingCapital: any;
  handleSyncLoansFromTally: any;
  isSyncingLoans: any;
  handleSyncDebtorsFromTally: any;
  handleSyncExpensesFromTally: any;
  handleSaveQueryRemark: any;
  handleToggleQueryCleared: any;
  tdsRecon: any;
  handleScanTdsLedgers: any;
  isScanningTdsLedgers: any;
  tdsLedgerOptions: any;
  handleSelectTdsLedger: any;
  isSyncingTds: any;
  handleUpload26AS: any;
  isUploadingTds: any;
  isSyncingExpenses: any;
  handleUpdatePartyRemark: any;
  handleSelectPartyTdsRun: any;
  partyTdsRunId: string;
  isSyncingParties: any;
  isSyncingProvisions: any;
  handleConnectTally: any;
  handleSyncBanksFromTally: any;
  isTallyOnline: any;
  isPingingTally: any;
  isSyncingBanks: any;
  tallyCompanyName: any;
  gstClients: any;
  recoClientGstin: any;
  setRecoClientGstin: any;
  purchaseRecoRuns: any;
  selectedPurchaseRunId: any;
  setSelectedPurchaseRunId: any;
  salesRecoSource: any;
  salesSelectedPeriod: any;
  selectedFy: any;
  selectedMonth: any;
  selectedSalesRunId: any;
  selectedTdsRunId: any;
  setGstSubTab: any;
  setIsVerificationSubTabOpen: any;
  setPurchaseLocalPathInput: any;
  setPurchaseMatrixViewMode: any;
  setPurchaseSelectedPeriod: any;
  setSalesLocalPathInput: any;
  setSalesMatrixViewMode: any;
  setSalesRecoOverwrite: any;
  setSalesSelectedPeriod: any;
  setSelectedSalesRunId: any;
  setSelectedTdsRunId: any;
  setTdsLocalPathInput: any;
  setTdsMatrixFilter: any;
  setTdsRecoOverwrite: any;
  setVerificationSubTab: any;
  tdsFileInputRef: any;
  tdsLocalPathInput: any;
  tdsMatrixFilter: any;
  tdsMatrixTotals: any;
  tdsRecoOverwrite: any;
  tdsRecoRuns: any;
  tdsRecoSource: any;
  tdsSectionMatrixData: any;
  verification: any;
  verificationSubTab: any;
  verificationSubTabs: any;
  checkStatus: any;
  checkDone: Record<string, boolean>;
  onToggleCheckDone: (checkId: string, done: boolean) => void;
  onJuniorNoteChange: (checkId: string, note: string) => void;
}

export default function VerificationStep({ checkStatus, checkDone, onToggleCheckDone, onJuniorNoteChange, handleLoadPurchaseRecoRun, isLoadingPurchaseReco, purchaseRecoOverwrite, setPurchaseRecoOverwrite, purchaseRecoSource, handleLoadSalesRecoFolderRun, handleUpdateFixedAsset, handleSyncProvisionsFromTally, handleUpdateProvisionFlag, handleUpdateProvisionRemark, isSyncingProvisions, handleSyncCapitalFromTally, isSyncingCapital, handleSyncLoansFromTally, isSyncingLoans, handleSyncDebtorsFromTally, handleSyncExpensesFromTally, isSyncingExpenses, handleSaveQueryRemark, handleToggleQueryCleared, tdsRecon, handleScanTdsLedgers, isScanningTdsLedgers, tdsLedgerOptions, handleSelectTdsLedger, isSyncingTds, handleUpload26AS, isUploadingTds,handleUpdatePartyRemark, handleSelectPartyTdsRun, partyTdsRunId, isSyncingParties, handleConnectTally, handleSyncBanksFromTally, isTallyOnline, isPingingTally, isSyncingBanks, tallyCompanyName, gstClients, recoClientGstin, setRecoClientGstin, purchaseRecoRuns, selectedPurchaseRunId, setSelectedPurchaseRunId,activeGstSubTab, auditHeader, bankAddType, bankFacilitiesTotals, bankPart, bankPartFacilities, cashScan, cashScanUnsaved, cashSyncNote, filteredTdsRows, handleAddBankFacility, handleAddRocLoan, handleAddTdsSection, handleCashCancel, handleCashSave, handleCashSync, handleDeleteBankFacility, handleDeleteRocLoan, handleDeleteTdsSection, handleDownloadExcel, handleDownloadPurchaseAttachment, handleDownloadSalesAttachment, handleDownloadTdsAttachment, handleLinkPurchaseLocalPath, handleLinkSalesLocalPath, handleLinkTdsLocalPath, handleLoadSalesRecoRun, handleLoadTdsReco, handlePurchaseFileUpload, handleRemovePurchaseAttachment, handleRemoveSalesAttachment, handleRemoveTdsAttachment, handleResetBankFacilities, handleResetPurchaseMatrix, handleResetRocLoans, handleResetSalesMatrix, handleResetTdsMatrix, handleSalesFileUpload, handleSeedActiveMonthIntoPurchaseMatrix, handleSeedActiveMonthIntoSalesMatrix, handleTdsFileUpload, handleUpdate26AS, handleUpdateBankFacility, handleUpdatePurchaseMatrixCell, handleUpdatePurchaseRemarks, handleUpdateRocLoan, handleUpdateSalesMatrixCell, handleUpdateSalesRemarks, handleUpdateTdsSectionRow, isBankActive, isCashSaving, isCashSyncing, isGstActive, isJuniorAllowedToEdit, isLoadingSalesReco, isLoadingTdsReco, isVerificationSubTabOpen, matrixData, matrixTotals, observations, purchaseFileInputRef, purchaseLocalPathInput, purchaseMatrixData, purchaseMatrixTotals, purchaseMatrixViewMode, purchaseSelectedPeriod, renderVouchingScopeSection, rocLoansData, rocLoansTotals, salesFileInputRef, salesLocalPathInput, salesMatrixViewMode, salesRecoOverwrite, salesRecoRuns, salesRecoSource, salesSelectedPeriod, selectedFy, selectedMonth, selectedSalesRunId, selectedTdsRunId, setGstSubTab, setIsVerificationSubTabOpen, setPurchaseLocalPathInput, setPurchaseMatrixViewMode, setPurchaseSelectedPeriod, setSalesLocalPathInput, setSalesMatrixViewMode, setSalesRecoOverwrite, setSalesSelectedPeriod, setSelectedSalesRunId, setSelectedTdsRunId, setTdsLocalPathInput, setTdsMatrixFilter, setTdsRecoOverwrite, setVerificationSubTab, tdsFileInputRef, tdsLocalPathInput, tdsMatrixFilter, tdsMatrixTotals, tdsRecoOverwrite, tdsRecoRuns, tdsRecoSource, tdsSectionMatrixData, verification, verificationSubTab, verificationSubTabs }: VerificationStepProps) {
  const [checkView, setCheckView] = useState<'list' | 'check'>('list');
  const currentCheckId: CheckId = isGstActive ? 'gst' : verificationSubTab;
  const currentIndex = Math.max(0, CHECK_DEFS.findIndex(d => d.id === currentCheckId));
  const currentCheck = CHECK_DEFS[currentIndex];
  // Bank and loan rows grouped by their Tally group; rows added by hand go to their own group.
  const groupedBankRows = (() => {
    const groups = new Map<string, any[]>();
    (bankPartFacilities || []).forEach((f: any) => {
      const key = f.group || 'Added by hand';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(f);
    });
    return Array.from(groups.entries()).map(([label, items]) => ({
      label,
      items,
      total: items.reduce((s: number, x: any) => s + (Number(x.balance) || 0), 0)
    }));
  })();

  const openCheck = (id: CheckId) => {
    setVerificationSubTab(id);
    setCheckView('check');
  };
  const checkPill = (id: CheckId): { label: string; cls: string } => {
    const st = checkStatus?.[id] || 'todo';
    if (st === 'issue') return { label: 'Has issues', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
    if (checkDone?.[id]) return { label: 'Done', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    if (st === 'started') return { label: 'In progress', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
    return { label: 'Not started', cls: 'bg-slate-50 text-slate-600 border-slate-200' };
  };
  return (
    <>
                    <div className="space-y-5">
                        {/* Checks list (default) or one check page with "What to do" */}
                        {checkView === 'list' ? (
                            <div className="space-y-4">
                                {CHECK_GROUP_TITLES.map(group => (
                                    <section key={group} aria-label={group} className="bg-white rounded-2xl border border-slate-200 p-4">
                                        <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">{group}</h3>
                                        <ul className="divide-y divide-slate-100">
                                            {CHECK_DEFS.filter(d => d.group === group).map(def => {
                                                const pill = checkPill(def.id);
                                                return (
                                                    <li key={def.id}>
                                                        <button
                                                            type="button"
                                                            onClick={() => openCheck(def.id)}
                                                            className="w-full min-h-[56px] py-2.5 px-2 flex items-center justify-between gap-3 text-left rounded-lg hover:bg-slate-50 transition focus-visible:outline-2 focus-visible:outline-indigo-600 cursor-pointer"
                                                        >
                                                            <span className="min-w-0">
                                                                <span className="block text-[13px] font-semibold text-slate-900 truncate">{def.title}</span>
                                                                <span className="block text-xs text-slate-500 truncate">{def.summary}</span>
                                                            </span>
                                                            <span className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap ${pill.cls}`}>{pill.label}</span>
                                                        </button>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </section>
                                ))}
                            </div>
                        ) : (
                            <div className="flex items-center justify-between gap-3 flex-wrap">
                                <button
                                    type="button"
                                    onClick={() => setCheckView('list')}
                                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer focus-visible:outline-2 focus-visible:outline-indigo-600"
                                >
                                    <ArrowLeft className="w-3.5 h-3.5" />
                                    <span>All checks</span>
                                </button>
                                <div className="flex items-center gap-2 min-w-0">
                                    <span className="text-sm font-bold text-slate-900 truncate">{currentCheck.title}</span>
                                    <span className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap ${checkPill(currentCheck.id).cls}`}>{checkPill(currentCheck.id).label}</span>
                                </div>
                            </div>
                        )}

                        {checkView === 'check' && (
                        <>
                        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs p-3 flex items-center justify-between gap-3 flex-wrap">
                            <label className="flex items-center gap-2.5 text-[13px] font-semibold text-slate-800 cursor-pointer select-none min-h-[44px]">
                                <input
                                    type="checkbox"
                                    className="w-4 h-4 accent-indigo-600 cursor-pointer"
                                    checked={!!checkDone?.[currentCheck.id]}
                                    onChange={e => onToggleCheckDone(currentCheck.id, e.target.checked)}
                                    disabled={!isJuniorAllowedToEdit}
                                />
                                <span>Mark as done</span>
                                <span className="text-[11px] font-normal text-slate-500">(save to keep)</span>
                            </label>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setVerificationSubTab(CHECK_DEFS[Math.max(0, currentIndex - 1)].id)}
                                    disabled={currentIndex === 0}
                                    className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                                >
                                    Previous check
                                </button>
                                {currentIndex < CHECK_DEFS.length - 1 ? (
                                    <button
                                        type="button"
                                        onClick={() => setVerificationSubTab(CHECK_DEFS[currentIndex + 1].id)}
                                        className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition cursor-pointer"
                                    >
                                        Next check
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => setCheckView('list')}
                                        className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition cursor-pointer"
                                    >
                                        Back to checks
                                    </button>
                                )}
                            </div>
                        </div>
                        <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-3 text-[13px] text-indigo-900">
                            <span className="font-bold">What to do: </span>{currentCheck.whatToDo}
                        </div>
                        <div className="space-y-1">
                            <label htmlFor={`junior-note-${currentCheck.id}`} className="block text-xs font-semibold text-slate-700">Junior note for this check <span className="font-normal text-slate-500">(save to keep)</span></label>
                            <div className="flex flex-wrap gap-1.5" aria-label="Quick notes">
                                {JUNIOR_NOTE_PRESETS.map(preset => (
                                    <button
                                        key={preset}
                                        type="button"
                                        disabled={!isJuniorAllowedToEdit}
                                        onClick={() => {
                                            const current = (auditHeader?.juniorSectionNotes?.[currentCheck.id] || '').trimEnd();
                                            onJuniorNoteChange(currentCheck.id, current ? `${current}\n${preset}` : preset);
                                        }}
                                        className="px-2.5 py-1 rounded-full border border-slate-200 bg-white text-[11px] font-medium text-slate-700 hover:border-indigo-300 hover:text-indigo-700 active:scale-[0.97] transition-[transform,border-color,color] duration-150 ease-out disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        {preset}
                                    </button>
                                ))}
                            </div>
                            <textarea
                                id={`junior-note-${currentCheck.id}`}
                                rows={2}
                                value={auditHeader?.juniorSectionNotes?.[currentCheck.id] || ''}
                                onChange={e => onJuniorNoteChange(currentCheck.id, e.target.value)}
                                disabled={!isJuniorAllowedToEdit}
                                className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-[13px] text-slate-800 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:bg-slate-50"
                            />
                        </div>

                        {/* 3.0 Vouching Scope Checklist View */}
                        {verificationSubTab === 'vouching' && renderVouchingScopeSection()}

                        {/* ─── 3.1 & 3.2 GST Workings (Merged Container) ────────────────────────── */}
                        {isGstActive && (
                            <div className="space-y-4 animate-in fade-in-50 duration-200">
                                {/* GST Sub-Module Switcher Bar */}
                                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-2.5 flex items-center justify-between gap-3 flex-wrap">
                                    <div className="flex items-center gap-2.5">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 pl-1 hidden sm:inline">
                                            GST Module:
                                        </span>
                                        <div className="bg-slate-100 p-1 rounded-xl flex items-center gap-1 border border-slate-200/80">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setGstSubTab('sales');
                                                    setVerificationSubTab('gst');
                                                }}
                                                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
                                                    activeGstSubTab === 'sales'
                                                        ? 'bg-white text-blue-900 shadow-2xs border border-blue-200/90 font-extrabold'
                                                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                                                }`}
                                            >
                                                <BarChart3 className="w-3.5 h-3.5 text-blue-600" />
                                                <span>3.1 Sales (Reco R1)</span>
                                                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-blue-50 text-blue-700 border border-blue-200 font-bold">
                                                    GSTR-1
                                                </span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setGstSubTab('purchase');
                                                    setVerificationSubTab('gst');
                                                }}
                                                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
                                                    activeGstSubTab === 'purchase'
                                                        ? 'bg-white text-emerald-900 shadow-2xs border border-emerald-200/90 font-extrabold'
                                                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                                                }`}
                                            >
                                                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                                                <span>3.2 Purchase (Reco 2B)</span>
                                                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
                                                    GSTR-2B
                                                </span>
                                            </button>
                                        </div>
                                    </div>

                                    <div className="text-[11px] text-slate-500 pr-2 hidden md:flex items-center gap-2">
                                        <span className="inline-block w-2 h-2 rounded-full bg-blue-500" />
                                        <span>R1 Outward vs Books</span>
                                        <span className="text-slate-700">•</span>
                                        <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" />
                                        <span>2B Inward vs Books (Sec 16(2)(aa))</span>
                                    </div>
                                </div>

                                {/* 3.1 Sales Reco View */}
                                {activeGstSubTab === 'sales' && (() => {
                            const monthsList = [
                                'April', 'May', 'June', 'July', 'August', 'September',
                                'October', 'November', 'December', 'January', 'February', 'March'
                            ];

                            const isFullFy = salesSelectedPeriod === 'FULL_FY';
                            const effectiveMonth = salesSelectedPeriod === 'active' ? selectedMonth : salesSelectedPeriod;
                            const activeMonthIdx = monthsList.findIndex(m => m.toLowerCase() === effectiveMonth.toLowerCase());
                            const safeMonthIdx = activeMonthIdx >= 0 ? activeMonthIdx : 0;
                            const activeMonthName = isFullFy ? 'FULL FY TOTAL (APR - MAR)' : monthsList[safeMonthIdx];

                            const booksRow = isFullFy
                                ? {
                                    taxable: matrixTotals.books.taxable,
                                    igst: matrixTotals.books.igst,
                                    cgst: matrixTotals.books.cgst,
                                    sgst: matrixTotals.books.sgst,
                                    nilRated: matrixTotals.books.nilRated,
                                    export: matrixTotals.books.export,
                                    totalTax: matrixTotals.books.totalTax
                                }
                                : {
                                    taxable: matrixData[safeMonthIdx]?.books?.taxable || 0,
                                    igst: matrixData[safeMonthIdx]?.books?.igst || 0,
                                    cgst: matrixData[safeMonthIdx]?.books?.cgst || 0,
                                    sgst: matrixData[safeMonthIdx]?.books?.sgst || 0,
                                    nilRated: matrixData[safeMonthIdx]?.books?.nilRated || 0,
                                    export: matrixData[safeMonthIdx]?.books?.export || 0,
                                    totalTax: (matrixData[safeMonthIdx]?.books?.igst || 0) + (matrixData[safeMonthIdx]?.books?.cgst || 0) + (matrixData[safeMonthIdx]?.books?.sgst || 0)
                                };

                            const gstr1Row = isFullFy
                                ? {
                                    taxable: matrixTotals.gstr1.taxable,
                                    igst: matrixTotals.gstr1.igst,
                                    cgst: matrixTotals.gstr1.cgst,
                                    sgst: matrixTotals.gstr1.sgst,
                                    nilRated: matrixTotals.gstr1.nilRated,
                                    export: matrixTotals.gstr1.export,
                                    totalTax: matrixTotals.gstr1.totalTax
                                }
                                : {
                                    taxable: matrixData[safeMonthIdx]?.gstr1?.taxable || 0,
                                    igst: matrixData[safeMonthIdx]?.gstr1?.igst || 0,
                                    cgst: matrixData[safeMonthIdx]?.gstr1?.cgst || 0,
                                    sgst: matrixData[safeMonthIdx]?.gstr1?.sgst || 0,
                                    nilRated: matrixData[safeMonthIdx]?.gstr1?.nilRated || 0,
                                    export: matrixData[safeMonthIdx]?.gstr1?.export || 0,
                                    totalTax: (matrixData[safeMonthIdx]?.gstr1?.igst || 0) + (matrixData[safeMonthIdx]?.gstr1?.cgst || 0) + (matrixData[safeMonthIdx]?.gstr1?.sgst || 0)
                                };

                            const gstr3bRow = isFullFy
                                ? {
                                    taxable: matrixTotals.gstr3b.taxable,
                                    igst: matrixTotals.gstr3b.igst,
                                    cgst: matrixTotals.gstr3b.cgst,
                                    sgst: matrixTotals.gstr3b.sgst,
                                    nilRated: matrixTotals.gstr3b.nilRated,
                                    export: matrixTotals.gstr3b.export,
                                    totalTax: matrixTotals.gstr3b.totalTax
                                }
                                : {
                                    taxable: matrixData[safeMonthIdx]?.gstr3b?.taxable || 0,
                                    igst: matrixData[safeMonthIdx]?.gstr3b?.igst || 0,
                                    cgst: matrixData[safeMonthIdx]?.gstr3b?.cgst || 0,
                                    sgst: matrixData[safeMonthIdx]?.gstr3b?.sgst || 0,
                                    nilRated: matrixData[safeMonthIdx]?.gstr3b?.nilRated || 0,
                                    export: matrixData[safeMonthIdx]?.gstr3b?.export || 0,
                                    totalTax: (matrixData[safeMonthIdx]?.gstr3b?.igst || 0) + (matrixData[safeMonthIdx]?.gstr3b?.cgst || 0) + (matrixData[safeMonthIdx]?.gstr3b?.sgst || 0)
                                };

                            const diffR1 = {
                                taxable: booksRow.taxable - gstr1Row.taxable,
                                igst: booksRow.igst - gstr1Row.igst,
                                cgst: booksRow.cgst - gstr1Row.cgst,
                                sgst: booksRow.sgst - gstr1Row.sgst,
                                nilRated: booksRow.nilRated - gstr1Row.nilRated,
                                export: booksRow.export - gstr1Row.export,
                                totalTax: booksRow.totalTax - gstr1Row.totalTax
                            };

                            const diff3b = {
                                taxable: booksRow.taxable - gstr3bRow.taxable,
                                igst: booksRow.igst - gstr3bRow.igst,
                                cgst: booksRow.cgst - gstr3bRow.cgst,
                                sgst: booksRow.sgst - gstr3bRow.sgst,
                                nilRated: booksRow.nilRated - gstr3bRow.nilRated,
                                export: booksRow.export - gstr3bRow.export,
                                totalTax: booksRow.totalTax - gstr3bRow.totalTax
                            };

                            const diffDrc = {
                                taxable: gstr1Row.taxable - gstr3bRow.taxable,
                                igst: gstr1Row.igst - gstr3bRow.igst,
                                cgst: gstr1Row.cgst - gstr3bRow.cgst,
                                sgst: gstr1Row.sgst - gstr3bRow.sgst,
                                nilRated: gstr1Row.nilRated - gstr3bRow.nilRated,
                                export: gstr1Row.export - gstr3bRow.export,
                                totalTax: gstr1Row.totalTax - gstr3bRow.totalTax
                            };

                            const renderDiffCell = (diff: number) => {
                                const isZero = diff === 0;
                                return (
                                    <td className="p-3 text-right font-mono text-xs">
                                        <span className={`px-2.5 py-1 rounded-lg inline-block ${
                                            isZero
                                                ? 'text-slate-500 font-normal bg-slate-50'
                                                : (diff > 0 ? 'text-amber-700 bg-amber-50 font-bold border border-amber-200' : 'text-rose-700 bg-rose-50 font-bold border border-rose-200')
                                        }`}>
                                            {isZero ? '₹0' : (diff > 0 ? `+₹${diff.toLocaleString('en-IN')}` : `-₹${Math.abs(diff).toLocaleString('en-IN')}`)}
                                        </span>
                                    </td>
                                );
                            };

                            return (
                                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 space-y-6">
                                    {/* Top Header & View Mode Switcher */}
                                    <div className="flex items-center justify-between flex-wrap gap-3 pb-4 border-b border-slate-100">
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 inline-block" />
                                                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                                    3.1 Sales Register vs GSTR-1 vs GSTR-3B Reconciliation
                                                </h3>
                                            </div>
                                            <p className="text-xs text-slate-500 mt-0.5">
                                                12-Month Outward Supplies &amp; Tax Liability 3-Way Reconciliation Matrix (April – March). Junior auditors can input values for substantive checking.
                                            </p>
                                        </div>

                                        <div className="flex items-center gap-2 flex-wrap">
                                            {verification?.sales?.isDrc01bTriggered && (
                                                <span className="px-3 py-1 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 font-bold text-xs flex items-center gap-1.5 shadow-2xs">
                                                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600 animate-pulse" />
                                                    <span>DRC-01B Notice Risk</span>
                                                </span>
                                            )}

                                            {/* View Mode Pills */}
                                            <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200 text-xs font-semibold">
                                                <button
                                                    type="button"
                                                    onClick={() => setSalesMatrixViewMode('all')}
                                                    className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                                                        salesMatrixViewMode === 'all'
                                                            ? 'bg-white text-slate-900 shadow-2xs font-bold'
                                                            : 'text-slate-600 hover:text-slate-900'
                                                    }`}
                                                    title="Show all 5 blocks side by side"
                                                >
                                                    All 5 Blocks (Comprehensive)
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setSalesMatrixViewMode('books_r1')}
                                                    className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                                                        salesMatrixViewMode === 'books_r1'
                                                            ? 'bg-white text-blue-900 shadow-2xs font-bold'
                                                            : 'text-slate-600 hover:text-slate-900'
                                                    }`}
                                                    title="Focus on Books vs GSTR-1"
                                                >
                                                    Books vs GSTR-1
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setSalesMatrixViewMode('books_3b')}
                                                    className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                                                        salesMatrixViewMode === 'books_3b'
                                                            ? 'bg-white text-purple-900 shadow-2xs font-bold'
                                                            : 'text-slate-600 hover:text-slate-900'
                                                    }`}
                                                    title="Focus on Books vs GSTR-3B"
                                                >
                                                    Books vs GSTR-3B
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setSalesMatrixViewMode('drc01b')}
                                                    className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                                                        salesMatrixViewMode === 'drc01b'
                                                            ? 'bg-white text-rose-900 shadow-2xs font-bold'
                                                            : 'text-slate-600 hover:text-slate-900'
                                                    }`}
                                                    title="GSTR-1 vs GSTR-3B DRC-01B Scrutiny"
                                                >
                                                    DRC-01B Scrutiny (R1 vs 3B)
                                                </button>
                                            </div>
                                        </div>
                                    </div>

                                                                        {/* 3.1 sales: same organisation + run picker, loads the R1 matrix */}
                                    <RecoRunPicker
                                        tone="indigo"
                                        organisations={gstClients}
                                        organisation={recoClientGstin}
                                        onOrganisation={setRecoClientGstin}
                                        runs={purchaseRecoRuns}
                                        runId={selectedPurchaseRunId}
                                        onRun={setSelectedPurchaseRunId}
                                        overwrite={salesRecoOverwrite}
                                        onOverwrite={setSalesRecoOverwrite}
                                        onLoad={handleLoadSalesRecoFolderRun}
                                        loading={isLoadingSalesReco}
                                        buttonLabel="Load sales data"
                                        source={salesRecoSource}
                                        sourceNote="Books and GSTR-1 blocks only; GSTR-3B is entered manually."
                                    />

{/* Quick Actions & Seed Bar */}
                                    <div className="flex items-center justify-between flex-wrap gap-2 text-xs bg-slate-50/80 p-3 rounded-xl border border-slate-200">
                                        <div className="flex items-center gap-2 text-slate-600">
                                            <Sparkles className="w-4 h-4 text-indigo-600" />
                                            <span className="font-semibold text-slate-700">Junior Entry &amp; Automation Tools:</span>
                                            <span className="text-slate-500">Auto-fill active month ({selectedMonth}) or enter monthly breakdown below.</span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={handleSeedActiveMonthIntoSalesMatrix}
                                                className="flex items-center gap-1.5 px-3 py-1 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg font-semibold transition shadow-2xs cursor-pointer"
                                                title={`Copy turnover & tax into ${selectedMonth} row`}
                                            >
                                                <Plus className="w-3.5 h-3.5 text-indigo-600" />
                                                <span>Auto-Fill Active Month ({selectedMonth})</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleResetSalesMatrix}
                                                className="flex items-center gap-1.5 px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-lg font-semibold transition cursor-pointer"
                                                title="Clear all 12 rows"
                                            >
                                                <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                                                <span>Reset Matrix</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleDownloadExcel}
                                                className="flex items-center gap-1.5 px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold transition shadow-2xs cursor-pointer"
                                                title="Export Zero-Merge Multi-Tab Analytical Excel"
                                            >
                                                <Download className="w-3.5 h-3.5" />
                                                <span>Export Sheet</span>
                                            </button>
                                        </div>
                                    </div>

                                    {/* Executive Summary Cards */}
                                    <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
                                        {/* Card 1: Books */}
                                        <div className="bg-blue-50/50 border border-blue-200/80 p-3.5 rounded-xl">
                                            <div className="flex items-center justify-between mb-1">
                                                <span className="text-blue-700 font-bold uppercase tracking-wider text-[11px]">1. Books (Sales Reg)</span>
                                                <span className="text-[10px] bg-blue-100 text-blue-800 px-1.5 py-0.5 rounded font-mono">FY TOTAL</span>
                                            </div>
                                            <div className="text-base font-bold font-mono text-slate-900">
                                                ₹{(matrixTotals.books.taxable > 0 ? matrixTotals.books.taxable : (verification?.sales?.booksTurnover ?? 0)).toLocaleString('en-IN')}
                                            </div>
                                            <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                                                Tax: ₹{(matrixTotals.books.totalTax > 0 ? matrixTotals.books.totalTax : (verification?.sales?.taxBooks ?? 0)).toLocaleString('en-IN')}
                                            </div>
                                        </div>

                                        {/* Card 2: GSTR-1 */}
                                        <div className="bg-indigo-50/50 border border-indigo-200/80 p-3.5 rounded-xl">
                                            <div className="flex items-center justify-between mb-1">
                                                <span className="text-indigo-700 font-bold uppercase tracking-wider text-[11px]">2. GSTR-1 (Outward)</span>
                                                <span className="text-[10px] bg-indigo-100 text-indigo-800 px-1.5 py-0.5 rounded font-mono">PORTAL</span>
                                            </div>
                                            <div className="text-base font-bold font-mono text-slate-900">
                                                ₹{(matrixTotals.gstr1.taxable > 0 ? matrixTotals.gstr1.taxable : (verification?.sales?.r1Turnover ?? 0)).toLocaleString('en-IN')}
                                            </div>
                                            <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                                                Tax: ₹{(matrixTotals.gstr1.totalTax > 0 ? matrixTotals.gstr1.totalTax : (verification?.sales?.taxR1 ?? 0)).toLocaleString('en-IN')}
                                            </div>
                                        </div>

                                        {/* Card 3: Books vs R1 Variance */}
                                        <div className={`p-3.5 rounded-xl border ${
                                            Math.abs((matrixTotals.books.taxable > 0 ? matrixTotals.diffR1.taxable : (verification?.sales?.turnoverDifference ?? 0))) === 0
                                                ? 'bg-emerald-50/50 border-emerald-200/80'
                                                : 'bg-amber-50/50 border-amber-200/80'
                                        }`}>
                                            <div className="flex items-center justify-between mb-1">
                                                <span className="text-amber-800 font-bold uppercase tracking-wider text-[11px]">3. Books vs R1 Diff</span>
                                                <span className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                                                    Math.abs((matrixTotals.books.taxable > 0 ? matrixTotals.diffR1.taxable : (verification?.sales?.turnoverDifference ?? 0))) === 0
                                                        ? 'bg-emerald-100 text-emerald-800'
                                                        : 'bg-amber-100 text-amber-800 font-bold'
                                                }`}>
                                                    {Math.abs((matrixTotals.books.taxable > 0 ? matrixTotals.diffR1.taxable : (verification?.sales?.turnoverDifference ?? 0))) === 0 ? 'MATCHED' : 'VARIANCE'}
                                                </span>
                                            </div>
                                            <div className={`text-base font-bold font-mono ${
                                                Math.abs((matrixTotals.books.taxable > 0 ? matrixTotals.diffR1.taxable : (verification?.sales?.turnoverDifference ?? 0))) === 0
                                                    ? 'text-emerald-700'
                                                    : 'text-amber-700'
                                            }`}>
                                                ₹{Math.abs((matrixTotals.books.taxable > 0 ? matrixTotals.diffR1.taxable : (verification?.sales?.turnoverDifference ?? 0))).toLocaleString('en-IN')}
                                            </div>
                                            <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                                                Tax Diff: ₹{Math.abs((matrixTotals.books.totalTax > 0 ? matrixTotals.diffR1.totalTax : (Math.abs((verification?.sales?.taxBooks ?? 0) - (verification?.sales?.taxR1 ?? 0))))).toLocaleString('en-IN')}
                                            </div>
                                        </div>

                                        {/* Card 4: GSTR-3B */}
                                        <div className="bg-purple-50/50 border border-purple-200/80 p-3.5 rounded-xl">
                                            <div className="flex items-center justify-between mb-1">
                                                <span className="text-purple-700 font-bold uppercase tracking-wider text-[11px]">4. GSTR-3B (Returns)</span>
                                                <span className="text-[10px] bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded font-mono">PAID</span>
                                            </div>
                                            <div className="text-base font-bold font-mono text-slate-900">
                                                ₹{(matrixTotals.gstr3b.taxable > 0 ? matrixTotals.gstr3b.taxable : (verification?.sales?.gstr3bTurnover ?? 0)).toLocaleString('en-IN')}
                                            </div>
                                            <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                                                Tax: ₹{(matrixTotals.gstr3b.totalTax > 0 ? matrixTotals.gstr3b.totalTax : (verification?.sales?.tax3b ?? 0)).toLocaleString('en-IN')}
                                            </div>
                                        </div>

                                        {/* Card 5: DRC-01B Exposure */}
                                        <div className={`p-3.5 rounded-xl border ${
                                            verification?.sales?.isDrc01bTriggered
                                                ? 'bg-rose-50 border-rose-200 text-rose-900'
                                                : 'bg-slate-50 border-slate-200 text-slate-700'
                                        }`}>
                                            <div className="flex items-center justify-between mb-1">
                                                <span className="font-bold uppercase tracking-wider text-[11px]">5. R1 vs 3B (DRC-01B)</span>
                                                <span className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                                                    verification?.sales?.isDrc01bTriggered
                                                        ? 'bg-rose-100 text-rose-800 font-bold'
                                                        : 'bg-slate-200 text-slate-700'
                                                }`}>
                                                    {verification?.sales?.isDrc01bTriggered ? 'NOTICE RISK' : 'NORMAL'}
                                                </span>
                                            </div>
                                            <div className="text-base font-bold font-mono">
                                                ₹{(matrixTotals.gstr1.totalTax > 0 ? Math.abs(matrixTotals.diffDrc.totalTax) : (verification?.sales?.taxDifference ?? 0)).toLocaleString('en-IN')}
                                            </div>
                                            <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                                                Diff Threshold: ₹25,000 / 20%
                                            </div>
                                        </div>
                                    </div>

                                    {/* DRC-01B Notice Warning Banner */}
                                    {verification?.sales?.drc01bReason && (
                                        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-2.5 shadow-2xs">
                                            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                                            <div>
                                                <span className="font-bold block mb-0.5">Statutory Scrutiny Alert — Rule 88C / Form DRC-01B Notice Risk</span>
                                                <span>{verification.sales.drc01bReason}</span>
                                                <span className="block mt-1 text-[11px] text-rose-700">
                                                    Recommendation: Auditor must report this variance to management. Taxpayer has 7 days from notice to either pay the differential tax via Form DRC-03 or file an official reply on the GST portal explaining genuine credit notes/timing differences.
                                                </span>
                                            </div>
                                        </div>
                                    )}

                                    {/* ─── Sales Excel Working Paper Attachment (Audit Evidence) ─── */}
                                    <input
                                        ref={salesFileInputRef}
                                        type="file"
                                        accept=".xlsx,.xls,.csv"
                                        onChange={handleSalesFileUpload}
                                        className="hidden"
                                    />
                                    {verification?.sales?.excelAttachment ? (
                                        <div className="bg-emerald-50/70 border border-emerald-200/90 rounded-xl p-3.5 flex items-center justify-between flex-wrap gap-3 shadow-2xs">
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 rounded-xl bg-emerald-100 border border-emerald-200 flex items-center justify-center shrink-0">
                                                    <FileSpreadsheet className="w-5 h-5 text-emerald-700" />
                                                </div>
                                                <div>
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <span className="text-xs font-bold text-slate-900 font-mono">
                                                            {verification.sales.excelAttachment.fileName}
                                                        </span>
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white uppercase tracking-wider">
                                                            Sales Working Paper Attached
                                                        </span>
                                                    </div>
                                                    <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                                                        {verification.sales.excelAttachment.fileSize && (
                                                            <span>{(verification.sales.excelAttachment.fileSize / 1024).toFixed(1)} KB</span>
                                                        )}
                                                        {verification.sales.excelAttachment.uploadedAt && (
                                                            <span>· Attached on {verification.sales.excelAttachment.uploadedAt}</span>
                                                        )}
                                                        {verification.sales.excelAttachment.uploadedBy && (
                                                            <span>by {verification.sales.excelAttachment.uploadedBy}</span>
                                                        )}
                                                        {verification.sales.excelAttachment.filePath && (
                                                            <span className="font-mono text-slate-600">({verification.sales.excelAttachment.filePath})</span>
                                                        )}
                                                    </div>
                                                    {verification.sales.excelAttachment.sheetNames && verification.sales.excelAttachment.sheetNames.length > 0 && (
                                                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                                            <span className="text-[10px] font-semibold text-slate-500">Sheets ({verification.sales.excelAttachment.sheetNames.length}):</span>
                                                            {verification.sales.excelAttachment.sheetNames.map((sName, sIdx) => (
                                                                <span key={sIdx} className="px-1.5 py-0.5 bg-white border border-emerald-200 rounded text-[10px] font-mono text-emerald-800">
                                                                    {sName}
                                                                </span>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-2">
                                                {verification.sales.excelAttachment.fileData && (
                                                    <button
                                                        type="button"
                                                        onClick={handleDownloadSalesAttachment}
                                                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                                                        title="Download attached Excel file"
                                                    >
                                                        <Download className="w-3.5 h-3.5" />
                                                        <span>Download Excel</span>
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => salesFileInputRef.current?.click()}
                                                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center gap-1.5 transition cursor-pointer border border-slate-200 shadow-2xs"
                                                    title="Replace attached file"
                                                >
                                                    <UploadCloud className="w-3.5 h-3.5 text-slate-500" />
                                                    <span>Replace</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handleRemoveSalesAttachment}
                                                    className="p-1.5 rounded-lg bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 transition cursor-pointer border border-slate-200"
                                                    title="Remove attachment"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="bg-slate-50/80 border border-dashed border-slate-300 rounded-xl p-3 flex items-center justify-between flex-wrap gap-2">
                                            <div className="flex items-center gap-2.5">
                                                <div className="w-8 h-8 rounded-lg bg-slate-200/80 flex items-center justify-center shrink-0">
                                                    <Paperclip className="w-4 h-4 text-slate-600" />
                                                </div>
                                                <div>
                                                    <span className="text-xs font-bold text-slate-800 block">
                                                        Attach Sales GST Working Excel (Audit Evidence)
                                                    </span>
                                                    <span className="text-[11px] text-slate-500">
                                                        Upload client Sales Register, detailed working sheet, or GSTR-1 excel file (.xlsx, .xls, .csv)
                                                    </span>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-2 flex-wrap">
                                                <button
                                                    type="button"
                                                    onClick={() => salesFileInputRef.current?.click()}
                                                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                                                >
                                                    <UploadCloud className="w-3.5 h-3.5" />
                                                    <span>Choose Excel File</span>
                                                </button>

                                                <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-2 py-1">
                                                    <input
                                                        type="text"
                                                        value={salesLocalPathInput}
                                                        onChange={(e) => setSalesLocalPathInput(e.target.value)}
                                                        placeholder="e.g. E:\Sales_Working.xlsx"
                                                        className="text-xs font-mono text-slate-700 bg-transparent border-0 focus:outline-none w-36 sm:w-44"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={handleLinkSalesLocalPath}
                                                        className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[10px] transition cursor-pointer"
                                                    >
                                                        Link Path
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* ─── Period Selector Bar ─── */}
                                    <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 flex items-center justify-between flex-wrap gap-2">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5 mr-1">
                                                <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                                                <span>Period View:</span>
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => setSalesSelectedPeriod('active')}
                                                className={`px-3 py-1 rounded-lg text-xs transition cursor-pointer font-bold flex items-center gap-1.5 ${
                                                    salesSelectedPeriod === 'active' || salesSelectedPeriod === selectedMonth
                                                        ? 'bg-indigo-600 text-white shadow-2xs'
                                                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                                                }`}
                                            >
                                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                                <span>Active Audit Month ({selectedMonth})</span>
                                            </button>

                                            <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-0.5">
                                                {monthsList.map((m) => (
                                                    <button
                                                        key={m}
                                                        type="button"
                                                        onClick={() => setSalesSelectedPeriod(m)}
                                                        className={`px-2 py-0.5 rounded text-[11px] font-semibold transition cursor-pointer ${
                                                            (salesSelectedPeriod === m) || (salesSelectedPeriod === 'active' && m === selectedMonth)
                                                                ? 'bg-indigo-100 text-indigo-900 font-bold'
                                                                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                                                        }`}
                                                        title={m}
                                                    >
                                                        {m.slice(0, 3)}
                                                    </button>
                                                ))}
                                            </div>

                                            <button
                                                type="button"
                                                onClick={() => setSalesSelectedPeriod('FULL_FY')}
                                                className={`px-3 py-1 rounded-lg text-xs transition cursor-pointer font-bold ${
                                                    salesSelectedPeriod === 'FULL_FY'
                                                        ? 'bg-slate-50 text-amber-400 shadow-2xs'
                                                        : 'bg-white text-slate-800 border border-slate-200 hover:bg-slate-100'
                                                }`}
                                            >
                                                FULL FY TOTAL (APR - MAR)
                                            </button>
                                        </div>

                                        {isFullFy ? (
                                            <span className="text-[11px] text-amber-700 font-semibold bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200">
                                                Viewing 12-Month Cumulative FY Totals (Select any month to edit values)
                                            </span>
                                        ) : (
                                            <span className="text-[11px] text-slate-500">
                                                Editing <span className="font-semibold text-slate-800">{activeMonthName}</span> outward figures
                                            </span>
                                        )}
                                    </div>

                                    {/* ─── Compact 3-Way Outward Supplies Table (Columns: Taxable, IGST, CGST, SGST, Total) ─── */}
                                    <div className="overflow-x-auto border border-slate-200 rounded-2xl shadow-2xs bg-white">
                                        <table className="w-full text-left border-collapse text-xs">
                                            <thead>
                                                <tr className="bg-slate-100 text-slate-800 font-bold uppercase tracking-wider text-[11px] border-b border-slate-300 divide-x divide-slate-200">
                                                    <th className="p-3 text-left min-w-0 sm:min-w-[240px]">
                                                        Source / Return ({isFullFy ? 'Full FY Total' : activeMonthName})
                                                    </th>
                                                    <th className="p-3 text-right min-w-[125px]">Taxable</th>
                                                    <th className="p-3 text-right min-w-[115px]">IGST</th>
                                                    <th className="p-3 text-right min-w-[115px]">CGST</th>
                                                    <th className="p-3 text-right min-w-[115px]">SGST</th>
                                                    <th className="p-3 text-right min-w-[125px] bg-slate-200/80 text-slate-900 font-black">
                                                        Total
                                                    </th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-200">
                                                {/* Row 1: As Per Books (Sales Register) */}
                                                <tr className="hover:bg-blue-50/20 transition divide-x divide-slate-100">
                                                    <td className="p-3 font-bold text-blue-950 bg-blue-50/30">
                                                        <div className="flex items-center gap-2">
                                                            <span className="w-2.5 h-2.5 rounded-full bg-blue-600 shrink-0" />
                                                            <span className="font-bold">1. As Per Books (Sales Register)</span>
                                                        </div>
                                                    </td>
                                                    {isFullFy ? (
                                                        <td className="p-3 text-right font-mono font-bold text-slate-800">₹{booksRow.taxable.toLocaleString('en-IN')}</td>
                                                    ) : (
                                                        <td className="p-2 text-right">
                                                            <input
                                                                type="number"
                                                                value={booksRow.taxable === 0 ? '' : booksRow.taxable}
                                                                placeholder="0"
                                                                onChange={(e) => handleUpdateSalesMatrixCell(safeMonthIdx, 'books', 'taxable', e.target.value)}
                                                                disabled={!isJuniorAllowedToEdit}
                                                                className="w-full max-w-[125px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-slate-50"
                                                            />
                                                        </td>
                                                    )}
                                                    {isFullFy ? (
                                                        <td className="p-3 text-right font-mono font-bold text-slate-800">₹{booksRow.igst.toLocaleString('en-IN')}</td>
                                                    ) : (
                                                        <td className="p-2 text-right">
                                                            <input
                                                                type="number"
                                                                value={booksRow.igst === 0 ? '' : booksRow.igst}
                                                                placeholder="0"
                                                                onChange={(e) => handleUpdateSalesMatrixCell(safeMonthIdx, 'books', 'igst', e.target.value)}
                                                                disabled={!isJuniorAllowedToEdit}
                                                                className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-slate-50"
                                                            />
                                                        </td>
                                                    )}
                                                    {isFullFy ? (
                                                        <td className="p-3 text-right font-mono font-bold text-slate-800">₹{booksRow.cgst.toLocaleString('en-IN')}</td>
                                                    ) : (
                                                        <td className="p-2 text-right">
                                                            <input
                                                                type="number"
                                                                value={booksRow.cgst === 0 ? '' : booksRow.cgst}
                                                                placeholder="0"
                                                                onChange={(e) => handleUpdateSalesMatrixCell(safeMonthIdx, 'books', 'cgst', e.target.value)}
                                                                disabled={!isJuniorAllowedToEdit}
                                                                className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-slate-50"
                                                            />
                                                        </td>
                                                    )}
                                                    {isFullFy ? (
                                                        <td className="p-3 text-right font-mono font-bold text-slate-800">₹{booksRow.sgst.toLocaleString('en-IN')}</td>
                                                    ) : (
                                                        <td className="p-2 text-right">
                                                            <input
                                                                type="number"
                                                                value={booksRow.sgst === 0 ? '' : booksRow.sgst}
                                                                placeholder="0"
                                                                onChange={(e) => handleUpdateSalesMatrixCell(safeMonthIdx, 'books', 'sgst', e.target.value)}
                                                                disabled={!isJuniorAllowedToEdit}
                                                                className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-slate-50"
                                                            />
                                                        </td>
                                                    )}
                                                    <td className="p-3 text-right font-mono font-bold text-slate-900 bg-blue-50/40">
                                                        ₹{booksRow.totalTax.toLocaleString('en-IN')}
                                                    </td>
                                                </tr>

                                                {/* Row 2: As Per GSTR-1 (Portal Outward Supplies) */}
                                                <tr className="hover:bg-indigo-50/20 transition divide-x divide-slate-100">
                                                    <td className="p-3 font-bold text-indigo-950 bg-indigo-50/30">
                                                        <div className="flex items-center gap-2">
                                                            <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 shrink-0" />
                                                            <span className="font-bold">2. As Per GSTR-1 (Portal Outward Supplies)</span>
                                                        </div>
                                                    </td>
                                                    {isFullFy ? (
                                                        <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr1Row.taxable.toLocaleString('en-IN')}</td>
                                                    ) : (
                                                        <td className="p-2 text-right">
                                                            <input
                                                                type="number"
                                                                value={gstr1Row.taxable === 0 ? '' : gstr1Row.taxable}
                                                                placeholder="0"
                                                                onChange={(e) => handleUpdateSalesMatrixCell(safeMonthIdx, 'gstr1', 'taxable', e.target.value)}
                                                                disabled={!isJuniorAllowedToEdit}
                                                                className="w-full max-w-[125px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:bg-slate-50"
                                                            />
                                                        </td>
                                                    )}
                                                    {isFullFy ? (
                                                        <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr1Row.igst.toLocaleString('en-IN')}</td>
                                                    ) : (
                                                        <td className="p-2 text-right">
                                                            <input
                                                                type="number"
                                                                value={gstr1Row.igst === 0 ? '' : gstr1Row.igst}
                                                                placeholder="0"
                                                                onChange={(e) => handleUpdateSalesMatrixCell(safeMonthIdx, 'gstr1', 'igst', e.target.value)}
                                                                disabled={!isJuniorAllowedToEdit}
                                                                className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:bg-slate-50"
                                                            />
                                                        </td>
                                                    )}
                                                    {isFullFy ? (
                                                        <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr1Row.cgst.toLocaleString('en-IN')}</td>
                                                    ) : (
                                                        <td className="p-2 text-right">
                                                            <input
                                                                type="number"
                                                                value={gstr1Row.cgst === 0 ? '' : gstr1Row.cgst}
                                                                placeholder="0"
                                                                onChange={(e) => handleUpdateSalesMatrixCell(safeMonthIdx, 'gstr1', 'cgst', e.target.value)}
                                                                disabled={!isJuniorAllowedToEdit}
                                                                className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:bg-slate-50"
                                                            />
                                                        </td>
                                                    )}
                                                    {isFullFy ? (
                                                        <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr1Row.sgst.toLocaleString('en-IN')}</td>
                                                    ) : (
                                                        <td className="p-2 text-right">
                                                            <input
                                                                type="number"
                                                                value={gstr1Row.sgst === 0 ? '' : gstr1Row.sgst}
                                                                placeholder="0"
                                                                onChange={(e) => handleUpdateSalesMatrixCell(safeMonthIdx, 'gstr1', 'sgst', e.target.value)}
                                                                disabled={!isJuniorAllowedToEdit}
                                                                className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:bg-slate-50"
                                                            />
                                                        </td>
                                                    )}
                                                    <td className="p-3 text-right font-mono font-bold text-slate-900 bg-indigo-50/40">
                                                        ₹{gstr1Row.totalTax.toLocaleString('en-IN')}
                                                    </td>
                                                </tr>

                                                {/* Row 3: As Per GSTR-3B (Summary Return Filed) */}
                                                <tr className="hover:bg-purple-50/20 transition divide-x divide-slate-100">
                                                    <td className="p-3 font-bold text-purple-950 bg-purple-50/30">
                                                        <div className="flex items-center gap-2">
                                                            <span className="w-2.5 h-2.5 rounded-full bg-purple-600 shrink-0" />
                                                            <span className="font-bold">4. As Per GSTR-3B (Summary Return Filed)</span>
                                                        </div>
                                                    </td>
                                                    {isFullFy ? (
                                                        <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr3bRow.taxable.toLocaleString('en-IN')}</td>
                                                    ) : (
                                                        <td className="p-2 text-right">
                                                            <input
                                                                type="number"
                                                                value={gstr3bRow.taxable === 0 ? '' : gstr3bRow.taxable}
                                                                placeholder="0"
                                                                onChange={(e) => handleUpdateSalesMatrixCell(safeMonthIdx, 'gstr3b', 'taxable', e.target.value)}
                                                                disabled={!isJuniorAllowedToEdit}
                                                                className="w-full max-w-[125px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500 disabled:bg-slate-50"
                                                            />
                                                        </td>
                                                    )}
                                                    {isFullFy ? (
                                                        <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr3bRow.igst.toLocaleString('en-IN')}</td>
                                                    ) : (
                                                        <td className="p-2 text-right">
                                                            <input
                                                                type="number"
                                                                value={gstr3bRow.igst === 0 ? '' : gstr3bRow.igst}
                                                                placeholder="0"
                                                                onChange={(e) => handleUpdateSalesMatrixCell(safeMonthIdx, 'gstr3b', 'igst', e.target.value)}
                                                                disabled={!isJuniorAllowedToEdit}
                                                                className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500 disabled:bg-slate-50"
                                                            />
                                                        </td>
                                                    )}
                                                    {isFullFy ? (
                                                        <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr3bRow.cgst.toLocaleString('en-IN')}</td>
                                                    ) : (
                                                        <td className="p-2 text-right">
                                                            <input
                                                                type="number"
                                                                value={gstr3bRow.cgst === 0 ? '' : gstr3bRow.cgst}
                                                                placeholder="0"
                                                                onChange={(e) => handleUpdateSalesMatrixCell(safeMonthIdx, 'gstr3b', 'cgst', e.target.value)}
                                                                disabled={!isJuniorAllowedToEdit}
                                                                className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500 disabled:bg-slate-50"
                                                            />
                                                        </td>
                                                    )}
                                                    {isFullFy ? (
                                                        <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr3bRow.sgst.toLocaleString('en-IN')}</td>
                                                    ) : (
                                                        <td className="p-2 text-right">
                                                            <input
                                                                type="number"
                                                                value={gstr3bRow.sgst === 0 ? '' : gstr3bRow.sgst}
                                                                placeholder="0"
                                                                onChange={(e) => handleUpdateSalesMatrixCell(safeMonthIdx, 'gstr3b', 'sgst', e.target.value)}
                                                                disabled={!isJuniorAllowedToEdit}
                                                                className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500 disabled:bg-slate-50"
                                                            />
                                                        </td>
                                                    )}
                                                    <td className="p-3 text-right font-mono font-bold text-slate-900 bg-purple-50/40">
                                                        ₹{gstr3bRow.totalTax.toLocaleString('en-IN')}
                                                    </td>
                                                </tr>

                                                {/* Row 4: Diff Books vs GSTR-1 */}
                                                <tr className="bg-amber-50/20 hover:bg-amber-50/40 transition font-bold divide-x divide-slate-100 border-t-2 border-slate-200">
                                                    <td className="p-3 text-amber-950 bg-amber-50/40">
                                                        <div className="flex items-center gap-2">
                                                            <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" />
                                                            <span className="font-bold">3. Comparison: Books vs GSTR-1 (Books - R1)</span>
                                                        </div>
                                                    </td>
                                                    {renderDiffCell(diffR1.taxable)}
                                                    {renderDiffCell(diffR1.igst)}
                                                    {renderDiffCell(diffR1.cgst)}
                                                    {renderDiffCell(diffR1.sgst)}
                                                    {renderDiffCell(diffR1.totalTax)}
                                                </tr>

                                                {/* Row 5: Diff Books vs GSTR-3B */}
                                                <tr className="bg-rose-50/20 hover:bg-rose-50/40 transition font-bold divide-x divide-slate-100">
                                                    <td className="p-3 text-rose-950 bg-rose-50/40">
                                                        <div className="flex items-center gap-2">
                                                            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0" />
                                                            <span className="font-bold">5. Comparison: Books vs GSTR-3B (Books - 3B)</span>
                                                        </div>
                                                    </td>
                                                    {renderDiffCell(diff3b.taxable)}
                                                    {renderDiffCell(diff3b.igst)}
                                                    {renderDiffCell(diff3b.cgst)}
                                                    {renderDiffCell(diff3b.sgst)}
                                                    {renderDiffCell(diff3b.totalTax)}
                                                </tr>

                                                {/* Row 6: DRC-01B Diff GSTR-1 vs GSTR-3B */}
                                                <tr className="bg-red-50/30 hover:bg-red-50/50 transition font-bold divide-x divide-slate-100 border-b">
                                                    <td className="p-3 text-red-950 bg-red-50/50">
                                                        <div className="flex items-center gap-2">
                                                            <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                                                            <span className="font-bold">DRC-01B Difference: GSTR-1 vs GSTR-3B (R1 - 3B)</span>
                                                        </div>
                                                    </td>
                                                    {renderDiffCell(diffDrc.taxable)}
                                                    {renderDiffCell(diffDrc.igst)}
                                                    {renderDiffCell(diffDrc.cgst)}
                                                    {renderDiffCell(diffDrc.sgst)}
                                                    {renderDiffCell(diffDrc.totalTax)}
                                                </tr>
                                            </tbody>
                                        </table>
                                        {/* Reconciliation Metadata & Field Markers: Taxable | CGST | SGST | IGST | Nil/Exempt | Export | Diff Taxable | Diff CGST | Diff SGST | Diff IGST | Diff Nil | Diff Export */}
                                    </div>

                                    {/* Statutory Thresholds & Auditor Remarks */}
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                                        <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-3">
                                            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                                <ShieldCheck className="w-4 h-4 text-indigo-600" />
                                                <span>Statutory Threshold Scrutiny</span>
                                            </h4>
                                            <div className="flex items-center justify-between text-xs py-1.5 border-b border-slate-200">
                                                <div>
                                                    <span className="font-semibold text-slate-800 block">E-Invoicing Applicability u/Rule 48(4)</span>
                                                    <span className="text-[11px] text-slate-500">Mandatory IRN if aggregate turnover exceeds ₹5 Crore in any preceding FY</span>
                                                </div>
                                                <span className={`px-2.5 py-1 rounded-lg font-bold text-xs ${
                                                    verification?.sales?.eInvoicingApplicable
                                                        ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                                        : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                                }`}>
                                                    {verification?.sales?.eInvoicingApplicable ? 'APPLICABLE (> ₹5 Cr)' : 'EXEMPT (< ₹5 Cr)'}
                                                </span>
                                            </div>
                                            <div className="flex items-center justify-between text-xs py-1.5">
                                                <div>
                                                    <span className="font-semibold text-slate-800 block">Tax Audit u/s 44AB Applicability</span>
                                                    <span className="text-[11px] text-slate-500">Mandatory Form 3CD/3CA if turnover exceeds ₹10 Crore (&gt;95% digital transactions)</span>
                                                </div>
                                                <span className={`px-2.5 py-1 rounded-lg font-bold text-xs ${
                                                    verification?.sales?.taxAuditApplicable
                                                        ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                                        : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                                }`}>
                                                    {verification?.sales?.taxAuditApplicable ? 'APPLICABLE (> ₹10 Cr)' : 'BELOW THRESHOLD'}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-2">
                                            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                                <FileText className="w-4 h-4 text-blue-600" />
                                                <span>Junior / Senior Auditor Reconciliation Remarks</span>
                                            </h4>
                                            <textarea
                                                rows={3}
                                                value={verification?.sales?.remarks || ''}
                                                onChange={(e) => handleUpdateSalesRemarks(e.target.value)}
                                                disabled={!isJuniorAllowedToEdit}
                                                placeholder="Record notes on observed differences, timing discrepancies in credit/debit notes, unfiled amendments, or management explanation..."
                                                className="w-full p-2.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 disabled:bg-slate-100 disabled:text-slate-500"
                                            />
                                            <span className="text-[11px] text-slate-500 block">
                                                Auto-saved with working sheet. Included in final Zero-Merge Excel audit package.
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            );
                        })()}

                        {/* 3.2 Purchase Reco View */}
                        {activeGstSubTab === 'purchase' && (() => {
                            const monthsList = [
                                'April', 'May', 'June', 'July', 'August', 'September',
                                'October', 'November', 'December', 'January', 'February', 'March'
                            ];

                            const isFullFy = purchaseSelectedPeriod === 'FULL_FY';
                            const effectiveMonth = purchaseSelectedPeriod === 'active' ? selectedMonth : purchaseSelectedPeriod;
                            const activeMonthIdx = monthsList.findIndex(m => m.toLowerCase() === effectiveMonth.toLowerCase());
                            const safeMonthIdx = activeMonthIdx >= 0 ? activeMonthIdx : 0;
                            const activeMonthName = isFullFy ? 'FULL FY TOTAL (APR - MAR)' : monthsList[safeMonthIdx];

                            const booksRow = isFullFy
                                ? {
                                    cgst: purchaseMatrixTotals.books.cgst,
                                    sgst: purchaseMatrixTotals.books.sgst,
                                    igst: purchaseMatrixTotals.books.igst,
                                    cess: purchaseMatrixTotals.books.cess,
                                    nilRated: purchaseMatrixTotals.books.nilRated,
                                    totalTax: purchaseMatrixTotals.books.totalTax
                                }
                                : {
                                    cgst: purchaseMatrixData[safeMonthIdx]?.books?.cgst || 0,
                                    sgst: purchaseMatrixData[safeMonthIdx]?.books?.sgst || 0,
                                    igst: purchaseMatrixData[safeMonthIdx]?.books?.igst || 0,
                                    cess: purchaseMatrixData[safeMonthIdx]?.books?.cess || 0,
                                    nilRated: purchaseMatrixData[safeMonthIdx]?.books?.nilRated || 0,
                                    totalTax: (purchaseMatrixData[safeMonthIdx]?.books?.cgst || 0) +
                                              (purchaseMatrixData[safeMonthIdx]?.books?.sgst || 0) +
                                              (purchaseMatrixData[safeMonthIdx]?.books?.igst || 0) +
                                              (purchaseMatrixData[safeMonthIdx]?.books?.cess || 0)
                                };

                            const gstr2bRow = isFullFy
                                ? {
                                    cgst: purchaseMatrixTotals.gstr2b.cgst,
                                    sgst: purchaseMatrixTotals.gstr2b.sgst,
                                    igst: purchaseMatrixTotals.gstr2b.igst,
                                    cess: purchaseMatrixTotals.gstr2b.cess,
                                    nilRated: purchaseMatrixTotals.gstr2b.nilRated,
                                    totalTax: purchaseMatrixTotals.gstr2b.totalTax
                                }
                                : {
                                    cgst: purchaseMatrixData[safeMonthIdx]?.gstr2b?.cgst || 0,
                                    sgst: purchaseMatrixData[safeMonthIdx]?.gstr2b?.sgst || 0,
                                    igst: purchaseMatrixData[safeMonthIdx]?.gstr2b?.igst || 0,
                                    cess: purchaseMatrixData[safeMonthIdx]?.gstr2b?.cess || 0,
                                    nilRated: purchaseMatrixData[safeMonthIdx]?.gstr2b?.nilRated || 0,
                                    totalTax: (purchaseMatrixData[safeMonthIdx]?.gstr2b?.cgst || 0) +
                                              (purchaseMatrixData[safeMonthIdx]?.gstr2b?.sgst || 0) +
                                              (purchaseMatrixData[safeMonthIdx]?.gstr2b?.igst || 0) +
                                              (purchaseMatrixData[safeMonthIdx]?.gstr2b?.cess || 0)
                                };

                            const gstr3bRow = isFullFy
                                ? {
                                    cgst: purchaseMatrixTotals.gstr3b.cgst,
                                    sgst: purchaseMatrixTotals.gstr3b.sgst,
                                    igst: purchaseMatrixTotals.gstr3b.igst,
                                    cess: purchaseMatrixTotals.gstr3b.cess,
                                    nilRated: purchaseMatrixTotals.gstr3b.nilRated,
                                    totalTax: purchaseMatrixTotals.gstr3b.totalTax
                                }
                                : {
                                    cgst: purchaseMatrixData[safeMonthIdx]?.gstr3b?.cgst || 0,
                                    sgst: purchaseMatrixData[safeMonthIdx]?.gstr3b?.sgst || 0,
                                    igst: purchaseMatrixData[safeMonthIdx]?.gstr3b?.igst || 0,
                                    cess: purchaseMatrixData[safeMonthIdx]?.gstr3b?.cess || 0,
                                    nilRated: purchaseMatrixData[safeMonthIdx]?.gstr3b?.nilRated || 0,
                                    totalTax: (purchaseMatrixData[safeMonthIdx]?.gstr3b?.cgst || 0) +
                                              (purchaseMatrixData[safeMonthIdx]?.gstr3b?.sgst || 0) +
                                              (purchaseMatrixData[safeMonthIdx]?.gstr3b?.igst || 0) +
                                              (purchaseMatrixData[safeMonthIdx]?.gstr3b?.cess || 0)
                                };

                            const diff2b = {
                                cgst: booksRow.cgst - gstr2bRow.cgst,
                                sgst: booksRow.sgst - gstr2bRow.sgst,
                                igst: booksRow.igst - gstr2bRow.igst,
                                cess: booksRow.cess - gstr2bRow.cess,
                                nilRated: booksRow.nilRated - gstr2bRow.nilRated,
                                totalTax: booksRow.totalTax - gstr2bRow.totalTax
                            };

                            const diff3b = {
                                cgst: booksRow.cgst - gstr3bRow.cgst,
                                sgst: booksRow.sgst - gstr3bRow.sgst,
                                igst: booksRow.igst - gstr3bRow.igst,
                                cess: booksRow.cess - gstr3bRow.cess,
                                nilRated: booksRow.nilRated - gstr3bRow.nilRated,
                                totalTax: booksRow.totalTax - gstr3bRow.totalTax
                            };

                            const diffDrc = {
                                cgst: gstr3bRow.cgst - gstr2bRow.cgst,
                                sgst: gstr3bRow.sgst - gstr2bRow.sgst,
                                igst: gstr3bRow.igst - gstr2bRow.igst,
                                cess: gstr3bRow.cess - gstr2bRow.cess,
                                nilRated: gstr3bRow.nilRated - gstr2bRow.nilRated,
                                totalTax: gstr3bRow.totalTax - gstr2bRow.totalTax
                            };

                            const renderDiffCell = (diff: number) => {
                                const isZero = diff === 0;
                                return (
                                    <td className="p-3 text-right font-mono text-xs">
                                        <span className={`px-2.5 py-1 rounded-lg inline-block ${
                                            isZero
                                                ? 'text-slate-500 font-normal bg-slate-50'
                                                : (diff > 0 ? 'text-amber-700 bg-amber-50 font-bold border border-amber-200' : 'text-rose-700 bg-rose-50 font-bold border border-rose-200')
                                        }`}>
                                            {isZero ? '₹0' : (diff > 0 ? `+₹${diff.toLocaleString('en-IN')}` : `-₹${Math.abs(diff).toLocaleString('en-IN')}`)}
                                        </span>
                                    </td>
                                );
                            };

                            return (
                                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 space-y-6">
                                    {/* Top Header & View Mode Switcher */}
                                    <div className="flex items-center justify-between flex-wrap gap-3 pb-4 border-b border-slate-100">
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 inline-block" />
                                                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                                    3.2 Purchase Register vs GSTR-2B Inward ITC Reconciliation
                                                </h3>
                                            </div>
                                            <p className="text-xs text-slate-500 mt-0.5">
                                                12-Month Inward Supplies &amp; Tax Credit (ITC) 3-Way Reconciliation Matrix (April – March). Pure tax credit audit without taxable value column.
                                            </p>
                                        </div>

                                        <div className="flex items-center gap-2 flex-wrap">
                                            {verification?.purchase?.isDrc01cTriggered && (
                                                <span className="px-3 py-1 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 font-bold text-xs flex items-center gap-1.5 shadow-2xs">
                                                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600 animate-pulse" />
                                                    <span>Rule 88D / DRC-01C Risk</span>
                                                </span>
                                            )}

                                            {/* View Mode Pills */}
                                            <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200 text-xs font-semibold">
                                                <button
                                                    type="button"
                                                    onClick={() => setPurchaseMatrixViewMode('all')}
                                                    className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                                                        purchaseMatrixViewMode === 'all'
                                                            ? 'bg-white text-slate-900 shadow-2xs font-bold'
                                                            : 'text-slate-600 hover:text-slate-900'
                                                    }`}
                                                    title="Show all 5 blocks side by side"
                                                >
                                                    All 5 Blocks (Comprehensive)
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setPurchaseMatrixViewMode('books_2b')}
                                                    className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                                                        purchaseMatrixViewMode === 'books_2b'
                                                            ? 'bg-white text-blue-900 shadow-2xs font-bold'
                                                            : 'text-slate-600 hover:text-slate-900'
                                                    }`}
                                                    title="Focus on Books vs GSTR-2B"
                                                >
                                                    Books vs GSTR-2B
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setPurchaseMatrixViewMode('books_3b')}
                                                    className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                                                        purchaseMatrixViewMode === 'books_3b'
                                                            ? 'bg-white text-purple-900 shadow-2xs font-bold'
                                                            : 'text-slate-600 hover:text-slate-900'
                                                    }`}
                                                    title="Focus on Books vs GSTR-3B"
                                                >
                                                    Books vs GSTR-3B
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setPurchaseMatrixViewMode('drc01c')}
                                                    className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                                                        purchaseMatrixViewMode === 'drc01c'
                                                            ? 'bg-white text-rose-900 shadow-2xs font-bold'
                                                            : 'text-slate-600 hover:text-slate-900'
                                                    }`}
                                                    title="GSTR-2B vs GSTR-3B DRC-01C Scrutiny"
                                                >
                                                    DRC-01C Scrutiny (2B vs 3B)
                                                </button>
                                            </div>
                                        </div>
                                    </div>

                                                                                                                                                                                    {/* 3.2 purchase (2B): same organisation + run picker, loads the 2B matrix */}
                                    <RecoRunPicker
                                        tone="emerald"
                                        organisations={gstClients}
                                        organisation={recoClientGstin}
                                        onOrganisation={setRecoClientGstin}
                                        runs={purchaseRecoRuns}
                                        runId={selectedPurchaseRunId}
                                        onRun={setSelectedPurchaseRunId}
                                        overwrite={purchaseRecoOverwrite}
                                        onOverwrite={setPurchaseRecoOverwrite}
                                        onLoad={handleLoadPurchaseRecoRun}
                                        loading={isLoadingPurchaseReco}
                                        buttonLabel="Load 2B data"
                                        source={purchaseRecoSource}
                                        sourceNote="Books and GSTR-2B blocks only; GSTR-3B is entered manually."
                                    />

{/* Quick Actions & Seed Bar */}
                                    <div className="flex items-center justify-between flex-wrap gap-2 text-xs bg-slate-50/80 p-3 rounded-xl border border-slate-200">
                                        <div className="flex items-center gap-2 text-slate-600">
                                            <Sparkles className="w-4 h-4 text-indigo-600" />
                                            <span className="font-semibold text-slate-700">Junior Entry &amp; Automation Tools:</span>
                                            <span className="text-slate-500">Auto-fill active month ({selectedMonth}) or enter monthly inward tax credits below.</span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={handleSeedActiveMonthIntoPurchaseMatrix}
                                                className="flex items-center gap-1.5 px-3 py-1 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg font-semibold transition shadow-2xs cursor-pointer"
                                                title={`Copy inward tax into ${selectedMonth} row`}
                                            >
                                                <Plus className="w-3.5 h-3.5 text-indigo-600" />
                                                <span>Auto-Fill Active Month ({selectedMonth})</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleResetPurchaseMatrix}
                                                className="flex items-center gap-1.5 px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-lg font-semibold transition cursor-pointer"
                                                title="Clear all 12 rows"
                                            >
                                                <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                                                <span>Reset Matrix</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleDownloadExcel}
                                                className="flex items-center gap-1.5 px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold transition shadow-2xs cursor-pointer"
                                                title="Export Zero-Merge Multi-Tab Analytical Excel"
                                            >
                                                <Download className="w-3.5 h-3.5" />
                                                <span>Export Sheet</span>
                                            </button>
                                        </div>
                                    </div>

                                    {/* Executive Summary Cards */}
                                    <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
                                        {/* Card 1: Books */}
                                        <div className="bg-blue-50/50 border border-blue-200/80 p-3.5 rounded-xl">
                                            <div className="flex items-center justify-between mb-1">
                                                <span className="text-blue-700 font-bold uppercase tracking-wider text-[11px]">1. Books (Purchase Reg)</span>
                                                <span className="text-[10px] bg-blue-100 text-blue-800 px-1.5 py-0.5 rounded font-mono">FY TOTAL</span>
                                            </div>
                                            <div className="text-base font-bold font-mono text-slate-900">
                                                ₹{(purchaseMatrixTotals.books.totalTax > 0 ? purchaseMatrixTotals.books.totalTax : (verification?.purchase?.booksTax ?? 0)).toLocaleString('en-IN')}
                                            </div>
                                            <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                                                CGST: ₹{purchaseMatrixTotals.books.cgst.toLocaleString('en-IN')} | SGST: ₹{purchaseMatrixTotals.books.sgst.toLocaleString('en-IN')}
                                            </div>
                                        </div>

                                        {/* Card 2: GSTR-2B */}
                                        <div className="bg-indigo-50/50 border border-indigo-200/80 p-3.5 rounded-xl">
                                            <div className="flex items-center justify-between mb-1">
                                                <span className="text-indigo-700 font-bold uppercase tracking-wider text-[11px]">2. GSTR-2B (Inward ITC)</span>
                                                <span className="text-[10px] bg-indigo-100 text-indigo-800 px-1.5 py-0.5 rounded font-mono">PORTAL</span>
                                            </div>
                                            <div className="text-base font-bold font-mono text-slate-900">
                                                ₹{(purchaseMatrixTotals.gstr2b.totalTax > 0 ? purchaseMatrixTotals.gstr2b.totalTax : (verification?.purchase?.twoBTax ?? 0)).toLocaleString('en-IN')}
                                            </div>
                                            <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                                                CGST: ₹{purchaseMatrixTotals.gstr2b.cgst.toLocaleString('en-IN')} | SGST: ₹{purchaseMatrixTotals.gstr2b.sgst.toLocaleString('en-IN')}
                                            </div>
                                        </div>

                                        {/* Card 3: Books vs 2B Variance */}
                                        <div className={`p-3.5 rounded-xl border ${
                                            Math.abs((purchaseMatrixTotals.books.totalTax > 0 ? purchaseMatrixTotals.diff2b.totalTax : (Math.abs((verification?.purchase?.booksTax ?? 0) - (verification?.purchase?.twoBTax ?? 0))))) === 0
                                                ? 'bg-emerald-50/50 border-emerald-200/80'
                                                : 'bg-amber-50/50 border-amber-200/80'
                                        }`}>
                                            <div className="flex items-center justify-between mb-1">
                                                <span className="text-amber-800 font-bold uppercase tracking-wider text-[11px]">3. Books vs 2B Diff</span>
                                                <span className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                                                    Math.abs((purchaseMatrixTotals.books.totalTax > 0 ? purchaseMatrixTotals.diff2b.totalTax : (Math.abs((verification?.purchase?.booksTax ?? 0) - (verification?.purchase?.twoBTax ?? 0))))) === 0
                                                        ? 'bg-emerald-100 text-emerald-800'
                                                        : 'bg-amber-100 text-amber-800 font-bold'
                                                }`}>
                                                    {Math.abs((purchaseMatrixTotals.books.totalTax > 0 ? purchaseMatrixTotals.diff2b.totalTax : (Math.abs((verification?.purchase?.booksTax ?? 0) - (verification?.purchase?.twoBTax ?? 0))))) === 0 ? 'MATCHED' : 'VARIANCE'}
                                                </span>
                                            </div>
                                            <div className={`text-base font-bold font-mono ${
                                                Math.abs((purchaseMatrixTotals.books.totalTax > 0 ? purchaseMatrixTotals.diff2b.totalTax : (Math.abs((verification?.purchase?.booksTax ?? 0) - (verification?.purchase?.twoBTax ?? 0))))) === 0
                                                    ? 'text-emerald-700'
                                                    : 'text-amber-700'
                                            }`}>
                                                ₹{Math.abs((purchaseMatrixTotals.books.totalTax > 0 ? purchaseMatrixTotals.diff2b.totalTax : (Math.abs((verification?.purchase?.booksTax ?? 0) - (verification?.purchase?.twoBTax ?? 0))))).toLocaleString('en-IN')}
                                            </div>
                                            <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                                                IGST Diff: ₹{Math.abs(purchaseMatrixTotals.diff2b.igst).toLocaleString('en-IN')}
                                            </div>
                                        </div>

                                        {/* Card 4: GSTR-3B */}
                                        <div className="bg-purple-50/50 border border-purple-200/80 p-3.5 rounded-xl">
                                            <div className="flex items-center justify-between mb-1">
                                                <span className="text-purple-700 font-bold uppercase tracking-wider text-[11px]">4. GSTR-3B (ITC Claimed)</span>
                                                <span className="text-[10px] bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded font-mono">TABLE 4</span>
                                            </div>
                                            <div className="text-base font-bold font-mono text-slate-900">
                                                ₹{(purchaseMatrixTotals.gstr3b.totalTax > 0 ? purchaseMatrixTotals.gstr3b.totalTax : (verification?.purchase?.tax3b ?? verification?.purchase?.twoBTax ?? 0)).toLocaleString('en-IN')}
                                            </div>
                                            <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                                                CGST: ₹{purchaseMatrixTotals.gstr3b.cgst.toLocaleString('en-IN')} | SGST: ₹{purchaseMatrixTotals.gstr3b.sgst.toLocaleString('en-IN')}
                                            </div>
                                        </div>

                                        {/* Card 5: Rule 88D / DRC-01C Exposure */}
                                        <div className={`p-3.5 rounded-xl border ${
                                            verification?.purchase?.isDrc01cTriggered
                                                ? 'bg-rose-50 border-rose-200 text-rose-900'
                                                : 'bg-slate-50 border-slate-200 text-slate-700'
                                        }`}>
                                            <div className="flex items-center justify-between mb-1">
                                                <span className="font-bold uppercase tracking-wider text-[11px]">5. 2B vs 3B (DRC-01C)</span>
                                                <span className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                                                    verification?.purchase?.isDrc01cTriggered
                                                        ? 'bg-rose-100 text-rose-800 font-bold'
                                                        : 'bg-slate-200 text-slate-700'
                                                }`}>
                                                    {verification?.purchase?.isDrc01cTriggered ? 'NOTICE RISK' : 'NORMAL'}
                                                </span>
                                            </div>
                                            <div className="text-base font-bold font-mono">
                                                ₹{(purchaseMatrixTotals.gstr3b.totalTax > 0 ? Math.abs(purchaseMatrixTotals.diffDrc.totalTax) : (verification?.purchase?.taxDifference ?? 0)).toLocaleString('en-IN')}
                                            </div>
                                            <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                                                Rule 88D Threshold: ₹25,000 / 20%
                                            </div>
                                        </div>
                                    </div>

                                    {/* DRC-01C Notice Warning Banner */}
                                    {verification?.purchase?.drc01cReason && (
                                        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-2.5 shadow-2xs">
                                            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                                            <div>
                                                <span className="font-bold block mb-0.5">Statutory Scrutiny Alert — Rule 88D / Form DRC-01C Notice Risk</span>
                                                <span>{verification.purchase.drc01cReason}</span>
                                                <span className="block mt-1 text-[11px] text-rose-700">
                                                    Recommendation: Inward ITC claimed in GSTR-3B exceeds GSTR-2B auto-drafted available credit. Taxpayer is required to reverse the excess credit along with applicable interest under Section 50 or file an official explanation in Part B of Form DRC-01C within 7 days.
                                                </span>
                                            </div>
                                        </div>
                                    )}

                                    {/* ─── Purchase Excel Working Paper Attachment (Audit Evidence) ─── */}
                                    <input
                                        ref={purchaseFileInputRef}
                                        type="file"
                                        accept=".xlsx,.xls,.csv"
                                        onChange={handlePurchaseFileUpload}
                                        className="hidden"
                                    />
                                    {verification?.purchase?.excelAttachment ? (
                                        <div className="bg-emerald-50/70 border border-emerald-200/90 rounded-xl p-3.5 flex items-center justify-between flex-wrap gap-3 shadow-2xs">
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 rounded-xl bg-emerald-100 border border-emerald-200 flex items-center justify-center shrink-0">
                                                    <FileSpreadsheet className="w-5 h-5 text-emerald-700" />
                                                </div>
                                                <div>
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <span className="text-xs font-bold text-slate-900 font-mono">
                                                            {verification.purchase.excelAttachment.fileName}
                                                        </span>
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white uppercase tracking-wider">
                                                            Purchase Working Paper Attached
                                                        </span>
                                                    </div>
                                                    <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                                                        {verification.purchase.excelAttachment.fileSize && (
                                                            <span>{(verification.purchase.excelAttachment.fileSize / 1024).toFixed(1)} KB</span>
                                                        )}
                                                        {verification.purchase.excelAttachment.uploadedAt && (
                                                            <span>· Attached on {verification.purchase.excelAttachment.uploadedAt}</span>
                                                        )}
                                                        {verification.purchase.excelAttachment.uploadedBy && (
                                                            <span>by {verification.purchase.excelAttachment.uploadedBy}</span>
                                                        )}
                                                        {verification.purchase.excelAttachment.filePath && (
                                                            <span className="font-mono text-slate-600">({verification.purchase.excelAttachment.filePath})</span>
                                                        )}
                                                    </div>
                                                    {verification.purchase.excelAttachment.sheetNames && verification.purchase.excelAttachment.sheetNames.length > 0 && (
                                                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                                            <span className="text-[10px] font-semibold text-slate-500">Sheets ({verification.purchase.excelAttachment.sheetNames.length}):</span>
                                                            {verification.purchase.excelAttachment.sheetNames.map((sName, sIdx) => (
                                                                <span key={sIdx} className="px-1.5 py-0.5 bg-white border border-emerald-200 rounded text-[10px] font-mono text-emerald-800">
                                                                    {sName}
                                                                </span>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-2">
                                                {verification.purchase.excelAttachment.fileData && (
                                                    <button
                                                        type="button"
                                                        onClick={handleDownloadPurchaseAttachment}
                                                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                                                        title="Download attached Excel file"
                                                    >
                                                        <Download className="w-3.5 h-3.5" />
                                                        <span>Download Excel</span>
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => purchaseFileInputRef.current?.click()}
                                                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center gap-1.5 transition cursor-pointer border border-slate-200 shadow-2xs"
                                                    title="Replace attached file"
                                                >
                                                    <UploadCloud className="w-3.5 h-3.5 text-slate-500" />
                                                    <span>Replace</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handleRemovePurchaseAttachment}
                                                    className="p-1.5 rounded-lg bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 transition cursor-pointer border border-slate-200"
                                                    title="Remove attachment"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="bg-slate-50/80 border border-dashed border-slate-300 rounded-xl p-3 flex items-center justify-between flex-wrap gap-2">
                                            <div className="flex items-center gap-2.5">
                                                <div className="w-8 h-8 rounded-lg bg-slate-200/80 flex items-center justify-center shrink-0">
                                                    <Paperclip className="w-4 h-4 text-slate-600" />
                                                </div>
                                                <div>
                                                    <span className="text-xs font-bold text-slate-800 block">
                                                        Attach Purchase &amp; 2B Inward ITC Working Excel (Audit Evidence)
                                                    </span>
                                                    <span className="text-[11px] text-slate-500">
                                                        Upload client Purchase Register, GSTR-2B inward report, or detailed ITC reco file (.xlsx, .xls, .csv)
                                                    </span>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-2 flex-wrap">
                                                <button
                                                    type="button"
                                                    onClick={() => purchaseFileInputRef.current?.click()}
                                                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                                                >
                                                    <UploadCloud className="w-3.5 h-3.5" />
                                                    <span>Choose Excel File</span>
                                                </button>

                                                <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-2 py-1">
                                                    <input
                                                        type="text"
                                                        value={purchaseLocalPathInput}
                                                        onChange={(e) => setPurchaseLocalPathInput(e.target.value)}
                                                        placeholder="e.g. E:\Purchase_Working.xlsx"
                                                        className="text-xs font-mono text-slate-700 bg-transparent border-0 focus:outline-none w-36 sm:w-44"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={handleLinkPurchaseLocalPath}
                                                        className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[10px] transition cursor-pointer"
                                                    >
                                                        Link Path
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* ─── Period Selector Bar ─── */}
                                    <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 flex items-center justify-between flex-wrap gap-2">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5 mr-1">
                                                <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                                                <span>Period View:</span>
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => setPurchaseSelectedPeriod('active')}
                                                className={`px-3 py-1 rounded-lg text-xs transition cursor-pointer font-bold flex items-center gap-1.5 ${
                                                    purchaseSelectedPeriod === 'active' || purchaseSelectedPeriod === selectedMonth
                                                        ? 'bg-indigo-600 text-white shadow-2xs'
                                                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                                                }`}
                                            >
                                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                                <span>Active Audit Month ({selectedMonth})</span>
                                            </button>

                                            <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-0.5">
                                                {monthsList.map((m) => (
                                                    <button
                                                        key={m}
                                                        type="button"
                                                        onClick={() => setPurchaseSelectedPeriod(m)}
                                                        className={`px-2 py-0.5 rounded text-[11px] font-semibold transition cursor-pointer ${
                                                            (purchaseSelectedPeriod === m) || (purchaseSelectedPeriod === 'active' && m === selectedMonth)
                                                                ? 'bg-indigo-100 text-indigo-900 font-bold'
                                                                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                                                        }`}
                                                        title={m}
                                                    >
                                                        {m.slice(0, 3)}
                                                    </button>
                                                ))}
                                            </div>

                                            <button
                                                type="button"
                                                onClick={() => setPurchaseSelectedPeriod('FULL_FY')}
                                                className={`px-3 py-1 rounded-lg text-xs transition cursor-pointer font-bold ${
                                                    purchaseSelectedPeriod === 'FULL_FY'
                                                        ? 'bg-slate-50 text-amber-400 shadow-2xs'
                                                        : 'bg-white text-slate-800 border border-slate-200 hover:bg-slate-100'
                                                }`}
                                            >
                                                FULL FY TOTAL (APR - MAR)
                                            </button>
                                        </div>

                                        {isFullFy ? (
                                            <span className="text-[11px] text-amber-700 font-semibold bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200">
                                                Viewing 12-Month Cumulative FY Totals (Select any month to edit values)
                                            </span>
                                        ) : (
                                            <span className="text-[11px] text-slate-500">
                                                Editing <span className="font-semibold text-slate-800">{activeMonthName}</span> inward figures
                                            </span>
                                        )}
                                    </div>

                                    {/* ─── Compact 3-Way Inward ITC Table (Columns: CGST, SGST, IGST, Cess, Nil/Exempt, Total ITC - NO TAXABLE) ─── */}
                                    <div className="overflow-x-auto border border-slate-200 rounded-2xl shadow-2xs bg-white">
                                        <table className="w-full text-left border-collapse text-xs">
                                            <thead>
                                                <tr className="bg-slate-100 text-slate-800 font-bold uppercase tracking-wider text-[11px] border-b border-slate-300 divide-x divide-slate-200">
                                                    <th className="p-3 text-left min-w-0 sm:min-w-[240px]">
                                                        Source / Return ({isFullFy ? 'Full FY Total' : activeMonthName})
                                                    </th>
                                                    <th className="p-3 text-right min-w-[115px]">CGST</th>
                                                    <th className="p-3 text-right min-w-[115px]">SGST</th>
                                                    <th className="p-3 text-right min-w-[115px]">IGST</th>
                                                    <th className="p-3 text-right min-w-[100px]">Cess</th>
                                                    <th className="p-3 text-right min-w-[100px]">Nil/Exempt</th>
                                                    <th className="p-3 text-right min-w-[125px] bg-slate-200/80 text-slate-900 font-black">
                                                        Total ITC
                                                    </th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-200">
                                                {/* Row 1: As Per Books (Purchase Register) */}
                                                {(purchaseMatrixViewMode === 'all' || purchaseMatrixViewMode === 'books_2b' || purchaseMatrixViewMode === 'books_3b') && (
                                                    <tr className="hover:bg-blue-50/20 transition divide-x divide-slate-100">
                                                        <td className="p-3 font-bold text-blue-950 bg-blue-50/30">
                                                            <div className="flex items-center gap-2">
                                                                <span className="w-2.5 h-2.5 rounded-full bg-blue-600 shrink-0" />
                                                                <span className="font-bold">1. As Per Books (Purchase Register)</span>
                                                            </div>
                                                        </td>
                                                        {isFullFy ? (
                                                            <td className="p-3 text-right font-mono font-bold text-slate-800">₹{booksRow.cgst.toLocaleString('en-IN')}</td>
                                                        ) : (
                                                            <td className="p-2 text-right">
                                                                <input
                                                                    type="number"
                                                                    value={booksRow.cgst === 0 ? '' : booksRow.cgst}
                                                                    placeholder="0"
                                                                    onChange={(e) => handleUpdatePurchaseMatrixCell(safeMonthIdx, 'books', 'cgst', e.target.value)}
                                                                    disabled={!isJuniorAllowedToEdit}
                                                                    className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-slate-50"
                                                                />
                                                            </td>
                                                        )}
                                                        {isFullFy ? (
                                                            <td className="p-3 text-right font-mono font-bold text-slate-800">₹{booksRow.sgst.toLocaleString('en-IN')}</td>
                                                        ) : (
                                                            <td className="p-2 text-right">
                                                                <input
                                                                    type="number"
                                                                    value={booksRow.sgst === 0 ? '' : booksRow.sgst}
                                                                    placeholder="0"
                                                                    onChange={(e) => handleUpdatePurchaseMatrixCell(safeMonthIdx, 'books', 'sgst', e.target.value)}
                                                                    disabled={!isJuniorAllowedToEdit}
                                                                    className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-slate-50"
                                                                />
                                                            </td>
                                                        )}
                                                        {isFullFy ? (
                                                            <td className="p-3 text-right font-mono font-bold text-slate-800">₹{booksRow.igst.toLocaleString('en-IN')}</td>
                                                        ) : (
                                                            <td className="p-2 text-right">
                                                                <input
                                                                    type="number"
                                                                    value={booksRow.igst === 0 ? '' : booksRow.igst}
                                                                    placeholder="0"
                                                                    onChange={(e) => handleUpdatePurchaseMatrixCell(safeMonthIdx, 'books', 'igst', e.target.value)}
                                                                    disabled={!isJuniorAllowedToEdit}
                                                                    className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-slate-50"
                                                                />
                                                            </td>
                                                        )}
                                                        {isFullFy ? (
                                                            <td className="p-3 text-right font-mono font-bold text-slate-800">₹{booksRow.cess.toLocaleString('en-IN')}</td>
                                                        ) : (
                                                            <td className="p-2 text-right">
                                                                <input
                                                                    type="number"
                                                                    value={booksRow.cess === 0 ? '' : booksRow.cess}
                                                                    placeholder="0"
                                                                    onChange={(e) => handleUpdatePurchaseMatrixCell(safeMonthIdx, 'books', 'cess', e.target.value)}
                                                                    disabled={!isJuniorAllowedToEdit}
                                                                    className="w-full max-w-[100px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-slate-50"
                                                                />
                                                            </td>
                                                        )}
                                                        {isFullFy ? (
                                                            <td className="p-3 text-right font-mono font-bold text-slate-800">₹{booksRow.nilRated.toLocaleString('en-IN')}</td>
                                                        ) : (
                                                            <td className="p-2 text-right">
                                                                <input
                                                                    type="number"
                                                                    value={booksRow.nilRated === 0 ? '' : booksRow.nilRated}
                                                                    placeholder="0"
                                                                    onChange={(e) => handleUpdatePurchaseMatrixCell(safeMonthIdx, 'books', 'nilRated', e.target.value)}
                                                                    disabled={!isJuniorAllowedToEdit}
                                                                    className="w-full max-w-[100px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-slate-50"
                                                                />
                                                            </td>
                                                        )}
                                                        <td className="p-3 text-right font-mono font-bold text-slate-900 bg-blue-50/40">
                                                            ₹{booksRow.totalTax.toLocaleString('en-IN')}
                                                        </td>
                                                    </tr>
                                                )}

                                                {/* Row 2: As Per GSTR-2B (Portal Inward Supplies) */}
                                                {(purchaseMatrixViewMode === 'all' || purchaseMatrixViewMode === 'books_2b' || purchaseMatrixViewMode === 'drc01c') && (
                                                    <tr className="hover:bg-indigo-50/20 transition divide-x divide-slate-100">
                                                        <td className="p-3 font-bold text-indigo-950 bg-indigo-50/30">
                                                            <div className="flex items-center gap-2">
                                                                <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 shrink-0" />
                                                                <span className="font-bold">2. As Per GSTR-2B (Portal Inward Supplies)</span>
                                                            </div>
                                                        </td>
                                                        {isFullFy ? (
                                                            <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr2bRow.cgst.toLocaleString('en-IN')}</td>
                                                        ) : (
                                                            <td className="p-2 text-right">
                                                                <input
                                                                    type="number"
                                                                    value={gstr2bRow.cgst === 0 ? '' : gstr2bRow.cgst}
                                                                    placeholder="0"
                                                                    onChange={(e) => handleUpdatePurchaseMatrixCell(safeMonthIdx, 'gstr2b', 'cgst', e.target.value)}
                                                                    disabled={!isJuniorAllowedToEdit}
                                                                    className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:bg-slate-50"
                                                                />
                                                            </td>
                                                        )}
                                                        {isFullFy ? (
                                                            <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr2bRow.sgst.toLocaleString('en-IN')}</td>
                                                        ) : (
                                                            <td className="p-2 text-right">
                                                                <input
                                                                    type="number"
                                                                    value={gstr2bRow.sgst === 0 ? '' : gstr2bRow.sgst}
                                                                    placeholder="0"
                                                                    onChange={(e) => handleUpdatePurchaseMatrixCell(safeMonthIdx, 'gstr2b', 'sgst', e.target.value)}
                                                                    disabled={!isJuniorAllowedToEdit}
                                                                    className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:bg-slate-50"
                                                                />
                                                            </td>
                                                        )}
                                                        {isFullFy ? (
                                                            <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr2bRow.igst.toLocaleString('en-IN')}</td>
                                                        ) : (
                                                            <td className="p-2 text-right">
                                                                <input
                                                                    type="number"
                                                                    value={gstr2bRow.igst === 0 ? '' : gstr2bRow.igst}
                                                                    placeholder="0"
                                                                    onChange={(e) => handleUpdatePurchaseMatrixCell(safeMonthIdx, 'gstr2b', 'igst', e.target.value)}
                                                                    disabled={!isJuniorAllowedToEdit}
                                                                    className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:bg-slate-50"
                                                                />
                                                            </td>
                                                        )}
                                                        {isFullFy ? (
                                                            <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr2bRow.cess.toLocaleString('en-IN')}</td>
                                                        ) : (
                                                            <td className="p-2 text-right">
                                                                <input
                                                                    type="number"
                                                                    value={gstr2bRow.cess === 0 ? '' : gstr2bRow.cess}
                                                                    placeholder="0"
                                                                    onChange={(e) => handleUpdatePurchaseMatrixCell(safeMonthIdx, 'gstr2b', 'cess', e.target.value)}
                                                                    disabled={!isJuniorAllowedToEdit}
                                                                    className="w-full max-w-[100px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:bg-slate-50"
                                                                />
                                                            </td>
                                                        )}
                                                        {isFullFy ? (
                                                            <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr2bRow.nilRated.toLocaleString('en-IN')}</td>
                                                        ) : (
                                                            <td className="p-2 text-right">
                                                                <input
                                                                    type="number"
                                                                    value={gstr2bRow.nilRated === 0 ? '' : gstr2bRow.nilRated}
                                                                    placeholder="0"
                                                                    onChange={(e) => handleUpdatePurchaseMatrixCell(safeMonthIdx, 'gstr2b', 'nilRated', e.target.value)}
                                                                    disabled={!isJuniorAllowedToEdit}
                                                                    className="w-full max-w-[100px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:bg-slate-50"
                                                                />
                                                            </td>
                                                        )}
                                                        <td className="p-3 text-right font-mono font-bold text-slate-900 bg-indigo-50/40">
                                                            ₹{gstr2bRow.totalTax.toLocaleString('en-IN')}
                                                        </td>
                                                    </tr>
                                                )}

                                                {/* Row 3: As Per GSTR-3B (ITC Availed) */}
                                                {(purchaseMatrixViewMode === 'all' || purchaseMatrixViewMode === 'books_3b' || purchaseMatrixViewMode === 'drc01c') && (
                                                    <tr className="hover:bg-purple-50/20 transition divide-x divide-slate-100">
                                                        <td className="p-3 font-bold text-purple-950 bg-purple-50/30">
                                                            <div className="flex items-center gap-2">
                                                                <span className="w-2.5 h-2.5 rounded-full bg-purple-600 shrink-0" />
                                                                <span className="font-bold">4. As Per GSTR-3B (ITC Availed)</span>
                                                            </div>
                                                        </td>
                                                        {isFullFy ? (
                                                            <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr3bRow.cgst.toLocaleString('en-IN')}</td>
                                                        ) : (
                                                            <td className="p-2 text-right">
                                                                <input
                                                                    type="number"
                                                                    value={gstr3bRow.cgst === 0 ? '' : gstr3bRow.cgst}
                                                                    placeholder="0"
                                                                    onChange={(e) => handleUpdatePurchaseMatrixCell(safeMonthIdx, 'gstr3b', 'cgst', e.target.value)}
                                                                    disabled={!isJuniorAllowedToEdit}
                                                                    className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500 disabled:bg-slate-50"
                                                                />
                                                            </td>
                                                        )}
                                                        {isFullFy ? (
                                                            <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr3bRow.sgst.toLocaleString('en-IN')}</td>
                                                        ) : (
                                                            <td className="p-2 text-right">
                                                                <input
                                                                    type="number"
                                                                    value={gstr3bRow.sgst === 0 ? '' : gstr3bRow.sgst}
                                                                    placeholder="0"
                                                                    onChange={(e) => handleUpdatePurchaseMatrixCell(safeMonthIdx, 'gstr3b', 'sgst', e.target.value)}
                                                                    disabled={!isJuniorAllowedToEdit}
                                                                    className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500 disabled:bg-slate-50"
                                                                />
                                                            </td>
                                                        )}
                                                        {isFullFy ? (
                                                            <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr3bRow.igst.toLocaleString('en-IN')}</td>
                                                        ) : (
                                                            <td className="p-2 text-right">
                                                                <input
                                                                    type="number"
                                                                    value={gstr3bRow.igst === 0 ? '' : gstr3bRow.igst}
                                                                    placeholder="0"
                                                                    onChange={(e) => handleUpdatePurchaseMatrixCell(safeMonthIdx, 'gstr3b', 'igst', e.target.value)}
                                                                    disabled={!isJuniorAllowedToEdit}
                                                                    className="w-full max-w-[115px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500 disabled:bg-slate-50"
                                                                />
                                                            </td>
                                                        )}
                                                        {isFullFy ? (
                                                            <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr3bRow.cess.toLocaleString('en-IN')}</td>
                                                        ) : (
                                                            <td className="p-2 text-right">
                                                                <input
                                                                    type="number"
                                                                    value={gstr3bRow.cess === 0 ? '' : gstr3bRow.cess}
                                                                    placeholder="0"
                                                                    onChange={(e) => handleUpdatePurchaseMatrixCell(safeMonthIdx, 'gstr3b', 'cess', e.target.value)}
                                                                    disabled={!isJuniorAllowedToEdit}
                                                                    className="w-full max-w-[100px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500 disabled:bg-slate-50"
                                                                />
                                                            </td>
                                                        )}
                                                        {isFullFy ? (
                                                            <td className="p-3 text-right font-mono font-bold text-slate-800">₹{gstr3bRow.nilRated.toLocaleString('en-IN')}</td>
                                                        ) : (
                                                            <td className="p-2 text-right">
                                                                <input
                                                                    type="number"
                                                                    value={gstr3bRow.nilRated === 0 ? '' : gstr3bRow.nilRated}
                                                                    placeholder="0"
                                                                    onChange={(e) => handleUpdatePurchaseMatrixCell(safeMonthIdx, 'gstr3b', 'nilRated', e.target.value)}
                                                                    disabled={!isJuniorAllowedToEdit}
                                                                    className="w-full max-w-[100px] px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500 disabled:bg-slate-50"
                                                                />
                                                            </td>
                                                        )}
                                                        <td className="p-3 text-right font-mono font-bold text-slate-900 bg-purple-50/40">
                                                            ₹{gstr3bRow.totalTax.toLocaleString('en-IN')}
                                                        </td>
                                                    </tr>
                                                )}

                                                {/* Row 4: Diff Books vs GSTR-2B */}
                                                {(purchaseMatrixViewMode === 'all' || purchaseMatrixViewMode === 'books_2b') && (
                                                    <tr className="bg-amber-50/20 hover:bg-amber-50/40 transition font-bold divide-x divide-slate-100 border-t-2 border-slate-200">
                                                        <td className="p-3 text-amber-950 bg-amber-50/40">
                                                            <div className="flex items-center gap-2">
                                                                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" />
                                                                <span className="font-bold">3. Comparison: Books vs GSTR-2B (Books - 2B)</span>
                                                            </div>
                                                        </td>
                                                        {renderDiffCell(diff2b.cgst)}
                                                        {renderDiffCell(diff2b.sgst)}
                                                        {renderDiffCell(diff2b.igst)}
                                                        {renderDiffCell(diff2b.cess)}
                                                        {renderDiffCell(diff2b.nilRated)}
                                                        {renderDiffCell(diff2b.totalTax)}
                                                    </tr>
                                                )}

                                                {/* Row 5: Diff Books vs GSTR-3B */}
                                                {(purchaseMatrixViewMode === 'all' || purchaseMatrixViewMode === 'books_3b') && (
                                                    <tr className="bg-rose-50/20 hover:bg-rose-50/40 transition font-bold divide-x divide-slate-100">
                                                        <td className="p-3 text-rose-950 bg-rose-50/40">
                                                            <div className="flex items-center gap-2">
                                                                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0" />
                                                                <span className="font-bold">5. Comparison: Books vs GSTR-3B (Books - 3B)</span>
                                                            </div>
                                                        </td>
                                                        {renderDiffCell(diff3b.cgst)}
                                                        {renderDiffCell(diff3b.sgst)}
                                                        {renderDiffCell(diff3b.igst)}
                                                        {renderDiffCell(diff3b.cess)}
                                                        {renderDiffCell(diff3b.nilRated)}
                                                        {renderDiffCell(diff3b.totalTax)}
                                                    </tr>
                                                )}

                                                {/* Row 6: Rule 88D / DRC-01C Diff: GSTR-3B vs GSTR-2B */}
                                                {(purchaseMatrixViewMode === 'all' || purchaseMatrixViewMode === 'drc01c') && (
                                                    <tr className="bg-red-50/30 hover:bg-red-50/50 transition font-bold divide-x divide-slate-100 border-b">
                                                        <td className="p-3 text-red-950 bg-red-50/50">
                                                            <div className="flex items-center gap-2">
                                                                <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                                                                <span className="font-bold">Rule 88D / DRC-01C Diff: GSTR-3B vs GSTR-2B (3B - 2B)</span>
                                                            </div>
                                                        </td>
                                                        {renderDiffCell(diffDrc.cgst)}
                                                        {renderDiffCell(diffDrc.sgst)}
                                                        {renderDiffCell(diffDrc.igst)}
                                                        {renderDiffCell(diffDrc.cess)}
                                                        {renderDiffCell(diffDrc.nilRated)}
                                                        {renderDiffCell(diffDrc.totalTax)}
                                                    </tr>
                                                )}
                                            </tbody>
                                        </table>
                                        {/* Inward Reconciliation Metadata & Field Markers: CGST | SGST | IGST | Cess | Nil/Exempt | Total ITC | Diff CGST | Diff SGST | Diff IGST | Diff Cess | Diff Nil | Diff Total */}
                                    </div>
                                    {/* Statutory Thresholds & Auditor Remarks */}
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                                        <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-3">
                                            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                                <ShieldCheck className="w-4 h-4 text-indigo-600" />
                                                <span>Statutory ITC Compliance Scrutiny</span>
                                            </h4>
                                            <div className="flex items-center justify-between text-xs py-1.5 border-b border-slate-200">
                                                <div>
                                                    <span className="font-semibold text-slate-800 block">Sec 16(4) Time-Barred Risk (Deadline Check)</span>
                                                    <span className="text-[11px] text-slate-500">Invoices filed past 30th November deadline of subsequent FY cannot be claimed</span>
                                                </div>
                                                <span className={`px-2.5 py-1 rounded-lg font-bold text-xs ${
                                                    (verification?.purchase?.sec16_4_RiskCount ?? 0) > 0
                                                        ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                                        : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                                }`}>
                                                    {(verification?.purchase?.sec16_4_RiskCount ?? 0) > 0
                                                        ? `${verification.purchase.sec16_4_RiskCount} Invoices at Risk`
                                                        : '0 Time-Barred'}
                                                </span>
                                            </div>
                                            <div className="flex items-center justify-between text-xs py-1.5">
                                                <div>
                                                    <span className="font-semibold text-slate-800 block">Sec 17(5) Blocked ITC (Ineligible Credit)</span>
                                                    <span className="text-[11px] text-slate-500">Mandatory reversal in GSTR-3B Table 4(B)(1) (Motor vehicles, works contracts, personal use)</span>
                                                </div>
                                                <span className="px-2.5 py-1 rounded-lg font-bold text-xs bg-slate-100 text-slate-800 border border-slate-200 font-mono">
                                                    ₹{(verification?.purchase?.sec17_5_BlockedItcAmount ?? 0).toLocaleString('en-IN')}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-2">
                                            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                                <FileText className="w-4 h-4 text-blue-600" />
                                                <span>Junior / Senior Auditor Inward ITC Remarks</span>
                                            </h4>
                                            <textarea
                                                rows={3}
                                                value={verification?.purchase?.remarks || ''}
                                                onChange={(e) => handleUpdatePurchaseRemarks(e.target.value)}
                                                disabled={!isJuniorAllowedToEdit}
                                                placeholder="Record notes on missing 2B supplier invoices, debit note timing, Rule 88D response, or ineligible credit..."
                                                className="w-full p-2.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 disabled:bg-slate-100 disabled:text-slate-500"
                                            />
                                            <span className="text-[11px] text-slate-500 block">
                                                Auto-saved with working sheet. Included in final Zero-Merge Excel audit package.
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            );
                        })()}
                    </div>
                )}

                        {/* 3.3 TDS Working View (Section-Wise Reconciliation & Statutory Discrepancy Matrix) */}
                        {verificationSubTab === 'journal' && (
                            <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-3.5 space-y-3">
                                {/* Top Header & Action Controls */}
                                <div className="flex items-center justify-between flex-wrap gap-2 pb-2.5 border-b border-slate-100">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="w-2 h-2 rounded-full bg-purple-600 inline-block" />
                                        <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                                            3.3 TDS Working &amp; Statutory Section Matrix
                                        </h3>
                                        <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-purple-50 text-purple-700 border border-purple-200">
                                            Books vs Actual vs 26Q/24Q
                                        </span>
                                    </div>

                                    <div className="flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => tdsFileInputRef.current?.click()}
                                            className={`px-2.5 py-1 rounded-lg font-bold text-[11px] flex items-center gap-1 transition cursor-pointer shadow-2xs ${
                                                verification?.journal?.excelAttachment
                                                    ? 'bg-purple-100 hover:bg-purple-200 text-purple-900 border border-purple-300'
                                                    : 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-200'
                                            }`}
                                            title={verification?.journal?.excelAttachment ? `Working attached: ${verification.journal.excelAttachment.fileName}` : 'Attach TDS working excel or computation sheet'}
                                        >
                                            <Paperclip className="w-3 h-3 text-purple-600" />
                                            <span>{verification?.journal?.excelAttachment ? 'Working Attached' : 'Attach Working'}</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleAddTdsSection('194C', 'Contractors / Transporters', 2)}
                                            className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-bold text-[11px] flex items-center gap-1 transition cursor-pointer shadow-2xs"
                                        >
                                            <Plus className="w-3 h-3" />
                                            <span>Add Row</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleResetTdsMatrix}
                                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] flex items-center gap-1 transition cursor-pointer border border-slate-200"
                                            title="Reset to standard default statutory sections"
                                        >
                                            <RotateCcw className="w-3 h-3" />
                                            <span>Reset</span>
                                        </button>
                                    </div>
                                </div>

                                {/* 5 Executive KPI Summary Cards - Ultra Compact */}
                                <div className="grid grid-cols-2 lg:grid-cols-5 gap-2 text-xs">
                                    {/* Card 1: Books TDS */}
                                    <div className="bg-slate-50/80 border border-slate-200/90 rounded-lg p-2 flex flex-col justify-between">
                                        <span className="text-slate-500 text-[10px] font-bold uppercase tracking-wider">Books TDS Deducted</span>
                                        <span className="text-sm font-bold font-mono text-slate-900 mt-0.5">
                                            ₹{tdsMatrixTotals.totalBooksTds.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                                        </span>
                                        <span className="text-[9.5px] text-slate-500">
                                            Taxable: ₹{tdsMatrixTotals.totalBooksTaxable.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                        </span>
                                    </div>

                                    {/* Card 2: Actual TDS Liable */}
                                    <div className="bg-purple-50/60 border border-purple-200/90 rounded-lg p-2 flex flex-col justify-between">
                                        <span className="text-purple-700 text-[10px] font-bold uppercase tracking-wider">Actual TDS Liable</span>
                                        <span className="text-sm font-bold font-mono text-purple-900 mt-0.5">
                                            ₹{tdsMatrixTotals.totalActualTds.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                                        </span>
                                        <span className="text-[9.5px] text-purple-600">
                                            Taxable: ₹{tdsMatrixTotals.totalActualTaxable.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                        </span>
                                    </div>

                                    {/* Card 3: Return TDS Paid */}
                                    <div className="bg-blue-50/60 border border-blue-200/90 rounded-lg p-2 flex flex-col justify-between">
                                        <span className="text-blue-700 text-[10px] font-bold uppercase tracking-wider">Return TDS Paid</span>
                                        <span className="text-sm font-bold font-mono text-blue-900 mt-0.5">
                                            ₹{tdsMatrixTotals.totalReturnTds.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                                        </span>
                                        <span className="text-[9.5px] text-blue-600">
                                            26Q / 24Q Deposited
                                        </span>
                                    </div>

                                    {/* Card 4: Booking Pending in Books */}
                                    <div className={`rounded-lg p-2 flex flex-col justify-between border ${
                                        tdsMatrixTotals.totalBookingPending > 0
                                            ? 'bg-amber-50/90 border-amber-300 text-amber-950 shadow-2xs'
                                            : 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
                                    }`}>
                                        <span className="text-[10px] font-bold uppercase tracking-wider flex items-center justify-between">
                                            <span>Booking Pending</span>
                                            {tdsMatrixTotals.totalBookingPending > 0 && (
                                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                                            )}
                                        </span>
                                        <span className="text-sm font-bold font-mono mt-0.5">
                                            ₹{tdsMatrixTotals.totalBookingPending.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                                        </span>
                                        <span className="text-[9.5px] opacity-80">
                                            {tdsMatrixTotals.totalBookingPending > 0 ? `${tdsMatrixTotals.bookingPendingCount} Sec Unbooked Base` : 'Expenses Fully Booked'}
                                        </span>
                                    </div>

                                    {/* Card 5: Net TDS Payable / Short Deduction */}
                                    <div className={`rounded-lg p-2 flex flex-col justify-between border ${
                                        tdsMatrixTotals.totalTdsPayable > 0
                                            ? 'bg-rose-50/90 border-rose-300 text-rose-950 shadow-2xs'
                                            : 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
                                    }`}>
                                        <span className="text-[10px] font-bold uppercase tracking-wider flex items-center justify-between">
                                            <span>TDS Payable</span>
                                            {tdsMatrixTotals.totalTdsPayable > 0 && (
                                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                                            )}
                                        </span>
                                        <span className="text-sm font-bold font-mono mt-0.5">
                                            ₹{tdsMatrixTotals.totalTdsPayable.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                                        </span>
                                        <span className="text-[9.5px] opacity-80">
                                            {tdsMatrixTotals.totalTdsPayable > 0 ? `${tdsMatrixTotals.payableCount} Sec Under-Deposited` : 'Zero TDS Due'}
                                        </span>
                                    </div>
                                </div>

                                {/* Section 40(a)(ia) / 201(1A) Alert Banner - Slim Strip */}
                                {tdsMatrixTotals.totalTdsPayable > 0 && (
                                    <div className="bg-rose-50/90 border border-rose-200 rounded-lg p-2 flex items-center justify-between gap-2 text-xs">
                                        <div className="flex items-center gap-2">
                                            <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                                            <span className="font-bold text-rose-900 text-xs">
                                                Sec 40(a)(ia) 30% Disallowance Exposure: ₹{tdsMatrixTotals.sec40aDisallowance.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                            </span>
                                            <span className="text-[11px] text-rose-700 hidden md:inline">
                                                (Tax Audit Clause 21(b) add-back if not deposited before Sec 139(1) due date)
                                            </span>
                                        </div>
                                        <span className="px-1.5 py-0.5 bg-rose-200/80 text-rose-800 text-[10px] font-bold rounded-sm shrink-0">
                                            + Sec 201(1A) Interest
                                        </span>
                                    </div>
                                )}

                                {/* Saved TDS reco -> section matrix */}
                                <div className="flex items-center justify-between flex-wrap gap-2 text-[11px] bg-purple-50/50 p-2.5 rounded-lg border border-purple-100">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <label htmlFor="tds-reco-run" className="font-semibold text-slate-700">Saved TDS reco:</label>
                                        <select
                                            id="tds-reco-run"
                                            value={selectedTdsRunId}
                                            onChange={e => setSelectedTdsRunId(e.target.value)}
                                            disabled={tdsRecoRuns.length === 0}
                                            className="px-2 py-1 rounded-md border border-slate-300 bg-white text-slate-800 font-medium disabled:opacity-50 max-w-[360px]"
                                        >
                                            {tdsRecoRuns.length === 0 && <option value="">No saved TDS reco for this FY</option>}
                                            {tdsRecoRuns.map((r: any, i: number) => (
                                                <option key={r.id} value={r.id}>
                                                    {r.companyName || 'Company'} · {r.createdTime ? new Date(r.createdTime).toLocaleString('en-IN') : r.name}{i === 0 ? ' (latest)' : ''}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    <div className="flex items-center gap-3 flex-wrap">
                                        <label className="flex items-center gap-1.5 text-slate-700 font-semibold cursor-pointer">
                                            <input type="checkbox" checked={tdsRecoOverwrite} onChange={e => setTdsRecoOverwrite(e.target.checked)} className="accent-purple-600" />
                                            <span>Overwrite existing values</span>
                                        </label>
                                        <button
                                            type="button"
                                            onClick={handleLoadTdsReco}
                                            disabled={!selectedTdsRunId || isLoadingTdsReco}
                                            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-purple-600 hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold transition cursor-pointer shadow-xs"
                                        >
                                            <Download className="w-3.5 h-3.5" />
                                            <span>{isLoadingTdsReco ? 'Loading...' : 'Load from saved TDS reco'}</span>
                                        </button>
                                    </div>
                                    {tdsRecoSource && (
                                        <p className="w-full text-[10px] text-slate-500">
                                            Source: {tdsRecoSource}. Books = TDS deducted in books; Actual = TDS as per rate; Return = Form 26Q. Click Save to keep it.
                                        </p>
                                    )}
                                </div>

                                {/* Filter Navigation Pills & Quick Add */}
                                <div className="flex items-center justify-between flex-wrap gap-1.5 py-0.5">
                                    <div className="flex items-center gap-1">
                                        <span className="text-[11px] font-bold text-slate-500 mr-1 flex items-center gap-1">
                                            <Filter className="w-3 h-3 text-slate-500" />
                                            Filter:
                                        </span>
                                        {[
                                            { id: 'all', label: 'All', count: tdsSectionMatrixData.length },
                                            { id: 'payable', label: 'Payable', count: tdsMatrixTotals.payableCount },
                                            { id: 'pending_booking', label: 'Unbooked', count: tdsMatrixTotals.bookingPendingCount },
                                            { id: 'matched', label: 'Matched', count: tdsMatrixTotals.matchedCount }
                                        ].map(p => {
                                            const isActive = tdsMatrixFilter === p.id;
                                            return (
                                                <button
                                                    key={p.id}
                                                    type="button"
                                                    onClick={() => setTdsMatrixFilter(p.id as any)}
                                                    className={`px-2 py-0.5 rounded text-[11px] font-bold transition flex items-center gap-1 cursor-pointer border ${
                                                        isActive
                                                            ? 'bg-purple-600 text-white border-purple-600 shadow-2xs'
                                                            : 'bg-white text-slate-600 hover:bg-slate-50 border-slate-200'
                                                    }`}
                                                >
                                                    <span>{p.label}</span>
                                                    <span className={`px-1 py-0.1 rounded-full text-[9.5px] font-mono ${
                                                        isActive ? 'bg-purple-800 text-purple-100' : 'bg-slate-100 text-slate-600'
                                                    }`}>
                                                        {p.count}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>

                                    {/* Quick Presets for Adding Specific Sections */}
                                    <div className="flex items-center gap-1">
                                        <span className="text-[10px] text-slate-500 font-semibold">Quick Add:</span>
                                        {[
                                            { sec: '194C', nat: 'Contractors & Transporters', rate: 2 },
                                            { sec: '194J', nat: 'Professional & Tech Fees', rate: 10 },
                                            { sec: '194I', nat: 'Rent (Land/Bldg/Mach)', rate: 10 },
                                            { sec: '194H', nat: 'Commission & Brokerage', rate: 2 },
                                            { sec: '194Q', nat: 'Purchase of Goods > 50L', rate: 0.1 },
                                            { sec: '194A', nat: 'Interest on Loans', rate: 10 },
                                            { sec: '194R', nat: 'Perquisites & Benefits', rate: 10 }
                                        ].map(item => (
                                            <button
                                                key={item.sec}
                                                type="button"
                                                onClick={() => handleAddTdsSection(item.sec, item.nat, item.rate)}
                                                className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-slate-100 hover:bg-purple-50 hover:text-purple-700 hover:border-purple-300 border border-slate-200 text-slate-600 transition cursor-pointer"
                                                title={`Add ${item.sec} (${item.nat})`}
                                            >
                                                +{item.sec}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* High-Density, Space-Efficient Matrix Table */}
                                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-2xs">
                                    <table className="w-full text-[11px] text-left border-collapse">
                                        <thead>
                                            {/* Header Group Row */}
                                            <tr className="bg-slate-100 text-slate-700 font-bold text-[10px] border-b border-slate-200 text-center uppercase tracking-wider">
                                                <th colSpan={3} className="py-1 px-1.5 border-r border-slate-200 bg-slate-100/90 text-left">
                                                    1. Statutory Section &amp; Nature
                                                </th>
                                                <th colSpan={2} className="py-1 px-1.5 border-r border-slate-200 bg-slate-200/60 text-slate-800">
                                                    2. As Per Books (Tally Accounts)
                                                </th>
                                                <th colSpan={2} className="py-1 px-1.5 border-r border-slate-200 bg-purple-100/60 text-purple-900">
                                                    3. Actual / Liable (Audit Scrutiny)
                                                </th>
                                                <th colSpan={2} className="py-1 px-1.5 border-r border-slate-200 bg-blue-100/60 text-blue-900">
                                                    4. As Per Return (26Q / 24Q)
                                                </th>
                                                <th colSpan={3} className="py-1 px-1.5 border-r border-slate-200 bg-amber-100/50 text-amber-950">
                                                    5. Audit Reconciliations &amp; Variances
                                                </th>
                                                <th className="py-1 px-1 bg-slate-100/90 text-center w-6">
                                                    Act
                                                </th>
                                            </tr>
                                            {/* Sub-Header Column Titles */}
                                            <tr className="bg-slate-50 text-slate-600 font-bold text-[10px] uppercase border-b border-slate-200">
                                                <th className="py-1 px-1.5 w-14">Section</th>
                                                <th className="py-1 px-1.5 min-w-full sm:w-[130px]">Nature of Payment</th>
                                                <th className="py-1 px-1 w-11 text-right border-r border-slate-200">Rate%</th>

                                                <th className="py-1 px-1.5 min-w-[85px] text-right bg-slate-100/40">Taxable (₹)</th>
                                                <th className="py-1 px-1.5 min-w-[75px] text-right border-r border-slate-200 bg-slate-100/40">TDS (₹)</th>

                                                <th className="py-1 px-1.5 min-w-[85px] text-right bg-purple-50/40 text-purple-950">Actual Taxable (₹)</th>
                                                <th className="py-1 px-1.5 min-w-[75px] text-right border-r border-slate-200 bg-purple-50/40 text-purple-950">Actual TDS (₹)</th>

                                                <th className="py-1 px-1.5 min-w-[85px] text-right bg-blue-50/40 text-blue-950">Return Taxable (₹)</th>
                                                <th className="py-1 px-1.5 min-w-[75px] text-right border-r border-slate-200 bg-blue-50/40 text-blue-950">Return TDS (₹)</th>

                                                <th className="py-1 px-1.5 min-w-[85px] text-right bg-amber-50/50 text-amber-900 font-bold">Unbooked (₹)</th>
                                                <th className="py-1 px-1.5 min-w-[85px] text-right bg-rose-50/50 text-rose-900 font-bold">Payable (₹)</th>
                                                <th className="py-1 px-1.5 min-w-[150px] border-r border-slate-200">Status &amp; Notes</th>
                                                <th className="py-1 px-1 w-6 text-center"></th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {filteredTdsRows.map(row => {
                                                const bookingPending = Math.max(0, Number(row.actualTaxable || 0) - Number(row.booksTaxable || 0));
                                                const tdsPayable = Math.max(0, Number(row.actualTds || 0) - Number(row.returnTds || 0));
                                                const challanPending = Math.max(0, Number(row.booksTds || 0) - Number(row.returnTds || 0));
                                                const isMatched = bookingPending === 0 && tdsPayable === 0 && challanPending === 0;

                                                return (
                                                    <tr key={row.id} className="hover:bg-purple-50/20 transition-colors group">
                                                        {/* Section Code */}
                                                        <td className="py-0.5 px-1">
                                                            <input
                                                                type="text"
                                                                disabled={!isJuniorAllowedToEdit}
                                                                value={row.section}
                                                                onChange={e => handleUpdateTdsSectionRow(row.id, 'section', e.target.value)}
                                                                className="w-full font-mono font-bold text-purple-950 bg-purple-50/60 border border-purple-200 rounded px-1 py-0.5 text-[11px] focus:ring-1 focus:ring-purple-400 focus:outline-hidden"
                                                            />
                                                        </td>

                                                        {/* Nature of Payment */}
                                                        <td className="py-0.5 px-1">
                                                            <input
                                                                type="text"
                                                                disabled={!isJuniorAllowedToEdit}
                                                                value={row.natureOfPayment}
                                                                onChange={e => handleUpdateTdsSectionRow(row.id, 'natureOfPayment', e.target.value)}
                                                                className="w-full text-slate-800 bg-transparent border border-transparent hover:border-slate-200 focus:border-purple-400 focus:bg-white rounded px-1 py-0.5 text-[11px] focus:outline-hidden"
                                                            />
                                                        </td>

                                                        {/* Rate % */}
                                                        <td className="py-0.5 px-0.5 text-right border-r border-slate-200">
                                                            <input
                                                                type="number"
                                                                step="0.01"
                                                                disabled={!isJuniorAllowedToEdit}
                                                                value={row.rate || 0}
                                                                onChange={e => handleUpdateTdsSectionRow(row.id, 'rate', e.target.value)}
                                                                className="w-10 text-right font-mono text-slate-800 bg-transparent border border-transparent hover:border-slate-200 focus:border-purple-400 focus:bg-white rounded px-0.5 py-0.5 text-[11px] focus:outline-hidden [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                            />
                                                        </td>

                                                        {/* Books Taxable */}
                                                        <td className="py-0.5 px-1 text-right bg-slate-50/40 font-mono">
                                                            <input
                                                                type="number"
                                                                disabled={!isJuniorAllowedToEdit}
                                                                value={row.booksTaxable || 0}
                                                                onChange={e => handleUpdateTdsSectionRow(row.id, 'booksTaxable', e.target.value)}
                                                                className="w-full text-right font-mono text-slate-900 bg-transparent border border-transparent hover:border-slate-200 focus:border-purple-400 focus:bg-white rounded px-1 py-0.5 text-[11px] focus:outline-hidden [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                            />
                                                        </td>

                                                        {/* Books TDS */}
                                                        <td className="py-0.5 px-1 text-right border-r border-slate-200 bg-slate-50/40 font-mono">
                                                            <input
                                                                type="number"
                                                                disabled={!isJuniorAllowedToEdit}
                                                                value={row.booksTds || 0}
                                                                onChange={e => handleUpdateTdsSectionRow(row.id, 'booksTds', e.target.value)}
                                                                className="w-full text-right font-mono text-slate-900 bg-transparent border border-transparent hover:border-slate-200 focus:border-purple-400 focus:bg-white rounded px-1 py-0.5 text-[11px] focus:outline-hidden [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                            />
                                                        </td>

                                                        {/* Actual Taxable */}
                                                        <td className="py-0.5 px-1 text-right bg-purple-50/20 font-mono">
                                                            <input
                                                                type="number"
                                                                disabled={!isJuniorAllowedToEdit}
                                                                value={row.actualTaxable || 0}
                                                                onChange={e => handleUpdateTdsSectionRow(row.id, 'actualTaxable', e.target.value)}
                                                                className="w-full text-right font-mono text-purple-950 font-semibold bg-transparent border border-transparent hover:border-purple-200 focus:border-purple-500 focus:bg-white rounded px-1 py-0.5 text-[11px] focus:outline-hidden [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                            />
                                                        </td>

                                                        {/* Actual TDS */}
                                                        <td className="py-0.5 px-1 text-right border-r border-slate-200 bg-purple-50/20 font-mono">
                                                            <input
                                                                type="number"
                                                                disabled={!isJuniorAllowedToEdit}
                                                                value={row.actualTds || 0}
                                                                onChange={e => handleUpdateTdsSectionRow(row.id, 'actualTds', e.target.value)}
                                                                className="w-full text-right font-mono text-purple-950 font-semibold bg-transparent border border-transparent hover:border-purple-200 focus:border-purple-500 focus:bg-white rounded px-1 py-0.5 text-[11px] focus:outline-hidden [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                            />
                                                        </td>

                                                        {/* Return Taxable */}
                                                        <td className="py-0.5 px-1 text-right bg-blue-50/20 font-mono">
                                                            <input
                                                                type="number"
                                                                disabled={!isJuniorAllowedToEdit}
                                                                value={row.returnTaxable || 0}
                                                                onChange={e => handleUpdateTdsSectionRow(row.id, 'returnTaxable', e.target.value)}
                                                                className="w-full text-right font-mono text-blue-950 bg-transparent border border-transparent hover:border-blue-200 focus:border-blue-500 focus:bg-white rounded px-1 py-0.5 text-[11px] focus:outline-hidden [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                            />
                                                        </td>

                                                        {/* Return TDS */}
                                                        <td className="py-0.5 px-1 text-right border-r border-slate-200 bg-blue-50/20 font-mono">
                                                            <input
                                                                type="number"
                                                                disabled={!isJuniorAllowedToEdit}
                                                                value={row.returnTds || 0}
                                                                onChange={e => handleUpdateTdsSectionRow(row.id, 'returnTds', e.target.value)}
                                                                className="w-full text-right font-mono text-blue-950 bg-transparent border border-transparent hover:border-blue-200 focus:border-blue-500 focus:bg-white rounded px-1 py-0.5 text-[11px] focus:outline-hidden [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                            />
                                                        </td>

                                                        {/* Booking Pending in Books */}
                                                        <td className="py-0.5 px-1.5 text-right bg-amber-50/30 font-mono">
                                                            {bookingPending > 0 ? (
                                                                <div className="flex items-center justify-end gap-1 text-amber-900 font-bold">
                                                                    <span>₹{bookingPending.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
                                                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                                                                </div>
                                                            ) : (
                                                                <span className="text-slate-500 font-normal">₹0</span>
                                                            )}
                                                        </td>

                                                        {/* TDS Payable */}
                                                        <td className="py-0.5 px-1.5 text-right bg-rose-50/30 font-mono">
                                                            {tdsPayable > 0 ? (
                                                                <div className="flex items-center justify-end gap-1 text-rose-700 font-bold">
                                                                    <span>₹{tdsPayable.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
                                                                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                                                                </div>
                                                            ) : (
                                                                <span className="text-emerald-700 font-medium">₹0</span>
                                                            )}
                                                        </td>

                                                        {/* Status & Remarks */}
                                                        <td className="py-0.5 px-1 border-r border-slate-200">
                                                            <div className="flex items-center gap-1">
                                                                {isMatched && (
                                                                    <span className="px-1 py-0.2 rounded text-[9.5px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center shrink-0">
                                                                        Matched
                                                                    </span>
                                                                )}
                                                                {tdsPayable > 0 && (
                                                                    <span className="px-1 py-0.2 rounded text-[9.5px] font-bold bg-rose-50 text-rose-700 border border-rose-200 inline-flex items-center shrink-0">
                                                                        Payable
                                                                    </span>
                                                                )}
                                                                {bookingPending > 0 && (
                                                                    <span className="px-1 py-0.2 rounded text-[9.5px] font-bold bg-amber-50 text-amber-800 border border-amber-200 inline-flex items-center shrink-0">
                                                                        Unbooked
                                                                    </span>
                                                                )}
                                                                {challanPending > 0 && (
                                                                    <span className="px-1 py-0.2 rounded text-[9.5px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 inline-flex items-center shrink-0">
                                                                        Challan
                                                                    </span>
                                                                )}
                                                                <input
                                                                    type="text"
                                                                    disabled={!isJuniorAllowedToEdit}
                                                                    placeholder="Auditor note..."
                                                                    value={row.remarks || ''}
                                                                    onChange={e => handleUpdateTdsSectionRow(row.id, 'remarks', e.target.value)}
                                                                    className="w-full text-[10.5px] text-slate-700 placeholder:text-slate-300 bg-transparent border border-transparent hover:border-slate-200 focus:border-purple-400 focus:bg-white rounded px-1 py-0.5 focus:outline-hidden"
                                                                />
                                                                {tdsRowWarnings(row).map((w, wi) => (
                                                                    <p key={wi} className="text-[10px] text-amber-700 mt-0.5">⚠ {w}</p>
                                                                ))}
                                                            </div>
                                                        </td>

                                                        {/* Action: Delete */}
                                                        <td className="py-0.5 px-1 text-center">
                                                            {isJuniorAllowedToEdit && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleDeleteTdsSection(row.id)}
                                                                    className="p-0.5 rounded text-slate-700 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                                                    title="Delete row"
                                                                >
                                                                    <Trash2 className="w-3 h-3" />
                                                                </button>
                                                            )}
                                                        </td>
                                                    </tr>
                                                );
                                            })}

                                            {filteredTdsRows.length === 0 && (
                                                <tr>
                                                    <td colSpan={13} className="py-4 text-center text-slate-500 text-xs">
                                                        No TDS sections match the selected filter.
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>

                                        {/* Full Grand Total Row */}
                                        <tfoot>
                                            <tr className="bg-slate-50 text-slate-900 font-bold text-[11px] border-t-2 border-slate-900">
                                                <td className="py-1.5 px-1.5 uppercase tracking-wider font-mono">
                                                    TOTAL
                                                </td>
                                                <td className="py-1.5 px-1.5 text-slate-700">
                                                    {tdsSectionMatrixData.length} Sections
                                                </td>
                                                <td className="py-1.5 px-1 text-right border-r border-slate-700 text-slate-500">
                                                    -
                                                </td>

                                                {/* Books Totals */}
                                                <td className="py-1.5 px-1.5 text-right font-mono bg-slate-800/80">
                                                    ₹{tdsMatrixTotals.totalBooksTaxable.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                                </td>
                                                <td className="py-1.5 px-1.5 text-right font-mono border-r border-slate-700 bg-slate-800/80 text-amber-300">
                                                    ₹{tdsMatrixTotals.totalBooksTds.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                                </td>

                                                {/* Actual Totals */}
                                                <td className="py-1.5 px-1.5 text-right font-mono bg-purple-950/70 text-purple-200">
                                                    ₹{tdsMatrixTotals.totalActualTaxable.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                                </td>
                                                <td className="py-1.5 px-1.5 text-right font-mono border-r border-slate-700 bg-purple-950/70 text-purple-300 font-bold">
                                                    ₹{tdsMatrixTotals.totalActualTds.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                                </td>

                                                {/* Return Totals */}
                                                <td className="py-1.5 px-1.5 text-right font-mono bg-blue-950/70 text-blue-200">
                                                    ₹{tdsMatrixTotals.totalReturnTaxable.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                                </td>
                                                <td className="py-1.5 px-1.5 text-right font-mono border-r border-slate-700 bg-blue-950/70 text-blue-300 font-bold">
                                                    ₹{tdsMatrixTotals.totalReturnTds.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                                </td>

                                                {/* Booking Pending Total */}
                                                <td className="py-1.5 px-1.5 text-right font-mono bg-amber-950/80 text-amber-300 font-bold text-xs">
                                                    ₹{tdsMatrixTotals.totalBookingPending.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                                </td>

                                                {/* TDS Payable Total */}
                                                <td className="py-1.5 px-1.5 text-right font-mono bg-rose-950/80 text-rose-300 font-bold text-xs">
                                                    ₹{tdsMatrixTotals.totalTdsPayable.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                                </td>

                                                {/* Overall Badge */}
                                                <td className="py-1.5 px-1.5 border-r border-slate-700">
                                                    <span className={`px-1.5 py-0.2 rounded text-[9.5px] font-bold uppercase ${
                                                        tdsMatrixTotals.totalTdsPayable > 0
                                                            ? 'bg-rose-900 text-rose-200 border border-rose-700'
                                                            : 'bg-emerald-900 text-emerald-200 border border-emerald-700'
                                                    }`}>
                                                        {tdsMatrixTotals.totalTdsPayable > 0 ? `₹${tdsMatrixTotals.totalTdsPayable.toLocaleString('en-IN')} Due` : 'Deposited'}
                                                    </span>
                                                </td>
                                                <td className="py-1.5 px-1 text-center text-slate-500"></td>
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>

                                {/* Auxiliary Statutory Scrutiny Cards (Transporter 194C & 194Q High Volume) - Compact */}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs pt-1">
                                    <div className="bg-slate-50/80 border border-slate-200 rounded-lg p-2 flex items-center justify-between">
                                        <div>
                                            <span className="text-slate-600 font-bold uppercase text-[10px] tracking-wider block">Transporter 194C(6) Missing PAN Scrutiny</span>
                                            <p className="text-[10px] text-slate-500">Without valid PAN subject to 20% TDS u/s 206AA.</p>
                                        </div>
                                        <span className="text-xs font-bold font-mono text-rose-700 px-2 py-0.5 bg-white border border-rose-200 rounded-md shrink-0">
                                            {verification?.journal?.tds194C_MissingPanCount ?? 0} Vouchers (keyword scan)
                                        </span>
                                    </div>
                                    <div className="bg-slate-50/80 border border-slate-200 rounded-lg p-2 flex items-center justify-between">
                                        <div>
                                            <span className="text-slate-600 font-bold uppercase text-[10px] tracking-wider block">Section 194Q High Volume Purchase (&gt; ₹50L)</span>
                                            <p className="text-[10px] text-slate-500">Aggregate goods purchase &gt; ₹50L subject to 0.1% TDS.</p>
                                        </div>
                                        <span className="text-xs font-bold font-mono text-blue-700 px-2 py-0.5 bg-white border border-blue-200 rounded-md shrink-0">
                                            {verification?.journal?.tds194Q_HighVolumeCount ?? 0} Journals (keyword scan)
                                        </span>
                                    </div>
                                </div>

                                {/* ─── TDS Excel Working Paper Attachment (Audit Evidence) ─── */}
                                <input
                                    ref={tdsFileInputRef}
                                    type="file"
                                    accept=".xlsx,.xls,.csv"
                                    onChange={handleTdsFileUpload}
                                    className="hidden"
                                />
                                {verification?.journal?.excelAttachment ? (
                                    <div className="bg-purple-50/70 border border-purple-200/90 rounded-lg p-2.5 flex items-center justify-between flex-wrap gap-2 shadow-2xs">
                                        <div className="flex items-center gap-2.5">
                                            <div className="w-7 h-7 rounded-lg bg-purple-100 border border-purple-200 flex items-center justify-center shrink-0">
                                                <FileSpreadsheet className="w-4 h-4 text-purple-700" />
                                            </div>
                                            <div>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="text-xs font-bold text-slate-900 font-mono">
                                                        {verification.journal.excelAttachment.fileName}
                                                    </span>
                                                    <span className="px-1.5 py-0.2 rounded-full text-[9.5px] font-bold bg-purple-600 text-white uppercase tracking-wider">
                                                        TDS Working Attached
                                                    </span>
                                                </div>
                                                <div className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                                                    {verification.journal.excelAttachment.fileSize && (
                                                        <span>{(verification.journal.excelAttachment.fileSize / 1024).toFixed(1)} KB</span>
                                                    )}
                                                    {verification.journal.excelAttachment.uploadedAt && (
                                                        <span>· Attached on {verification.journal.excelAttachment.uploadedAt}</span>
                                                    )}
                                                    {verification.journal.excelAttachment.uploadedBy && (
                                                        <span>by {verification.journal.excelAttachment.uploadedBy}</span>
                                                    )}
                                                    {verification.journal.excelAttachment.filePath && (
                                                        <span className="font-mono text-slate-600">({verification.journal.excelAttachment.filePath})</span>
                                                    )}
                                                </div>
                                                {verification.journal.excelAttachment.sheetNames && verification.journal.excelAttachment.sheetNames.length > 0 && (
                                                    <div className="flex items-center gap-1 mt-1 flex-wrap">
                                                        <span className="text-[9.5px] font-semibold text-slate-500">Sheets ({verification.journal.excelAttachment.sheetNames.length}):</span>
                                                        {verification.journal.excelAttachment.sheetNames.map((sName, sIdx) => (
                                                            <span key={sIdx} className="px-1.5 py-0.2 bg-white border border-purple-200 rounded text-[9.5px] font-mono text-purple-800">
                                                                {sName}
                                                            </span>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-1.5">
                                            {verification.journal.excelAttachment.fileData && (
                                                <button
                                                    type="button"
                                                    onClick={handleDownloadTdsAttachment}
                                                    className="px-2.5 py-1 rounded-md bg-purple-600 hover:bg-purple-700 text-white font-bold text-[11px] flex items-center gap-1 transition cursor-pointer shadow-2xs"
                                                    title="Download attached TDS Excel file"
                                                >
                                                    <Download className="w-3 h-3" />
                                                    <span>Download</span>
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => tdsFileInputRef.current?.click()}
                                                className="px-2.5 py-1 rounded-md bg-white hover:bg-slate-50 text-slate-700 font-bold text-[11px] flex items-center gap-1 transition cursor-pointer border border-slate-200 shadow-2xs"
                                                title="Replace attached file"
                                            >
                                                <UploadCloud className="w-3 h-3 text-slate-500" />
                                                <span>Replace</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleRemoveTdsAttachment}
                                                className="p-1 rounded-md bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 transition cursor-pointer border border-slate-200"
                                                title="Remove attachment"
                                            >
                                                <Trash2 className="w-3 h-3" />
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="bg-slate-50/70 border border-dashed border-slate-300 rounded-lg p-2.5 flex items-center justify-between flex-wrap gap-2">
                                        <div className="flex items-center gap-2">
                                            <div className="w-7 h-7 rounded-md bg-purple-50 border border-purple-200 flex items-center justify-center shrink-0">
                                                <Paperclip className="w-3.5 h-3.5 text-purple-600" />
                                            </div>
                                            <div>
                                                <span className="text-[11px] font-bold text-slate-800 block">
                                                    Attach TDS Working Excel (Audit Evidence)
                                                </span>
                                                <span className="text-[10px] text-slate-500">
                                                    Upload Form 26Q / 24Q computation, TRACES 16A matching sheet, or challan working (.xlsx, .xls, .csv)
                                                </span>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <button
                                                type="button"
                                                onClick={() => tdsFileInputRef.current?.click()}
                                                className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-bold text-[11px] flex items-center gap-1 transition cursor-pointer shadow-2xs"
                                            >
                                                <UploadCloud className="w-3 h-3" />
                                                <span>Choose Excel File</span>
                                            </button>
                                            <div className="flex items-center gap-1">
                                                <input
                                                    type="text"
                                                    placeholder="or link file path (E:\TDS_Working.xlsx)..."
                                                    value={tdsLocalPathInput}
                                                    onChange={e => setTdsLocalPathInput(e.target.value)}
                                                    className="w-48 px-2 py-0.5 text-[10.5px] bg-white border border-slate-200 rounded-md focus:outline-hidden focus:border-purple-400"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={handleLinkTdsLocalPath}
                                                    className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[10.5px] border border-slate-200 transition cursor-pointer"
                                                >
                                                    Link Path
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* 3.4.3 TDS receivable: Tally books vs Form 26AS, party-wise */}
                        {isBankActive && bankPart === 'bank_26as' && (
                            <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 text-[13px]">
                                <TdsReceivablePanel
                                    recon={tdsRecon}
                                    onScanLedgers={handleScanTdsLedgers}
                                    isScanningLedgers={!!isScanningTdsLedgers}
                                    ledgerOptions={tdsLedgerOptions || []}
                                    onSelectLedger={handleSelectTdsLedger}
                                    isLoadingLedger={!!isSyncingTds}
                                    onUpload={handleUpload26AS}
                                    isUploading={!!isUploadingTds}
                                    isTallyOnline={!!isTallyOnline}
                                    locked={auditHeader.auditStatus === 'APPROVED' || auditHeader.auditStatus === 'RELEASED'}
                                />
                            </section>
                        )}

                        {/* 3.4 Bank Statements / Loans / Form 26AS: one clean card per part */}
                        {isBankActive && (
                            <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden text-[13px]">
                                {/* Header: what this part is, and its actions */}
                                <div className="px-5 py-4 flex flex-wrap items-start justify-between gap-3 border-b border-slate-100">
                                    <div className="min-w-0">
                                        <h3 className="text-base font-bold text-slate-900">
                                            {bankPart === 'bank_stmt' && '3.4.1 Bank accounts'}
                                            {bankPart === 'bank_loans' && '3.4.2 Loans and borrowings'}
                                            {bankPart === 'bank_26as' && '3.4.3 Form 26AS / AIS'}
                                        </h3>
                                        <p className="mt-0.5 text-xs text-slate-500 max-w-2xl leading-relaxed">
                                            {bankPart === 'bank_stmt' && 'Enter each bank and FD balance, from Tally or by hand. Then match it with the bank statement.'}
                                            {bankPart === 'bank_loans' && 'Enter each CC, OD and term loan. Check the interest against the loan schedule.'}
                                            {bankPart === 'bank_26as' && 'Compare the TDS credit in your books with the TDS credit in Form 26AS.'}
                                        </p>
                                    </div>

                                    {bankPart !== 'bank_26as' && (
                                        <div className="flex items-center gap-2 flex-wrap">
                                            {(bankPart === 'bank_stmt' || bankPart === 'bank_loans') && (
                                                <div className="flex items-center rounded-xl border border-slate-200 overflow-hidden bg-white">
                                                    <button
                                                        type="button"
                                                        onClick={handleConnectTally}
                                                        disabled={isPingingTally}
                                                        className={`px-3 py-1.5 text-xs font-semibold transition cursor-pointer disabled:opacity-50 ${isTallyOnline ? 'text-emerald-700 bg-emerald-50' : 'text-slate-700 hover:bg-slate-50'}`}
                                                    >
                                                        {isPingingTally ? 'Connecting…' : isTallyOnline ? '✓ Tally connected' : 'Connect Tally'}
                                                    </button>
                                                    <span className="w-px self-stretch bg-slate-200" aria-hidden="true" />
                                                    <button
                                                        type="button"
                                                        onClick={bankPart === 'bank_loans' ? handleSyncLoansFromTally : handleSyncBanksFromTally}
                                                        disabled={!isTallyOnline || (bankPart === 'bank_loans' ? isSyncingLoans : isSyncingBanks)}
                                                        title={isTallyOnline ? (bankPart === 'bank_loans' ? 'Read every ledger under Loans (Liability), including sub-groups' : 'Read Bank Accounts and their closing balances from Tally') : 'Connect Tally first'}
                                                        className="px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                                    >
                                                        {bankPart === 'bank_loans'
                                                            ? (isSyncingLoans ? 'Syncing…' : 'Sync loans from Tally')
                                                            : (isSyncingBanks ? 'Syncing…' : 'Sync from Tally')}
                                                    </button>
                                                </div>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => handleAddBankFacility(bankAddType)}
                                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition cursor-pointer"
                                            >
                                                <Plus className="w-3.5 h-3.5" />
                                                <span>Add row</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleResetBankFacilities}
                                                title="Reset to the standard template rows"
                                                className="px-2 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 transition cursor-pointer"
                                            >
                                                Reset
                                            </button>
                                        </div>
                                    )}
                                </div>

                                {/* Summary strip: three numbers only */}
                                {bankPart !== 'bank_26as' && (
                                    <div className="grid grid-cols-3 divide-x divide-slate-100 border-b border-slate-100">
                                        <div className="px-5 py-3">
                                            <div className="text-[11px] font-semibold text-slate-500">Accounts</div>
                                            <div className="text-lg font-bold font-mono text-slate-900 tabular-nums">{bankFacilitiesTotals.totalCount}</div>
                                        </div>
                                        <div className="px-5 py-3">
                                            <div className="text-[11px] font-semibold text-slate-500">Total balance</div>
                                            <div className={`text-lg font-bold font-mono tabular-nums ${bankFacilitiesTotals.totalBalance < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                                                ₹{bankFacilitiesTotals.totalBalance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </div>
                                        </div>
                                        <div className="px-5 py-3">
                                            <div className="text-[11px] font-semibold text-slate-500">Need review</div>
                                            <div className={`text-lg font-bold font-mono tabular-nums ${bankFacilitiesTotals.notMatchedCount > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                                                {bankFacilitiesTotals.notMatchedCount}
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* Table: one row per account */}
                                {bankPart !== 'bank_26as' && (
                                    bankPartFacilities.length === 0 ? (
                                        <div className="px-5 py-10 text-center">
                                            <p className="text-sm font-semibold text-slate-700">No accounts yet</p>
                                            <p className="mt-1 text-xs text-slate-500">
                                                {bankPart === 'bank_stmt' ? 'Connect Tally and sync, or add a row by hand.' : 'Add a row for each loan or limit.'}
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="overflow-x-auto">
                                            <table className="w-full min-w-[860px] text-left border-collapse">
                                                <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                                    <tr>
                                                        <th className="px-4 py-2.5 w-[20%]">Type</th>
                                                        <th className="px-4 py-2.5 w-[22%]">Account name</th>
                                                        <th className="px-4 py-2.5 w-[14%] text-right">Balance (₹)</th>
                                                        <th className="px-4 py-2.5 w-[16%]">Status</th>
                                                        <th className="px-4 py-2.5">Note</th>
                                                        <th className="px-2 py-2.5 w-10"><span className="sr-only">Delete</span></th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {groupedBankRows.map(grp => (
                                                        <React.Fragment key={grp.label}>
                                                            <tr className="bg-slate-50/80">
                                                                <td colSpan={6} className="px-4 py-2 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                                                                    <span>{grp.label}</span>
                                                                    <span className="ml-2 font-mono normal-case font-semibold text-slate-500">{grp.items.length} · ₹{grp.total.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                                                </td>
                                                            </tr>
                                                            {grp.items.map((item: any) => (
                                                        <tr key={item.id} className="hover:bg-slate-50/60 transition">
                                                            <td className="px-4 py-2.5 align-middle">
                                                                <select
                                                                    value={item.facilityType}
                                                                    onChange={e => handleUpdateBankFacility(item.id, 'facilityType', e.target.value as BankFacilityType)}
                                                                    aria-label="Account type"
                                                                    className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                                                >
                                                                    {BANK_FACILITY_TYPES.map(ft => (
                                                                        <option key={ft} value={ft}>{ft}</option>
                                                                    ))}
                                                                </select>
                                                            </td>
                                                            <td className="px-4 py-2.5 align-middle">
                                                                <input
                                                                    type="text"
                                                                    value={item.name}
                                                                    onChange={e => handleUpdateBankFacility(item.id, 'name', e.target.value)}
                                                                    aria-label="Account name"
                                                                    placeholder="e.g. HDFC current A/c"
                                                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                                                />
                                                            </td>
                                                            <td className="px-4 py-2.5 align-middle">
                                                                <input
                                                                    type="number"
                                                                    step="any"
                                                                    value={item.balance === 0 ? '' : item.balance}
                                                                    onChange={e => handleUpdateBankFacility(item.id, 'balance', e.target.value)}
                                                                    aria-label="Balance"
                                                                    placeholder="0.00"
                                                                    className={`w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-right font-mono tabular-nums text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 ${Number(item.balance || 0) < 0 ? 'text-rose-700' : 'text-slate-900'}`}
                                                                />
                                                                {item.facilityType === 'Bank Account' && (
                                                                    <label className="mt-1 flex items-center justify-end gap-1.5 text-[10px] font-medium text-slate-500">
                                                                        <span>Balance as on</span>
                                                                        <input
                                                                            type="date"
                                                                            value={item.balanceAsOn || ''}
                                                                            onChange={e => handleUpdateBankFacility(item.id, 'balanceAsOn', e.target.value)}
                                                                            aria-label="Balance as on date"
                                                                            className="px-1.5 py-0.5 rounded-md border border-slate-300 bg-white text-[11px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                                                        />
                                                                    </label>
                                                                )}
                                                            </td>
                                                            <td className="px-4 py-2.5 align-middle">
                                                                <select
                                                                    value={item.status}
                                                                    onChange={e => handleUpdateBankFacility(item.id, 'status', e.target.value as BankMatchStatus)}
                                                                    aria-label="Status"
                                                                    className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                                                                        item.status === 'Match' ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                                                        : item.status === 'Not Matched' ? 'bg-rose-50 border-rose-300 text-rose-800'
                                                                        : 'bg-amber-50 border-amber-300 text-amber-800'
                                                                    }`}
                                                                >
                                                                    <option value="Match">Matched</option>
                                                                    <option value="Not Matched">Not matched</option>
                                                                    <option value="Self Comment">Needs comment</option>
                                                                </select>
                                                            </td>
                                                            <td className="px-4 py-2.5 align-middle">
                                                                <div className="flex items-center gap-1.5">
                                                                    <input
                                                                        type="text"
                                                                        value={item.comment || ''}
                                                                        onChange={e => handleUpdateBankFacility(item.id, 'comment', e.target.value)}
                                                                        aria-label="Note"
                                                                        placeholder="Write a note, or pick a preset"
                                                                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                                                    />
                                                                    <select
                                                                        value=""
                                                                        onChange={e => { if (e.target.value) handleUpdateBankFacility(item.id, 'comment', e.target.value); }}
                                                                        aria-label="Preset notes"
                                                                        title="Pick a standard note"
                                                                        className="max-w-[9rem] px-2 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-600 text-xs cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                                                    >
                                                                        <option value="">Presets</option>
                                                                        {STANDARD_BANK_AUDIT_COMMENTS.map((comm, cIdx) => (
                                                                            <option key={cIdx} value={comm}>{comm}</option>
                                                                        ))}
                                                                    </select>
                                                                </div>
                                                            </td>
                                                            <td className="px-2 py-2.5 align-middle text-center">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleDeleteBankFacility(item.id)}
                                                                    aria-label="Delete row"
                                                                    title="Delete row"
                                                                    className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition cursor-pointer"
                                                                >
                                                                    <Trash2 className="w-3.5 h-3.5" />
                                                                </button>
                                                            </td>
                                                        </tr>
                                                    ))}
                                                        </React.Fragment>
                                                    ))}
                                                </tbody>
                                                <tfoot className="bg-slate-50 border-t border-slate-200">
                                                    <tr className="text-xs">
                                                        <td className="px-4 py-2.5 font-bold text-slate-800" colSpan={2}>Total ({bankFacilitiesTotals.totalCount})</td>
                                                        <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-slate-900">
                                                            ₹{bankFacilitiesTotals.totalBalance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                        </td>
                                                        <td className="px-4 py-2.5 text-slate-600" colSpan={3}>
                                                            {bankFacilitiesTotals.matchCount} matched · {bankFacilitiesTotals.notMatchedCount} not matched · {bankFacilitiesTotals.selfCommentCount} need comment
                                                        </td>
                                                    </tr>
                                                </tfoot>
                                            </table>
                                        </div>
                                    )
                                )}

                                {/* Quick add for this part's account types */}
                                {bankPart !== 'bank_26as' && (
                                    <div className="px-5 py-3 border-t border-slate-100 flex flex-wrap items-center gap-1.5 text-xs">
                                        <span className="mr-1 font-semibold text-slate-500">Add:</span>
                                        {BANK_PART_TYPES[bankPart].map(ft => (
                                            <button
                                                key={ft}
                                                type="button"
                                                onClick={() => handleAddBankFacility(ft)}
                                                className="px-2.5 py-1 rounded-full border border-slate-200 bg-white text-slate-700 font-semibold hover:border-indigo-300 hover:text-indigo-700 transition cursor-pointer"
                                            >
                                                {ft}
                                            </button>
                                        ))}
                                    </div>
                                )}

                                {/* Part-specific checks */}
                                <div className="px-5 py-4 border-t border-slate-100 bg-slate-50/60">
                                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-3">
                                        {bankPart === 'bank_stmt' && 'Checks'}
                                        {bankPart === 'bank_loans' && 'Loan checks'}
                                        {bankPart === 'bank_26as' && 'Tax checks'}
                                    </h4>
                                    {bankPart === 'bank_stmt' && (
                                        <div className="flex items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 px-4 py-3">
                                            <div>
                                                <div className="text-xs font-semibold text-slate-700">Stale cheques (older than 3 months)</div>
                                                <div className="text-[11px] text-slate-500">Reverse or re-issue these under the Companies Act.</div>
                                            </div>
                                            <div className="text-lg font-bold font-mono text-amber-700 tabular-nums">{verification?.bankLoans?.staleChequesCount ?? 0}</div>
                                        </div>
                                    )}
                                    {bankPart === 'bank_loans' && (
                                        <div className="flex items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 px-4 py-3">
                                            <div>
                                                <div className="text-xs font-semibold text-slate-700">Interest servicing</div>
                                                <div className="text-[11px] text-slate-500">Tested against the EMI or interest schedule.</div>
                                            </div>
                                            <div className="text-sm font-bold text-emerald-700">{verification?.bankLoans?.interestServicingCheck || 'Serviced Regularly'}</div>
                                        </div>
                                    )}
                                    {bankPart === 'bank_26as' && (
                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                            <label className="bg-white rounded-xl border border-slate-200 p-4 space-y-1.5">
                                                <span className="block text-[11px] font-semibold text-slate-500">TDS credit in books (₹)</span>
                                                <input
                                                    type="number"
                                                    step="any"
                                                    value={verification?.bankLoans?.form26AS_TdsCreditBooks ?? ''}
                                                    onChange={e => handleUpdate26AS('form26AS_TdsCreditBooks', e.target.value)}
                                                    placeholder="0.00"
                                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-right font-mono tabular-nums text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                                />
                                            </label>
                                            <label className="bg-white rounded-xl border border-slate-200 p-4 space-y-1.5">
                                                <span className="block text-[11px] font-semibold text-slate-500">TDS credit in Form 26AS / AIS (₹)</span>
                                                <input
                                                    type="number"
                                                    step="any"
                                                    value={verification?.bankLoans?.form26AS_TdsCreditPortal ?? ''}
                                                    onChange={e => handleUpdate26AS('form26AS_TdsCreditPortal', e.target.value)}
                                                    placeholder="0.00"
                                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-right font-mono tabular-nums text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                                />
                                            </label>
                                            <div className="bg-white rounded-xl border border-slate-200 p-4">
                                                <span className="block text-[11px] font-semibold text-slate-500">Difference</span>
                                                <span className={`block mt-1 text-lg font-bold font-mono tabular-nums ${(verification?.bankLoans?.form26AS_MismatchAmount ?? 0) > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                                                    ₹{(verification?.bankLoans?.form26AS_MismatchAmount ?? 0).toLocaleString('en-IN')}
                                                </span>
                                                <span className="block text-[11px] text-slate-500 mt-0.5">Should be zero, or explained in a note.</span>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </section>
                        )}

                        {/* 3.5 ROC Charges View */}
                        {verificationSubTab === 'roc' && (
                            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 space-y-6">
                                {/* Top Header & Action Controls */}
                                <div className="flex items-center justify-between flex-wrap gap-4 pb-4 border-b border-slate-100">
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 inline-block" />
                                            <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                                3.5 New Borrowings &amp; ROC Charge Creation / Satisfaction (CHG-1 / CHG-4)
                                            </h3>
                                        </div>
                                        <p className="text-xs text-slate-500 mt-0.5">
                                            Substantive loan-to-charge mapping under Section 77(1) of the Companies Act 2013 and Section 269SS of the Income Tax Act. Junior auditors can map each loan to verify whether charges have been created with the MCA.
                                        </p>
                                    </div>

                                    <div className="flex items-center gap-2 flex-wrap">
                                        <button
                                            type="button"
                                            onClick={() => handleAddRocLoan('Secured Term Loan')}
                                            className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                                        >
                                            <Plus className="w-3.5 h-3.5" />
                                            <span>Add Loan / Borrowing</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleResetRocLoans}
                                            className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center gap-1.5 transition cursor-pointer border border-slate-200"
                                            title="Reset to standard default borrowings"
                                        >
                                            <RotateCcw className="w-3.5 h-3.5" />
                                            <span>Reset Defaults</span>
                                        </button>
                                    </div>
                                </div>

                                {/* Summary Stat Chips */}
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-col">
                                        <span className="text-slate-500 text-[11px] font-semibold uppercase">Total Borrowings</span>
                                        <span className="text-base font-bold font-mono text-slate-900 mt-0.5">{rocLoansTotals.totalCount} Monitored</span>
                                    </div>
                                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-col">
                                        <span className="text-slate-500 text-[11px] font-semibold uppercase">Total Loan Sanctioned</span>
                                        <span className="text-base font-bold font-mono text-slate-900 mt-0.5">
                                            ₹{rocLoansTotals.totalSanctioned.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                        </span>
                                    </div>
                                    <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-3 flex flex-col">
                                        <span className="text-emerald-700 text-[11px] font-semibold uppercase flex items-center gap-1">
                                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                            <span>Charges Created</span>
                                        </span>
                                        <span className="text-base font-bold font-mono text-emerald-800 mt-0.5">
                                            {rocLoansTotals.createdCount} Registered (CHG-1)
                                        </span>
                                    </div>
                                    <div className={`rounded-xl p-3 flex flex-col border ${
                                        rocLoansTotals.overdueCount > 0 || rocLoansTotals.cashViolationCount > 0
                                            ? 'bg-rose-50 border-rose-200'
                                            : rocLoansTotals.pendingCount > 0
                                            ? 'bg-amber-50 border-amber-200'
                                            : 'bg-slate-50 border-slate-200'
                                    }`}>
                                        <span className={`text-[11px] font-semibold uppercase flex items-center gap-1 ${
                                            rocLoansTotals.overdueCount > 0 || rocLoansTotals.cashViolationCount > 0
                                                ? 'text-rose-700'
                                                : rocLoansTotals.pendingCount > 0
                                                ? 'text-amber-700'
                                                : 'text-slate-500'
                                        }`}>
                                            <AlertTriangle className={`w-3.5 h-3.5 ${
                                                rocLoansTotals.overdueCount > 0 || rocLoansTotals.cashViolationCount > 0
                                                    ? 'text-rose-600'
                                                    : rocLoansTotals.pendingCount > 0
                                                    ? 'text-amber-600'
                                                    : 'text-slate-500'
                                            }`} />
                                            <span>Charge &amp; 269SS Alerts</span>
                                        </span>
                                        <span className={`text-base font-bold font-mono mt-0.5 ${
                                            rocLoansTotals.overdueCount > 0 || rocLoansTotals.cashViolationCount > 0
                                                ? 'text-rose-800'
                                                : rocLoansTotals.pendingCount > 0
                                                ? 'text-amber-800'
                                                : 'text-slate-700'
                                        }`}>
                                            {rocLoansTotals.overdueCount} Overdue · {rocLoansTotals.pendingCount} Pending · {rocLoansTotals.cashViolationCount} Cash
                                        </span>
                                    </div>
                                </div>

                                {/* LOAN-TO-CHARGE MAPPING TABLE */}
                                <div className="overflow-x-auto rounded-xl border border-slate-200">
                                    <table className="w-full text-left border-collapse text-xs">
                                        <thead>
                                            <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-700 font-bold uppercase tracking-wider text-[11px]">
                                                <th className="p-3 w-[20%]">1. Lender / Facility Name</th>
                                                <th className="p-3 w-[15%]">2. Category</th>
                                                <th className="p-3 w-[14%] min-w-[120px] text-right">3. Loan Amount (₹)</th>
                                                <th className="p-3 w-[18%]">4. Charge Created Status (CHG-1 / 4)</th>
                                                <th className="p-3 w-[11%]">5. MCA SRN / Ref</th>
                                                <th className="p-3 w-[10%]">6. Sec 269SS</th>
                                                <th className="p-3 w-[8%]">7. Remarks</th>
                                                <th className="p-3 w-[4%] text-center">Action</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-200">
                                            {rocLoansData.map((item, index) => {
                                                return (
                                                    <tr key={item.id} className="hover:bg-slate-50/60 transition">
                                                        {/* Col 1: Lender Name */}
                                                        <td className="p-2.5 align-top">
                                                            <input
                                                                type="text"
                                                                value={item.lenderName}
                                                                onChange={e => handleUpdateRocLoan(item.id, 'lenderName', e.target.value)}
                                                                placeholder="e.g. HDFC Bank Term Loan, SBI CC"
                                                                className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 shadow-2xs font-medium"
                                                            />
                                                            <div className="mt-1 flex items-center gap-1.5 text-[10px] text-slate-500">
                                                                <Building2 className="w-3 h-3 text-slate-500" />
                                                                <span>Borrowing #{index + 1}</span>
                                                            </div>
                                                        </td>

                                                        {/* Col 2: Category Dropdown */}
                                                        <td className="p-2.5 align-top">
                                                            <select
                                                                value={item.category}
                                                                onChange={e => handleUpdateRocLoan(item.id, 'category', e.target.value as RocLoanCategory)}
                                                                className="w-full text-xs font-semibold px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500 shadow-2xs"
                                                            >
                                                                {ROC_LOAN_CATEGORIES.map(cat => (
                                                                    <option key={cat} value={cat}>{cat}</option>
                                                                ))}
                                                            </select>
                                                        </td>

                                                        {/* Col 3: Sanctioned Amount */}
                                                        <td className="p-2.5 align-top text-right min-w-[120px]">
                                                            <input
                                                                type="number"
                                                                step="any"
                                                                value={item.sanctionedAmount === 0 ? '' : item.sanctionedAmount}
                                                                onChange={e => handleUpdateRocLoan(item.id, 'sanctionedAmount', e.target.value)}
                                                                placeholder="0.00"
                                                                className="w-full text-xs font-mono text-right pr-2 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 shadow-2xs font-semibold"
                                                            />
                                                            <span className="text-[10px] font-mono block mt-0.5 text-slate-500">
                                                                ₹{Number(item.sanctionedAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                            </span>
                                                        </td>

                                                        {/* Col 4: Charge Creation Status Dropdown */}
                                                        <td className="p-2.5 align-top">
                                                            <select
                                                                value={item.chargeStatus}
                                                                onChange={e => handleUpdateRocLoan(item.id, 'chargeStatus', e.target.value as RocChargeStatus)}
                                                                className={`w-full text-xs font-bold px-2 py-1.5 rounded-lg border focus:outline-none shadow-2xs ${
                                                                    item.chargeStatus.includes('Created')
                                                                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                                                        : item.chargeStatus.includes('Overdue')
                                                                        ? 'bg-rose-50 border-rose-300 text-rose-800'
                                                                        : item.chargeStatus.includes('Pending')
                                                                        ? 'bg-amber-50 border-amber-300 text-amber-800'
                                                                        : item.chargeStatus.includes('Satisfied')
                                                                        ? 'bg-blue-50 border-blue-300 text-blue-800'
                                                                        : 'bg-slate-50 border-slate-300 text-slate-700'
                                                                }`}
                                                            >
                                                                {ROC_CHARGE_STATUSES.map(st => (
                                                                    <option key={st} value={st}>{st}</option>
                                                                ))}
                                                            </select>
                                                            <span className="text-[10px] text-slate-500 block mt-0.5">
                                                                {item.chargeStatus.includes('Created') ? '✓ Form CHG-1 Registered' : item.chargeStatus.includes('Overdue') ? '⚠ Section 77(1) Breach' : 'MCA Status'}
                                                            </span>
                                                        </td>

                                                        {/* Col 5: MCA SRN / Ref */}
                                                        <td className="p-2.5 align-top">
                                                            <input
                                                                type="text"
                                                                value={item.mcaSrnOrChgNumber || ''}
                                                                onChange={e => handleUpdateRocLoan(item.id, 'mcaSrnOrChgNumber', e.target.value)}
                                                                placeholder="SRN: F..."
                                                                className="w-full text-xs font-mono px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 shadow-2xs"
                                                            />
                                                        </td>

                                                        {/* Col 6: Sec 269SS Check Dropdown */}
                                                        <td className="p-2.5 align-top">
                                                            <select
                                                                value={item.isCashReceipt ? 'cash' : 'bank'}
                                                                onChange={e => handleUpdateRocLoan(item.id, 'isCashReceipt', e.target.value === 'cash')}
                                                                className={`w-full text-xs font-bold px-2 py-1.5 rounded-lg border focus:outline-none shadow-2xs ${
                                                                    item.isCashReceipt && (item.sanctionedAmount >= 20000)
                                                                        ? 'bg-rose-50 border-rose-300 text-rose-800'
                                                                        : 'bg-slate-50 border-slate-200 text-slate-700'
                                                                }`}
                                                            >
                                                                <option value="bank">Banking Channel</option>
                                                                <option value="cash">Cash ≥ ₹20k (Violation)</option>
                                                            </select>
                                                        </td>

                                                        {/* Col 7: Remarks & Quick Presets */}
                                                        <td className="p-2.5 align-top space-y-1">
                                                            <input
                                                                type="text"
                                                                value={item.remarks || ''}
                                                                onChange={e => handleUpdateRocLoan(item.id, 'remarks', e.target.value)}
                                                                placeholder="Auditor observation..."
                                                                className="w-full text-xs px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500 shadow-2xs"
                                                            />
                                                            <select
                                                                value=""
                                                                onChange={e => {
                                                                    if (e.target.value) {
                                                                        handleUpdateRocLoan(item.id, 'remarks', e.target.value);
                                                                    }
                                                                }}
                                                                className="w-full text-[11px] px-1.5 py-1 rounded border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 font-semibold focus:outline-none cursor-pointer"
                                                                title="Quick-Select Predefined Audit Comment"
                                                            >
                                                                <option value="" disabled>⚡ Presets...</option>
                                                                {STANDARD_ROC_AUDIT_COMMENTS.map((comm, cIdx) => (
                                                                    <option key={cIdx} value={comm}>{comm}</option>
                                                                ))}
                                                            </select>
                                                        </td>

                                                        {/* Col 8: Action Delete */}
                                                        <td className="p-2.5 align-middle text-center">
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDeleteRocLoan(item.id)}
                                                                className="p-1.5 rounded-lg hover:bg-rose-50 text-slate-500 hover:text-rose-600 transition cursor-pointer"
                                                                title="Delete borrowing record"
                                                            >
                                                                <Trash2 className="w-3.5 h-3.5" />
                                                            </button>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                        <tfoot>
                                            <tr className="bg-slate-50 text-slate-900 font-bold text-xs">
                                                <td className="p-3">FULL TOTAL ({rocLoansTotals.totalCount} BORROWINGS)</td>
                                                <td className="p-3 text-slate-700 text-[11px] font-normal">
                                                    {rocLoansTotals.createdCount} Charges Created · {rocLoansTotals.pendingCount} Pending · {rocLoansTotals.unsecuredCount} Unsecured
                                                </td>
                                                <td className="p-3 text-right font-mono text-emerald-300 text-sm">
                                                    ₹{rocLoansTotals.totalSanctioned.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </td>
                                                <td colSpan={2} className="p-3">
                                                    <span className={`px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 ${
                                                        rocLoansTotals.isFullyCompliant
                                                            ? 'bg-emerald-800 text-emerald-100'
                                                            : 'bg-amber-800 text-amber-100'
                                                    }`}>
                                                        {rocLoansTotals.isFullyCompliant ? '✓ All Charges Registered with MCA' : '⚠ Action Required: Pending Charges / Cash Violations'}
                                                    </span>
                                                </td>
                                                <td colSpan={3} className="p-3 text-right text-slate-500 text-[11px] font-normal">
                                                    Section 77(1) Companies Act &amp; Sec 269SS Verified
                                                </td>
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>

                                {/* Quick Add Buttons Bar */}
                                <div className="flex items-center justify-between flex-wrap gap-2 pt-2">
                                    <div className="flex items-center gap-1.5 text-xs text-slate-500">
                                        <span>Quick Add:</span>
                                        {ROC_LOAN_CATEGORIES.map(cat => (
                                            <button
                                                key={cat}
                                                type="button"
                                                onClick={() => handleAddRocLoan(cat)}
                                                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 border border-slate-200 font-semibold transition cursor-pointer text-[11px]"
                                            >
                                                + {cat}
                                            </button>
                                        ))}
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => handleAddRocLoan('Secured Term Loan')}
                                        className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                                    >
                                        <Plus className="w-3.5 h-3.5" />
                                        <span>Add Borrowing Row</span>
                                    </button>
                                </div>

                                {/* Statutory Scrutiny Cards */}
                                <div className="pt-4 border-t border-slate-100 space-y-3">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
                                        <ShieldAlert className="w-3.5 h-3.5 text-indigo-600" />
                                        <span>ROC Statutory Compliance Cards &amp; MCA Scrutiny Indicators</span>
                                    </h4>

                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                                        <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl">
                                            <span className="text-slate-500 font-bold uppercase tracking-wider block mb-1">Total Borrowings Monitored</span>
                                            <span className="text-lg font-bold font-mono text-slate-900">
                                                {verification?.rocLoans?.newLoansCount ?? 0} (₹{(verification?.rocLoans?.newLoansTotalAmount ?? 0).toLocaleString('en-IN')})
                                            </span>
                                            <p className="text-[11px] text-slate-500 mt-1">Cross-checked with bank sanction letters</p>
                                        </div>
                                        <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl">
                                            <span className="text-slate-500 font-bold uppercase tracking-wider block mb-1">Sec 269SS Cash Loans Violation</span>
                                            <span className={`text-lg font-bold font-mono ${
                                                (verification?.rocLoans?.cashLoansSec269SS_Count ?? 0) > 0 ? 'text-rose-700' : 'text-emerald-700'
                                            }`}>
                                                {verification?.rocLoans?.cashLoansSec269SS_Count ?? 0} Violations
                                            </span>
                                            <p className="text-[11px] text-slate-500 mt-1">Cash receipt ≥ ₹20,000 carries 100% equivalent penalty</p>
                                        </div>
                                        <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl">
                                            <span className="text-slate-500 font-bold uppercase tracking-wider block mb-1">Pending Form CHG-1 (&gt; 30 Days)</span>
                                            <span className={`text-lg font-bold font-mono ${
                                                (verification?.rocLoans?.formCHG1_PendingCount ?? 0) > 0 ? 'text-amber-700' : 'text-emerald-700'
                                            }`}>
                                                {verification?.rocLoans?.formCHG1_PendingCount ?? 0} Charges Pending
                                            </span>
                                            <p className="text-[11px] text-slate-500 mt-1">Must be registered within 30 days of creation u/s 77(1)</p>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* 3.6 Cash 40A(3) & FA ITC View */}
                        {verificationSubTab === 'cash' && (() => {
                            const monthObs = cashScan ? observationsForMonth(cashScan.observations, selectedMonth) : [];
                            const monthSum = summarizeCashObservations(monthObs);
                            const fySum = summarizeCashObservations(cashScan?.observations ?? []);
                            const cashLocked = auditHeader.auditStatus === 'APPROVED' || auditHeader.auditStatus === 'RELEASED';
                            return (
                            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 space-y-5">
                                <div className="flex items-start justify-between flex-wrap gap-3">
                                    <div>
                                        <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                            3.6 Cash Compliance u/s 40A(3), 269SS/T &amp; Negative Cash
                                        </h3>
                                        <p className="text-xs text-slate-500 mt-0.5">
                                            Full financial year {selectedFy} is scanned from Tally and saved here. The table shows {selectedMonth} only.
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <button
                                            type="button"
                                            onClick={handleCashSync}
                                            disabled={isCashSyncing}
                                            className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                                        >
                                            <RefreshCw className={`w-3.5 h-3.5 ${isCashSyncing ? 'animate-spin' : ''}`} />
                                            <span>{isCashSyncing ? (cashSyncNote || 'Syncing from Tally...') : 'Sync from Tally'}</span>
                                        </button>
                                        {isCashSyncing && (
                                            <button
                                                type="button"
                                                onClick={handleCashCancel}
                                                className="px-3 py-1.5 rounded-xl bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 font-bold text-xs transition cursor-pointer"
                                            >
                                                Cancel
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={handleCashSave}
                                            disabled={!cashScanUnsaved || isCashSaving || cashLocked}
                                            title={cashLocked ? 'Audit is approved or released, so the cash scan is read-only' : 'Save this cash scan to the Monthly Audit'}
                                            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                                        >
                                            <Save className="w-3.5 h-3.5" />
                                            <span>{isCashSaving ? 'Saving...' : 'Save Cash Scan'}</span>
                                        </button>
                                    </div>
                                </div>

                                <p className="text-[11px] text-slate-500">
                                    {cashScan
                                        ? `Scanned ${cashScan.fromDate} to ${cashScan.evaluationDate} · ${cashScan.cashVoucherCount} cash vouchers · synced ${new Date(cashScan.syncedAt).toLocaleString('en-IN')}`
                                        : 'No cash scan yet. Sync from Tally, then click Save Cash Scan.'}
                                </p>
                                {cashScanUnsaved && !cashLocked && (
                                    <p className="text-xs font-semibold text-amber-700">
                                        Unsaved: this sync result is kept for this client and FY until you click Save Cash Scan.
                                    </p>
                                )}
                                {cashLocked && (
                                    <p className="text-xs font-semibold text-amber-700">Audit is {auditHeader.auditStatus}. The saved cash scan is read-only.</p>
                                )}

                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                                    <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl">
                                        <span className="text-slate-500 font-bold uppercase tracking-wider block mb-1">Sec 40A(3) · {selectedMonth}</span>
                                        <span className="text-lg font-bold font-mono text-rose-700">
                                            {monthSum.sec40aCount} (₹{monthSum.sec40aAmt.toLocaleString('en-IN')})
                                        </span>
                                        <p className="text-[11px] text-slate-500 mt-1">Full year: {fySum.sec40aCount} cases</p>
                                    </div>
                                    <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl">
                                        <span className="text-slate-500 font-bold uppercase tracking-wider block mb-1">Sec 269SS/T · {selectedMonth}</span>
                                        <span className="text-lg font-bold font-mono text-rose-700">
                                            {monthSum.sec269Count} (₹{monthSum.sec269Amt.toLocaleString('en-IN')})
                                        </span>
                                        <p className="text-[11px] text-slate-500 mt-1">Full year: {fySum.sec269Count} cases</p>
                                    </div>
                                    <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl">
                                        <span className="text-slate-500 font-bold uppercase tracking-wider block mb-1">Negative Cash Days · {selectedMonth}</span>
                                        <span className="text-lg font-bold font-mono text-amber-700">{monthSum.negCashCount} Days</span>
                                        <p className="text-[11px] text-slate-500 mt-1">Full year: {fySum.negCashCount} days</p>
                                    </div>
                                                                    </div>

                                {cashScan && (monthObs.length === 0 ? (
                                    <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center">
                                        <p className="text-sm font-medium text-slate-700">No cash exceptions in {selectedMonth}</p>
                                        <p className="mt-1 text-xs text-slate-500">Pick another month above to see the rest of {selectedFy}.</p>
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                                        <table className="w-full text-xs">
                                            <thead className="bg-slate-50 text-slate-600">
                                                <tr className="border-b border-slate-200">
                                                    <th scope="col" className="px-3 py-2.5 text-left font-semibold">Date</th>
                                                    <th scope="col" className="px-3 py-2.5 text-left font-semibold">Violation</th>
                                                    <th scope="col" className="px-3 py-2.5 text-left font-semibold">Party and voucher</th>
                                                    <th scope="col" className="px-3 py-2.5 text-left font-semibold">Details and recommendation</th>
                                                    <th scope="col" className="px-3 py-2.5 text-right font-semibold">Amount</th>
                                                    <th scope="col" className="px-3 py-2.5 text-center font-semibold">Severity</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {monthObs.map((obs, i) => (
                                                    <tr key={`${obs.date}-${obs.voucherNumber}-${i}`} className="align-top hover:bg-slate-50">
                                                        <td className="whitespace-nowrap px-3 py-2.5 font-mono tabular-nums text-slate-600">{obs.date}</td>
                                                        <td className="px-3 py-2.5 font-medium text-slate-800">{obs.type}</td>
                                                        <td className="px-3 py-2.5">
                                                            <div className="font-medium text-slate-900">{obs.partyName}</div>
                                                            <div className="mt-0.5 font-mono text-[11px] text-slate-500">{obs.voucherNumber}</div>
                                                            {obs.voucherRefs && obs.voucherRefs.length > 1 && (
                                                              <details className="mt-1 text-[11px] text-slate-600">
                                                                <summary className="cursor-pointer font-semibold text-indigo-700">Show {obs.voucherRefs.length} vouchers</summary>
                                                                <div className="mt-1 max-h-40 overflow-y-auto font-mono leading-relaxed">{obs.voucherRefs.join(', ')}</div>
                                                              </details>
                                                            )}
                                                        </td>
                                                        <td className="max-w-md px-3 py-2.5">
                                                            <div className="leading-relaxed text-slate-700">{obs.description}</div>
                                                            <div className="mt-1 text-[11px] text-emerald-700"><span className="font-medium">Recommendation: </span>{obs.recommendation}</div>
                                                        </td>
                                                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">₹{obs.amount.toLocaleString('en-IN')}</td>
                                                        <td className="px-3 py-2.5 text-center font-semibold text-slate-700">{obs.severity}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                ))}
                            </div>
                            );
                        })()}

                                                {/* 3.7 Fixed assets: additions, ITC blocked u/s 17(5), double depreciation check */}
                        {verificationSubTab === 'fixed' && (() => {
                            const cc: any = verification?.cashCompliance || {};
                            const locked = auditHeader.auditStatus === 'APPROVED' || auditHeader.auditStatus === 'RELEASED';
                            const blocked = Number(cc.fixedAssetIneligibleItcAmount) || 0;
                            return (
                            <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden text-[13px]">
                                <div className="px-5 py-4 border-b border-slate-100">
                                    <h3 className="text-base font-bold text-slate-900">3.7 Fixed assets</h3>
                                    <p className="mt-0.5 text-xs text-slate-500 max-w-2xl leading-relaxed">
                                        Enter the year's fixed asset additions and any input tax credit blocked under section 17(5). Confirm depreciation is not claimed twice.
                                    </p>
                                </div>

                                <div className="p-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                                    <label className="rounded-xl border border-slate-200 p-4 space-y-1.5">
                                        <span className="block text-[11px] font-semibold text-slate-500">Additions this year (₹)</span>
                                        <input
                                            type="number"
                                            step="any"
                                            disabled={locked}
                                            value={cc.fixedAssetAdditionsTotal ?? ''}
                                            onChange={e => handleUpdateFixedAsset('fixedAssetAdditionsTotal', Number(e.target.value) || 0)}
                                            placeholder="0.00"
                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-right font-mono tabular-nums text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                                        />
                                    </label>
                                    <label className="rounded-xl border border-slate-200 p-4 space-y-1.5">
                                        <span className="block text-[11px] font-semibold text-slate-500">Number of assets added</span>
                                        <input
                                            type="number"
                                            min="0"
                                            disabled={locked}
                                            value={cc.fixedAssetAdditionsCount ?? ''}
                                            onChange={e => handleUpdateFixedAsset('fixedAssetAdditionsCount', Number(e.target.value) || 0)}
                                            placeholder="0"
                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-right font-mono tabular-nums text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                                        />
                                    </label>
                                    <label className="rounded-xl border border-slate-200 p-4 space-y-1.5">
                                        <span className="block text-[11px] font-semibold text-slate-500">ITC blocked u/s 17(5) (₹)</span>
                                        <input
                                            type="number"
                                            step="any"
                                            disabled={locked}
                                            value={cc.fixedAssetIneligibleItcAmount ?? ''}
                                            onChange={e => handleUpdateFixedAsset('fixedAssetIneligibleItcAmount', Number(e.target.value) || 0)}
                                            placeholder="0.00"
                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-right font-mono tabular-nums text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                                        />
                                    </label>
                                    <div className="rounded-xl border border-slate-200 p-4 flex items-start">
                                        <label className="flex items-start gap-2.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                disabled={locked}
                                                checked={!!cc.faDoubleDepreciationRisk}
                                                onChange={e => handleUpdateFixedAsset('faDoubleDepreciationRisk', e.target.checked)}
                                                className="mt-0.5 w-4 h-4 accent-indigo-600"
                                            />
                                            <span className="text-xs font-semibold text-slate-700">Depreciation may be claimed twice (Companies Act and Income Tax)</span>
                                        </label>
                                    </div>
                                </div>

                                <div className="px-5 pb-5">
                                    {blocked > 0 ? (
                                        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
                                            <span className="font-bold">₹{blocked.toLocaleString('en-IN')} of ITC is blocked under section 17(5).</span> Reverse it in GSTR-3B before filing.
                                        </div>
                                    ) : (
                                        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                                            No ITC blocked under section 17(5) entered yet.
                                        </div>
                                    )}
                                </div>
                            </section>
                            );
                        })()}

                                                {/* 3.8 Provisions: opening and closing balances synced from Tally */}
                        {verificationSubTab === 'provisions' && (() => {
                            const cc: any = verification?.cashCompliance || {};
                            const rows: any[] = Array.isArray(cc.provisionLedgers) ? cc.provisionLedgers : [];
                            const locked = auditHeader.auditStatus === 'APPROVED' || auditHeader.auditStatus === 'RELEASED';
                            const openTotal = rows.reduce((s, r) => s + (Number(r.openingBalance) || 0), 0);
                            const closeTotal = rows.reduce((s, r) => s + (Number(r.closingBalance) || 0), 0);
                            const fmt = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                            return (
                            <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden text-[13px]">
                                <div className="px-5 py-4 flex flex-wrap items-start justify-between gap-3 border-b border-slate-100">
                                    <div className="min-w-0">
                                        <h3 className="text-base font-bold text-slate-900">3.8 Provisions</h3>
                                        <p className="mt-0.5 text-xs text-slate-500 max-w-2xl leading-relaxed">
                                            Sync the provision ledgers from Tally. Opening provisions should be reversed at the start of the year, and closing provisions should be supported by the working.
                                        </p>
                                    </div>
                                    <div className="flex items-center rounded-xl border border-slate-200 overflow-hidden bg-white">
                                        <button
                                            type="button"
                                            onClick={handleConnectTally}
                                            disabled={isPingingTally}
                                            className={`px-3 py-1.5 text-xs font-semibold transition cursor-pointer disabled:opacity-50 ${isTallyOnline ? 'text-emerald-700 bg-emerald-50' : 'text-slate-700 hover:bg-slate-50'}`}
                                        >
                                            {isPingingTally ? 'Connecting…' : isTallyOnline ? '✓ Tally connected' : 'Connect Tally'}
                                        </button>
                                        <span className="w-px self-stretch bg-slate-200" aria-hidden="true" />
                                        <button
                                            type="button"
                                            onClick={handleSyncProvisionsFromTally}
                                            disabled={!isTallyOnline || isSyncingProvisions || locked}
                                            title={isTallyOnline ? 'Read provision ledgers and their opening and closing balances from Tally' : 'Connect Tally first'}
                                            className="px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                        >
                                            {isSyncingProvisions ? 'Syncing…' : 'Sync opening & closing balances'}
                                        </button>
                                    </div>
                                </div>

                                {rows.length === 0 ? (
                                    <div className="px-5 py-10 text-center">
                                        <p className="text-sm font-semibold text-slate-700">No provisions synced yet</p>
                                        <p className="mt-1 text-xs text-slate-500">Connect Tally, then sync the opening and closing balances.</p>
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full min-w-[640px] text-left border-collapse">
                                            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                                <tr>
                                                    <th className="px-4 py-2.5">Provision ledger</th>
                                                    <th className="px-4 py-2.5 w-[20%]">Group</th>
                                                    <th className="px-4 py-2.5 w-[18%] text-right">Opening (₹ Cr)</th>
                                                    <th className="px-4 py-2.5 w-[18%] text-right">Closing (₹ Cr)</th>
                                                    <th className="px-4 py-2.5 w-[22%]">Remarks</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {rows.map((r, i) => (
                                                    <tr key={`${r.name}-${i}`} className="hover:bg-slate-50/60">
                                                        <td className="px-4 py-2.5 font-medium text-slate-900">{r.name}</td>
                                                        <td className="px-4 py-2.5 text-slate-600">{r.parent}</td>
                                                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">{fmt(Number(r.openingBalance) || 0)}</td>
                                                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">{fmt(Number(r.closingBalance) || 0)}</td>
                                                        <td className="px-4 py-2 align-middle">
                                                            <div className="flex items-center gap-1.5">
                                                            <input
                                                                type="text"
                                                                disabled={locked}
                                                                value={r.remarks || ''}
                                                                onChange={e => handleUpdateProvisionRemark(r.name, e.target.value)}
                                                                aria-label={`Remarks for ${r.name}`}
                                                                placeholder="Add a remark"
                                                                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                                                            />
                                                            <select
                                                                disabled={locked}
                                                                value=""
                                                                onChange={e => { if (e.target.value) handleUpdateProvisionRemark(r.name, e.target.value); }}
                                                                aria-label={`Preset remark for ${r.name}`}
                                                                title="Pick a standard remark"
                                                                className="max-w-[9rem] px-2 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-600 text-xs cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                                                            >
                                                                <option value="">Presets</option>
                                                                {PROVISION_REMARK_PRESETS.map((preset, pIdx) => (
                                                                    <option key={pIdx} value={preset}>{preset}</option>
                                                                ))}
                                                            </select>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                            <tfoot className="bg-slate-50 border-t border-slate-200">
                                                <tr className="text-xs">
                                                    <td className="px-4 py-2.5 font-bold text-slate-800" colSpan={2}>Total ({rows.length})</td>
                                                    <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-slate-900">{fmt(openTotal)}</td>
                                                    <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-slate-900">{fmt(closeTotal)}</td>
                                                    <td className="px-4 py-2.5" />
                                                </tr>
                                            </tfoot>
                                        </table>
                                    </div>
                                )}

                                <div className="px-5 py-4 border-t border-slate-100 bg-slate-50/60 grid grid-cols-1 md:grid-cols-2 gap-3">
                                    <label className="flex items-start gap-2.5 bg-white rounded-xl border border-slate-200 p-4 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            disabled={locked}
                                            checked={!!cc.openingProvisionsReversed}
                                            onChange={e => handleUpdateProvisionFlag('openingProvisionsReversed', e.target.checked)}
                                            className="mt-0.5 w-4 h-4 accent-indigo-600"
                                        />
                                        <span className="text-xs font-semibold text-slate-700">Opening provisions reversed in the new year</span>
                                    </label>
                                    <label className="flex items-start gap-2.5 bg-white rounded-xl border border-slate-200 p-4 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            disabled={locked}
                                            checked={!!cc.closingProvisionsDone}
                                            onChange={e => handleUpdateProvisionFlag('closingProvisionsDone', e.target.checked)}
                                            className="mt-0.5 w-4 h-4 accent-indigo-600"
                                        />
                                        <span className="text-xs font-semibold text-slate-700">Closing provisions created and supported</span>
                                    </label>
                                </div>
                            </section>
                            );
                        })()}

                                                {/* 3.9 Capital account: only Profit & Loss entries are allowed */}
                        {verificationSubTab === 'capital' && (() => {
                            const cc: any = verification?.cashCompliance || {};
                            const caps: any[] = Array.isArray(cc.capitalLedgers) ? cc.capitalLedgers : [];
                            const exceptions = caps.flatMap((c: any) => (c.exceptions || []).map((x: any) => ({ ...x, ledger: c.name })));
                            const fmt = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                            return (
                            <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden text-[13px]">
                                <div className="px-5 py-4 flex flex-wrap items-start justify-between gap-3 border-b border-slate-100">
                                    <div className="min-w-0">
                                        <h3 className="text-base font-bold text-slate-900">3.9 Capital account</h3>
                                        <p className="mt-0.5 text-xs text-slate-500 max-w-2xl leading-relaxed">
                                            Sync the capital accounts from Tally. A capital account should move only for the Profit &amp; Loss transfer. Any other entry is listed below for review.
                                        </p>
                                    </div>
                                    <div className="flex items-center rounded-xl border border-slate-200 overflow-hidden bg-white">
                                        <button
                                            type="button"
                                            onClick={handleConnectTally}
                                            disabled={isPingingTally}
                                            className={`px-3 py-1.5 text-xs font-semibold transition cursor-pointer disabled:opacity-50 ${isTallyOnline ? 'text-emerald-700 bg-emerald-50' : 'text-slate-700 hover:bg-slate-50'}`}
                                        >
                                            {isPingingTally ? 'Connecting…' : isTallyOnline ? '✓ Tally connected' : 'Connect Tally'}
                                        </button>
                                        <span className="w-px self-stretch bg-slate-200" aria-hidden="true" />
                                        <button
                                            type="button"
                                            onClick={handleSyncCapitalFromTally}
                                            disabled={!isTallyOnline || isSyncingCapital}
                                            title={isTallyOnline ? 'Read capital accounts and their entries for this FY from Tally' : 'Connect Tally first'}
                                            className="px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                        >
                                            {isSyncingCapital ? 'Syncing…' : 'Sync capital accounts'}
                                        </button>
                                    </div>
                                </div>

                                {caps.length === 0 ? (
                                    <div className="px-5 py-10 text-center">
                                        <p className="text-sm font-semibold text-slate-700">No capital accounts synced yet</p>
                                        <p className="mt-1 text-xs text-slate-500">Connect Tally, then sync the capital accounts for this year.</p>
                                    </div>
                                ) : (
                                    <>
                                        <div className="overflow-x-auto">
                                            <table className="w-full min-w-[640px] text-left border-collapse">
                                                <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                                    <tr>
                                                        <th className="px-4 py-2.5">Capital account</th>
                                                        <th className="px-4 py-2.5 text-right">Opening (₹ Cr)</th>
                                                        <th className="px-4 py-2.5 text-right">Closing (₹ Cr)</th>
                                                        <th className="px-4 py-2.5 text-right">Entries not from P&amp;L</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {caps.map((c: any, i: number) => (
                                                        <tr key={`${c.name}-${i}`} className="hover:bg-slate-50/60">
                                                            <td className="px-4 py-2.5 font-medium text-slate-900">{c.name}</td>
                                                            <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">{fmt(Number(c.openingBalance) || 0)}</td>
                                                            <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">{fmt(Number(c.closingBalance) || 0)}</td>
                                                            <td className={`px-4 py-2.5 text-right font-mono tabular-nums font-semibold ${(c.exceptions || []).length > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{(c.exceptions || []).length}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>

                                        <div className="px-5 py-4 border-t border-slate-100">
                                            {exceptions.length === 0 ? (
                                                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
                                                    <span className="font-bold">No exceptions.</span> Only Profit &amp; Loss entries were found in the capital accounts.
                                                </div>
                                            ) : (
                                                <>
                                                    <div className="mb-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
                                                        <span className="font-bold">{exceptions.length} entr{exceptions.length === 1 ? 'y' : 'ies'} not from Profit &amp; Loss.</span> Check each one with its voucher.
                                                    </div>
                                                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                                                        <table className="w-full min-w-[720px] text-left border-collapse">
                                                            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                                                <tr>
                                                                    <th className="px-4 py-2.5">Date</th>
                                                                    <th className="px-4 py-2.5">Capital account</th>
                                                                    <th className="px-4 py-2.5">Voucher</th>
                                                                    <th className="px-4 py-2.5">Other ledger</th>
                                                                    <th className="px-4 py-2.5 text-right">Amount (₹)</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody className="divide-y divide-slate-100">
                                                                {exceptions.map((x: any, i: number) => (
                                                                    <tr key={`${x.voucherNumber}-${x.ledger}-${i}`} className="hover:bg-slate-50/60">
                                                                        <td className="px-4 py-2.5 font-mono text-slate-700">{x.date}</td>
                                                                        <td className="px-4 py-2.5 text-slate-900">{x.ledger}</td>
                                                                        <td className="px-4 py-2.5 text-slate-700">{x.voucherType} {x.voucherNumber}</td>
                                                                        <td className="px-4 py-2.5 font-medium text-slate-900">{x.counterLedger}</td>
                                                                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">{fmt(Number(x.amount) || 0)}</td>
                                                                    </tr>
                                                                ))}
                                                            </tbody>
                                                        </table>
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    </>
                                )}
                            </section>
                            );
                        })()}

                                                {/* 3.11 Debtors and creditors: tabs, bills, matching, queries (PartyWorkspace) */}
                        {verificationSubTab === 'debtors' && (
                            <PartyWorkspace
                                rows={Array.isArray(verification?.cashCompliance?.partyLedgers) ? verification.cashCompliance.partyLedgers : []}
                                observations={Array.isArray(verification?.cashCompliance?.scrutinyObservations) ? verification.cashCompliance.scrutinyObservations : []}
                                locked={auditHeader.auditStatus === 'APPROVED' || auditHeader.auditStatus === 'RELEASED'}
                                companyName={auditHeader.clientName || ''}
                                fy={selectedFy}
                                isTallyOnline={isTallyOnline}
                                isPingingTally={isPingingTally}
                                isSyncingParties={isSyncingParties}
                                onConnectTally={handleConnectTally}
                                onSync={handleSyncDebtorsFromTally}
                                onRemark={handleUpdatePartyRemark}
                                tdsRuns={tdsRecoRuns}
                                tdsUnmatched={verification?.cashCompliance?.tdsUnmatched || []}
                                tdsReco={verification?.cashCompliance?.tdsReco}
                                clientName={auditHeader.clientName || ''}
                                tallyName={tallyCompanyName || ''}
                                selectedTdsRunId={partyTdsRunId}
                                onSelectTdsRun={handleSelectPartyTdsRun}
                            />
                        )}

                        {/* 3.13 Direct & indirect incomes: same panel as 3.12, income side */}
                        {verificationSubTab === 'incomes' && (
                            <ExpenseAnalysisPanel
                                variant="income"
                                analysis={verification?.cashCompliance?.incomeAnalysis}
                                onSync={handleSyncExpensesFromTally}
                                isSyncing={!!isSyncingExpenses}
                                isTallyOnline={!!isTallyOnline}
                                locked={auditHeader.auditStatus === 'APPROVED' || auditHeader.auditStatus === 'RELEASED'}
                                remarks={verification?.cashCompliance?.queryRemarks || {}}
                                onSaveRemark={handleSaveQueryRemark}
                                cleared={verification?.cashCompliance?.queryCleared || {}}
                                onToggleCleared={handleToggleQueryCleared}
                            />
                        )}

                        {/* 3.12 Direct & indirect expenses (with the salary payments check below) */}
                        {verificationSubTab === 'expenses' && (
                            <div className="space-y-5">
                                <ExpenseAnalysisPanel
                                    analysis={verification?.cashCompliance?.expenseAnalysis}
                                    onSync={handleSyncExpensesFromTally}
                                    isSyncing={!!isSyncingExpenses}
                                    isTallyOnline={!!isTallyOnline}
                                    locked={auditHeader.auditStatus === 'APPROVED' || auditHeader.auditStatus === 'RELEASED'}
                                    remarks={verification?.cashCompliance?.queryRemarks || {}}
                                    onSaveRemark={handleSaveQueryRemark}
                                    cleared={verification?.cashCompliance?.queryCleared || {}}
                                    onToggleCleared={handleToggleQueryCleared}
                                />
                                <SalaryPaymentsPanel
                                    scan={verification?.cashCompliance?.salaryScan}
                                    locked={auditHeader.auditStatus === 'APPROVED' || auditHeader.auditStatus === 'RELEASED'}
                                    remarks={verification?.cashCompliance?.queryRemarks || {}}
                                    onSaveRemark={handleSaveQueryRemark}
                                />
                            </div>
                        )}

                        {/* 3.10 Labour Statutory Compliances vs Salary Sheets */}
                        {verificationSubTab === 'labor' && (
                            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 space-y-6">
                                <div className="flex items-center justify-between flex-wrap gap-2">
                                    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                                        <ShieldCheck className="w-4 h-4 text-emerald-600" />
                                        <span>3.10 Labour Statutory Compliances vs Salary Sheets (PF / ESIC / PT)</span>
                                    </h3>
                                    {verification?.labor?.isPfDelayedSec36_1_va && (
                                        <span className="px-3 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-bold text-xs flex items-center gap-1.5">
                                            <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                                            <span>Sec 36(1)(va) Permanent Disallowance</span>
                                        </span>
                                    )}
                                </div>

                                {/* Comparative Cards */}
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-xs">
                                    {/* PF */}
                                    <div className="bg-slate-50 border border-slate-200 p-5 rounded-2xl space-y-2.5">
                                        <span className="font-bold text-slate-900 text-[13px] block">Provident Fund (PF)</span>
                                        <div className="flex justify-between text-slate-600">
                                            <span>Employee Share (12%):</span>
                                            <span className="font-mono font-bold text-slate-900">₹{(verification?.labor?.pfEmployeeShareCalculated ?? 0).toLocaleString('en-IN')}</span>
                                        </div>
                                        <div className="flex justify-between text-slate-600">
                                            <span>Employer Share (12%):</span>
                                            <span className="font-mono font-bold text-slate-900">₹{(verification?.labor?.pfEmployerShareCalculated ?? 0).toLocaleString('en-IN')}</span>
                                        </div>
                                        <div className="flex justify-between text-slate-600">
                                            <span>Admin &amp; EDLI (1%):</span>
                                            <span className="font-mono font-bold text-slate-900">₹{(verification?.labor?.pfAdminEdliCalculated ?? 0).toLocaleString('en-IN')}</span>
                                        </div>
                                        <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-slate-900 text-sm">
                                            <span>Total PF Due:</span>
                                            <span className="font-mono text-emerald-700">₹{(verification?.labor?.pfTotalCalculated ?? 0).toLocaleString('en-IN')}</span>
                                        </div>
                                    </div>

                                    {/* ESIC */}
                                    <div className="bg-slate-50 border border-slate-200 p-5 rounded-2xl space-y-2.5">
                                        <span className="font-bold text-slate-900 text-[13px] block">Employee State Insurance (ESIC)</span>
                                        <div className="flex justify-between text-slate-600">
                                            <span>Employee Share (0.75%):</span>
                                            <span className="font-mono font-bold text-slate-900">₹{(verification?.labor?.esicEmployeeShareCalculated ?? 0).toLocaleString('en-IN')}</span>
                                        </div>
                                        <div className="flex justify-between text-slate-600">
                                            <span>Employer Share (3.25%):</span>
                                            <span className="font-mono font-bold text-slate-900">₹{(verification?.labor?.esicEmployerShareCalculated ?? 0).toLocaleString('en-IN')}</span>
                                        </div>
                                        <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-slate-900 text-sm">
                                            <span>Total ESIC Due:</span>
                                            <span className="font-mono text-emerald-700">₹{(verification?.labor?.esicTotalCalculated ?? 0).toLocaleString('en-IN')}</span>
                                        </div>
                                    </div>

                                    {/* PT */}
                                    <div className="bg-slate-50 border border-slate-200 p-5 rounded-2xl space-y-2.5">
                                        <span className="font-bold text-slate-900 text-[13px] block">Professional Tax (PT)</span>
                                        <div className="flex justify-between text-slate-600">
                                            <span>PT Slab Deductions:</span>
                                            <span className="font-mono font-bold text-slate-900">₹{(verification?.labor?.ptDeductedCalculated ?? 0).toLocaleString('en-IN')}</span>
                                        </div>
                                        <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-slate-900 text-sm">
                                            <span>Total PT Due:</span>
                                            <span className="font-mono text-emerald-700">₹{(verification?.labor?.ptDeductedCalculated ?? 0).toLocaleString('en-IN')}</span>
                                        </div>
                                    </div>
                                </div>

                                {/* Section 36(1)(va) Due Date Scrutiny Banner */}
                                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                                    <span className="font-bold text-slate-900 block">Deposit Deadlines vs Actual Challan Deposit Dates (Sec 36(1)(va))</span>
                                    <p className="text-slate-600 text-[11px] leading-relaxed">
                                        As per Supreme Court ruling in <em>Checkmate Services P. Ltd</em>, employee contributions to PF/ESIC deposited after the 15th of the succeeding month are permanently disallowed as expenses and cannot be allowed even if paid before the ITR filing due date.
                                    </p>
                                    {(verification?.labor?.permanentDisallowanceExposure ?? 0) > 0 && (
                                        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 font-bold text-rose-800">
                                            Exposure Identified: ₹{(verification?.labor?.permanentDisallowanceExposure ?? 0).toLocaleString('en-IN')} permanently disallowed u/s 36(1)(va).
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        </>
                        )}
                    </div>
    </>
  );
}
