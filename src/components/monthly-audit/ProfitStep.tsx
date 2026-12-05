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
export interface ProfitStepProps {
  activeClient: any;
  handleLoadProfitabilityFromFile: any;
  handleResetProfitability: any;
  handleUpdateProfitabilityItem: any;
  handleUpdateProfitabilityRemark: any;
  loadingProfitability: any;
  profitability: any;
  profitabilityFilePath: any;
  selectedFy: any;
  selectedMonth: any;
  setProfitabilityFilePath: any;
  setShowNotesGuidance: any;
  showNotesGuidance: any;
}

export default function ProfitStep({ activeClient, handleLoadProfitabilityFromFile, handleResetProfitability, handleUpdateProfitabilityItem, handleUpdateProfitabilityRemark, loadingProfitability, profitability, profitabilityFilePath, selectedFy, selectedMonth, setProfitabilityFilePath, setShowNotesGuidance, showNotesGuidance }: ProfitStepProps) {
  return (
    <>
                    <div className="space-y-5 animate-in fade-in-50 duration-200">
                        {/* Company & Statement Banner Card */}
                        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-5">
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2.5 flex-wrap">
                                        <h2 className="text-lg font-black text-slate-900 tracking-tight">
                                            {profitability.companyName || activeClient.legalName || 'Statement of Profit & Loss'}
                                        </h2>
                                        {profitability.cin && (
                                            <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-indigo-100 text-indigo-800 border border-indigo-200">
                                                CIN: {profitability.cin}
                                            </span>
                                        )}
                                        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                                            <ShieldCheck className="w-3.5 h-3.5" />
                                            <span>Schedule III Part II Compliant</span>
                                        </span>
                                    </div>
                                    {profitability.registeredAddress && (
                                        <p className="text-xs text-slate-500 font-medium">
                                            {profitability.registeredAddress}
                                        </p>
                                    )}
                                    <div className="flex items-center gap-2 pt-1 text-xs text-slate-700 font-bold">
                                        <FileSpreadsheet className="w-4 h-4 text-indigo-600" />
                                        <span>Statement of Profit and Loss for period ended {profitability.periodEndedDate || `${selectedMonth} ${selectedFy}`}</span>
                                    </div>
                                </div>

                                {/* File Path, Reload & Reset Bar */}
                                <div className="flex flex-wrap items-center gap-2 bg-slate-50 p-2 rounded-xl border border-slate-200">
                                    <div className="flex items-center gap-1.5 px-2">
                                        <FileText className="w-4 h-4 text-slate-500" />
                                        <input
                                            type="text"
                                            value={profitabilityFilePath}
                                            onChange={(e) => setProfitabilityFilePath(e.target.value)}
                                            placeholder="e.g. C:\Financials\P_and_L.xlsx"
                                            className="bg-transparent border-0 text-xs font-mono font-semibold text-slate-800 focus:outline-none w-32 sm:w-40"
                                            title="Source Excel file path"
                                        />
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleLoadProfitabilityFromFile(profitabilityFilePath)}
                                        disabled={loadingProfitability}
                                        className="py-1.5 px-3 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-2xs flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                                        title="Auto-fill figures from Excel file"
                                    >
                                        <RefreshCw className={`w-3.5 h-3.5 ${loadingProfitability ? 'animate-spin' : ''}`} />
                                        <span>{loadingProfitability ? 'Reading...' : 'Load from Excel'}</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleResetProfitability}
                                        className="py-1.5 px-3 rounded-lg text-xs font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 shadow-2xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                                        title="Reset amounts to 0 for junior manual entry"
                                    >
                                        <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                                        <span>Reset to Blank (Junior Entry)</span>
                                    </button>
                                </div>
                            </div>

                            {/* Junior hint: one line, the detail sits in the table below */}
                            <p className="mt-3 text-xs text-slate-500 flex items-center gap-1.5">
                                <Sparkles className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                <span>Enter amounts from the client's draft P&amp;L, or load a P&amp;L workbook (e.g. Book1.xlsx). Totals and ratios calculate automatically.</span>
                            </p>
                        </div>

                        {/* 5 High-Impact Metric Cards */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs flex flex-col justify-between">
                                <div className="flex items-center justify-between text-xs text-slate-500 font-semibold mb-2">
                                    <span>Revenue from Operations</span>
                                    <span className="p-1 rounded-lg bg-emerald-50 text-emerald-600">
                                        <TrendingUp className="w-4 h-4" />
                                    </span>
                                </div>
                                <div>
                                    <div className="text-xl font-black text-slate-900 tracking-tight font-mono">
                                        ₹{profitability.revenueFromOperations.toLocaleString('en-IN')}
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                                        <span className="font-semibold text-emerald-700">Note 18</span> • Core Operating Turnover
                                    </div>
                                </div>
                            </div>

                            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs flex flex-col justify-between">
                                <div className="flex items-center justify-between text-xs text-slate-500 font-semibold mb-2">
                                    <span>Total Income (I + II)</span>
                                    <span className="p-1 rounded-lg bg-blue-50 text-blue-600">
                                        <Landmark className="w-4 h-4" />
                                    </span>
                                </div>
                                <div>
                                    <div className="text-xl font-black text-slate-900 tracking-tight font-mono">
                                        ₹{profitability.totalIncome.toLocaleString('en-IN')}
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-1">
                                        Includes Other Income ₹{profitability.otherIncome.toLocaleString('en-IN')} (Note 19)
                                    </div>
                                </div>
                            </div>

                            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs flex flex-col justify-between">
                                <div className="flex items-center justify-between text-xs text-slate-500 font-semibold mb-2">
                                    <span>Total Expenses (IV)</span>
                                    <span className="p-1 rounded-lg bg-slate-100 text-slate-600">
                                        <FileSpreadsheet className="w-4 h-4" />
                                    </span>
                                </div>
                                <div>
                                    <div className="text-xl font-black text-slate-900 tracking-tight font-mono">
                                        ₹{profitability.totalExpenses.toLocaleString('en-IN')}
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-1">
                                        Material ({profitability.materialConsumptionPct}%) + Staff ({profitability.employeeCostPct}%)
                                    </div>
                                </div>
                            </div>

                            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs flex flex-col justify-between">
                                <div className="flex items-center justify-between text-xs text-slate-500 font-semibold mb-2">
                                    <span>EBITDA (Operating Profit)</span>
                                    <span className="p-1 rounded-lg bg-indigo-50 text-indigo-600">
                                        <Activity className="w-4 h-4" />
                                    </span>
                                </div>
                                <div>
                                    <div className="text-xl font-black text-indigo-900 tracking-tight font-mono">
                                        ₹{profitability.ebitda.toLocaleString('en-IN')}
                                    </div>
                                    <div className="text-[11px] text-indigo-700 font-semibold mt-1">
                                        Operating Margin: {profitability.ebitdaMarginPct}%
                                    </div>
                                </div>
                            </div>

                            <div className={`rounded-2xl border p-4 shadow-2xs flex flex-col justify-between ${
                                profitability.profitBeforeTax >= 0
                                    ? 'bg-emerald-50/50 border-emerald-200/80 text-emerald-950'
                                    : 'bg-rose-50/50 border-rose-200/80 text-rose-950'
                            }`}>
                                <div className="flex items-center justify-between text-xs font-semibold mb-2">
                                    <span>Profit Before Tax (PBT)</span>
                                    <span className={`p-1 rounded-lg ${profitability.profitBeforeTax >= 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                                        <ShieldCheck className="w-4 h-4" />
                                    </span>
                                </div>
                                <div>
                                    <div className="text-xl font-black tracking-tight font-mono">
                                        ₹{profitability.profitBeforeTax.toLocaleString('en-IN')}
                                    </div>
                                    <div className="text-[11px] font-bold mt-1">
                                        Net PBT Margin: {profitability.pbtMarginPct}%
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Interactive Schedule III Statement Table for Juniors */}
                        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
                            <div className="px-5 py-4 border-b border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/50">
                                <div>
                                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                        <BarChart3 className="w-4 h-4 text-indigo-600" />
                                        <span>Schedule III Part II Statement of Profit and Loss Particulars</span>
                                    </h3>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        Juniors fill up the amounts &amp; audit remarks against each particular below. Auto-calculates live.
                                    </p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="text-[11px] font-mono text-slate-500 bg-white px-2.5 py-1 rounded-lg border border-slate-200">
                                        Working Paper: {profitability.sourceFilePath || 'Manual / Blank'}
                                    </span>
                                </div>
                            </div>

                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead>
                                        <tr className="bg-slate-100/80 text-slate-700 font-bold border-b border-slate-200">
                                            <th className="py-3 px-4 w-[34%]">Particulars (Schedule III Line Items)</th>
                                            <th className="py-3 px-4 text-center w-[8%]">Note No.</th>
                                            <th className="py-3 px-4 text-right w-[20%]">Current Period Amount (₹)</th>
                                            <th className="py-3 px-4 text-right w-[10%]">% of Revenue</th>
                                            <th className="py-3 px-4 w-[28%]">Audit Vouching &amp; Scrutiny Remarks</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {/* I. Revenue from Operations */}
                                        <tr className="hover:bg-slate-50/60 transition">
                                            <td className="py-3 px-4 font-bold text-slate-900">
                                                I. Revenue from Operations
                                            </td>
                                            <td className="py-3 px-4 text-center font-mono font-bold text-indigo-700">
                                                18
                                            </td>
                                            <td className="py-3 px-4 text-right">
                                                <input
                                                    type="number"
                                                    value={profitability.revenueFromOperations === 0 ? '' : profitability.revenueFromOperations}
                                                    onChange={(e) => handleUpdateProfitabilityItem('revenueFromOperations', e.target.value)}
                                                    placeholder="0.00"
                                                    className="w-full text-right font-mono font-bold text-slate-900 bg-white hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-indigo-500 border border-slate-200 rounded px-2.5 py-1 transition"
                                                />
                                            </td>
                                            <td className="py-3 px-4 text-right font-mono font-bold text-slate-700">
                                                {profitability.revenueFromOperations > 0 ? '100.00%' : '0.00%'}
                                            </td>
                                            <td className="py-3 px-4">
                                                <input
                                                    type="text"
                                                    value={profitability.remarks?.revenue ?? ''}
                                                    onChange={(e) => handleUpdateProfitabilityRemark('revenue', e.target.value)}
                                                    placeholder="Vouching notes..."
                                                    className="w-full text-xs text-slate-700 bg-transparent hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-indigo-500 rounded px-2 py-1 transition border border-transparent hover:border-slate-200"
                                                />
                                            </td>
                                        </tr>

                                        {/* II. Other Income */}
                                        <tr className="hover:bg-slate-50/60 transition">
                                            <td className="py-3 px-4 font-bold text-slate-900">
                                                II. Other Income
                                            </td>
                                            <td className="py-3 px-4 text-center font-mono font-bold text-indigo-700">
                                                19
                                            </td>
                                            <td className="py-3 px-4 text-right">
                                                <input
                                                    type="number"
                                                    value={profitability.otherIncome === 0 ? '' : profitability.otherIncome}
                                                    onChange={(e) => handleUpdateProfitabilityItem('otherIncome', e.target.value)}
                                                    placeholder="0.00"
                                                    className="w-full text-right font-mono font-bold text-slate-900 bg-white hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-indigo-500 border border-slate-200 rounded px-2.5 py-1 transition"
                                                />
                                            </td>
                                            <td className="py-3 px-4 text-right font-mono text-slate-600">
                                                {((profitability.otherIncome / (profitability.revenueFromOperations || 1)) * 100).toFixed(2)}%
                                            </td>
                                            <td className="py-3 px-4">
                                                <input
                                                    type="text"
                                                    value={profitability.remarks?.otherIncome ?? ''}
                                                    onChange={(e) => handleUpdateProfitabilityRemark('otherIncome', e.target.value)}
                                                    placeholder="Vouching notes..."
                                                    className="w-full text-xs text-slate-700 bg-transparent hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-indigo-500 rounded px-2 py-1 transition border border-transparent hover:border-slate-200"
                                                />
                                            </td>
                                        </tr>

                                        {/* III. Total Income */}
                                        <tr className="bg-slate-50 font-black text-slate-900 border-y border-slate-200">
                                            <td className="py-3 px-4">
                                                III. Total Income (I + II)
                                            </td>
                                            <td className="py-3 px-4 text-center">—</td>
                                            <td className="py-3 px-4 text-right font-mono text-[13px] text-blue-900">
                                                ₹{profitability.totalIncome.toLocaleString('en-IN')}
                                            </td>
                                            <td className="py-3 px-4 text-right font-mono">
                                                {((profitability.totalIncome / (profitability.revenueFromOperations || 1)) * 100).toFixed(2)}%
                                            </td>
                                            <td className="py-3 px-4 text-slate-600 font-semibold italic text-[11px]">
                                                [Auto-Sum] Gross turnover &amp; other business receipts recognized
                                            </td>
                                        </tr>

                                        {/* IV. Expenses Category */}
                                        <tr className="bg-slate-100/50 font-bold text-slate-800">
                                            <td colSpan={5} className="py-2.5 px-4 text-xs uppercase tracking-wider text-slate-600">
                                                IV. Expenses (Notes 20 to 25)
                                            </td>
                                        </tr>

                                        {/* Cost of Material Consumed */}
                                        <tr className="hover:bg-slate-50/60 transition">
                                            <td className="py-2.5 px-4 pl-8 text-slate-800 font-medium">
                                                (a) Cost of Material Consumed
                                            </td>
                                            <td className="py-2.5 px-4 text-center font-mono font-bold text-indigo-700">
                                                20
                                            </td>
                                            <td className="py-2.5 px-4 text-right">
                                                <input
                                                    type="number"
                                                    value={profitability.costOfMaterialsConsumed === 0 ? '' : profitability.costOfMaterialsConsumed}
                                                    onChange={(e) => handleUpdateProfitabilityItem('costOfMaterialsConsumed', e.target.value)}
                                                    placeholder="0.00"
                                                    className="w-full text-right font-mono font-semibold text-slate-900 bg-white hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-indigo-500 border border-slate-200 rounded px-2.5 py-1 transition"
                                                />
                                            </td>
                                            <td className="py-2.5 px-4 text-right font-mono text-slate-600">
                                                {profitability.materialConsumptionPct}%
                                            </td>
                                            <td className="py-2.5 px-4">
                                                <input
                                                    type="text"
                                                    value={profitability.remarks?.material ?? ''}
                                                    onChange={(e) => handleUpdateProfitabilityRemark('material', e.target.value)}
                                                    placeholder="Vouching notes..."
                                                    className="w-full text-xs text-slate-700 bg-transparent hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-indigo-500 rounded px-2 py-1 transition border border-transparent hover:border-slate-200"
                                                />
                                            </td>
                                        </tr>

                                        {/* Change in Inventories */}
                                        <tr className="hover:bg-slate-50/60 transition">
                                            <td className="py-2.5 px-4 pl-8 text-slate-800 font-medium">
                                                (b) Change in Inventories of Work in Progress and Finished Goods
                                            </td>
                                            <td className="py-2.5 px-4 text-center font-mono font-bold text-indigo-700">
                                                21
                                            </td>
                                            <td className="py-2.5 px-4 text-right">
                                                <input
                                                    type="number"
                                                    value={profitability.changeInInventories === 0 ? '' : profitability.changeInInventories}
                                                    onChange={(e) => handleUpdateProfitabilityItem('changeInInventories', e.target.value)}
                                                    placeholder="0.00 (negative for accretion)"
                                                    className="w-full text-right font-mono font-semibold text-slate-900 bg-white hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-indigo-500 border border-slate-200 rounded px-2.5 py-1 transition"
                                                />
                                            </td>
                                            <td className="py-2.5 px-4 text-right font-mono text-slate-600">
                                                {((profitability.changeInInventories / (profitability.revenueFromOperations || 1)) * 100).toFixed(2)}%
                                            </td>
                                            <td className="py-2.5 px-4">
                                                <input
                                                    type="text"
                                                    value={profitability.remarks?.inventory ?? ''}
                                                    onChange={(e) => handleUpdateProfitabilityRemark('inventory', e.target.value)}
                                                    placeholder="Vouching notes..."
                                                    className="w-full text-xs text-slate-700 bg-transparent hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-indigo-500 rounded px-2 py-1 transition border border-transparent hover:border-slate-200"
                                                />
                                            </td>
                                        </tr>

                                        {/* Employee Benefit Expenses */}
                                        <tr className="hover:bg-slate-50/60 transition">
                                            <td className="py-2.5 px-4 pl-8 text-slate-800 font-medium">
                                                (c) Employee Benefit Expenses
                                            </td>
                                            <td className="py-2.5 px-4 text-center font-mono font-bold text-indigo-700">
                                                22
                                            </td>
                                            <td className="py-2.5 px-4 text-right">
                                                <input
                                                    type="number"
                                                    value={profitability.employeeBenefitExpenses === 0 ? '' : profitability.employeeBenefitExpenses}
                                                    onChange={(e) => handleUpdateProfitabilityItem('employeeBenefitExpenses', e.target.value)}
                                                    placeholder="0.00"
                                                    className="w-full text-right font-mono font-semibold text-slate-900 bg-white hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-indigo-500 border border-slate-200 rounded px-2.5 py-1 transition"
                                                />
                                            </td>
                                            <td className="py-2.5 px-4 text-right font-mono text-slate-600">
                                                {profitability.employeeCostPct}%
                                            </td>
                                            <td className="py-2.5 px-4">
                                                <input
                                                    type="text"
                                                    value={profitability.remarks?.employee ?? ''}
                                                    onChange={(e) => handleUpdateProfitabilityRemark('employee', e.target.value)}
                                                    placeholder="Vouching notes..."
                                                    className="w-full text-xs text-slate-700 bg-transparent hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-indigo-500 rounded px-2 py-1 transition border border-transparent hover:border-slate-200"
                                                />
                                            </td>
                                        </tr>

                                        {/* Finance Costs */}
                                        <tr className="hover:bg-slate-50/60 transition">
                                            <td className="py-2.5 px-4 pl-8 text-slate-800 font-medium">
                                                (d) Finance Costs
                                            </td>
                                            <td className="py-2.5 px-4 text-center font-mono font-bold text-indigo-700">
                                                23
                                            </td>
                                            <td className="py-2.5 px-4 text-right">
                                                <input
                                                    type="number"
                                                    value={profitability.financeCosts === 0 ? '' : profitability.financeCosts}
                                                    onChange={(e) => handleUpdateProfitabilityItem('financeCosts', e.target.value)}
                                                    placeholder="0.00"
                                                    className="w-full text-right font-mono font-semibold text-slate-900 bg-white hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-indigo-500 border border-slate-200 rounded px-2.5 py-1 transition"
                                                />
                                            </td>
                                            <td className="py-2.5 px-4 text-right font-mono text-slate-600">
                                                {profitability.financeCostPct}%
                                            </td>
                                            <td className="py-2.5 px-4">
                                                <input
                                                    type="text"
                                                    value={profitability.remarks?.finance ?? ''}
                                                    onChange={(e) => handleUpdateProfitabilityRemark('finance', e.target.value)}
                                                    placeholder="Vouching notes..."
                                                    className="w-full text-xs text-slate-700 bg-transparent hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-indigo-500 rounded px-2 py-1 transition border border-transparent hover:border-slate-200"
                                                />
                                            </td>
                                        </tr>

                                        {/* Depreciation and Amortization */}
                                        <tr className="hover:bg-slate-50/60 transition">
                                            <td className="py-2.5 px-4 pl-8 text-slate-800 font-medium">
                                                (e) Depreciation and Amortization Expenses
                                            </td>
                                            <td className="py-2.5 px-4 text-center font-mono font-bold text-indigo-700">
                                                24
                                            </td>
                                            <td className="py-2.5 px-4 text-right">
                                                <input
                                                    type="number"
                                                    value={profitability.depreciationAmortization === 0 ? '' : profitability.depreciationAmortization}
                                                    onChange={(e) => handleUpdateProfitabilityItem('depreciationAmortization', e.target.value)}
                                                    placeholder="0.00"
                                                    className="w-full text-right font-mono font-semibold text-slate-900 bg-white hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-indigo-500 border border-slate-200 rounded px-2.5 py-1 transition"
                                                />
                                            </td>
                                            <td className="py-2.5 px-4 text-right font-mono text-slate-600">
                                                {((profitability.depreciationAmortization / (profitability.revenueFromOperations || 1)) * 100).toFixed(2)}%
                                            </td>
                                            <td className="py-2.5 px-4">
                                                <input
                                                    type="text"
                                                    value={profitability.remarks?.depreciation ?? ''}
                                                    onChange={(e) => handleUpdateProfitabilityRemark('depreciation', e.target.value)}
                                                    placeholder="Vouching notes..."
                                                    className="w-full text-xs text-slate-700 bg-transparent hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-indigo-500 rounded px-2 py-1 transition border border-transparent hover:border-slate-200"
                                                />
                                            </td>
                                        </tr>

                                        {/* Other Expenses */}
                                        <tr className="hover:bg-slate-50/60 transition">
                                            <td className="py-2.5 px-4 pl-8 text-slate-800 font-medium">
                                                (f) Other Expenses
                                            </td>
                                            <td className="py-2.5 px-4 text-center font-mono font-bold text-indigo-700">
                                                25
                                            </td>
                                            <td className="py-2.5 px-4 text-right">
                                                <input
                                                    type="number"
                                                    value={profitability.otherExpenses === 0 ? '' : profitability.otherExpenses}
                                                    onChange={(e) => handleUpdateProfitabilityItem('otherExpenses', e.target.value)}
                                                    placeholder="0.00"
                                                    className="w-full text-right font-mono font-semibold text-slate-900 bg-white hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-indigo-500 border border-slate-200 rounded px-2.5 py-1 transition"
                                                />
                                            </td>
                                            <td className="py-2.5 px-4 text-right font-mono text-slate-600">
                                                {((profitability.otherExpenses / (profitability.revenueFromOperations || 1)) * 100).toFixed(2)}%
                                            </td>
                                            <td className="py-2.5 px-4">
                                                <input
                                                    type="text"
                                                    value={profitability.remarks?.otherExpenses ?? ''}
                                                    onChange={(e) => handleUpdateProfitabilityRemark('otherExpenses', e.target.value)}
                                                    placeholder="Vouching notes..."
                                                    className="w-full text-xs text-slate-700 bg-transparent hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-indigo-500 rounded px-2 py-1 transition border border-transparent hover:border-slate-200"
                                                />
                                            </td>
                                        </tr>

                                        {/* Total Expenses */}
                                        <tr className="bg-slate-50 font-black text-slate-900 border-y border-slate-200">
                                            <td className="py-3 px-4">
                                                Total Expenses (a to f)
                                            </td>
                                            <td className="py-3 px-4 text-center">—</td>
                                            <td className="py-3 px-4 text-right font-mono text-[13px] text-slate-900">
                                                ₹{profitability.totalExpenses.toLocaleString('en-IN')}
                                            </td>
                                            <td className="py-3 px-4 text-right font-mono">
                                                {((profitability.totalExpenses / (profitability.revenueFromOperations || 1)) * 100).toFixed(2)}%
                                            </td>
                                            <td className="py-3 px-4 text-slate-600 font-semibold italic text-[11px]">
                                                [Auto-Sum] Total operational, finance &amp; depreciation charges
                                            </td>
                                        </tr>

                                        {/* V. Profit / (Loss) Before Tax */}
                                        <tr className={`font-black border-t-2 ${
                                            profitability.profitBeforeTax >= 0
                                                ? 'bg-emerald-50/80 text-emerald-950 border-emerald-400'
                                                : 'bg-rose-50/80 text-rose-950 border-rose-400'
                                        }`}>
                                            <td className="py-3.5 px-4 text-sm">
                                                V. Profit / (Loss) Before Tax (III - Total Expenses)
                                            </td>
                                            <td className="py-3.5 px-4 text-center font-mono">
                                                PBT
                                            </td>
                                            <td className="py-3.5 px-4 text-right font-mono text-base">
                                                ₹{profitability.profitBeforeTax.toLocaleString('en-IN')}
                                            </td>
                                            <td className="py-3.5 px-4 text-right font-mono">
                                                {profitability.pbtMarginPct}%
                                            </td>
                                            <td className="py-3.5 px-4 font-bold text-xs">
                                                Statutory net profit before provision for income tax
                                            </td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* Schedule III Notes Guidance Dropdown Feature (Hidden by Default) */}
                        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden transition-all">
                            <button
                                type="button"
                                onClick={() => setShowNotesGuidance(prev => !prev)}
                                className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50/80 transition cursor-pointer"
                            >
                                <div className="flex items-center gap-2.5">
                                    <div className="p-1.5 rounded-lg bg-indigo-50 text-indigo-600">
                                        <FileText className="w-4 h-4" />
                                    </div>
                                    <div>
                                        <span className="text-sm font-bold text-slate-900 block">
                                            Schedule III Part II Notes Guidance for Junior Auditors
                                        </span>
                                        <span className="text-[11px] text-slate-500">
                                            Click to {showNotesGuidance ? 'collapse & hide' : 'expand & view'} reference definitions for Notes 18 to 25
                                        </span>
                                    </div>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-semibold text-slate-500">
                                        {showNotesGuidance ? 'Hide Notes Guidance' : 'Show Notes Guidance (8 Notes)'}
                                    </span>
                                    {showNotesGuidance ? (
                                        <ChevronDown className="w-4 h-4 text-slate-500" />
                                    ) : (
                                        <ChevronRight className="w-4 h-4 text-slate-500" />
                                    )}
                                </div>
                            </button>

                            {showNotesGuidance && (
                                <div className="p-5 pt-2 border-t border-slate-100 animate-in fade-in-50 duration-150">
                                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs text-slate-600">
                                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                                            <span className="font-bold text-slate-900 block">Note 18: Revenue from Operations</span>
                                            <span>Sale of products, contract services, project execution receipts minus GST, matched with GSTR-1 &amp; Sales Register.</span>
                                        </div>
                                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                                            <span className="font-bold text-slate-900 block">Note 19: Other Income</span>
                                            <span>Bank FD interest, interest on income tax refund, scrap sales, dividend receipts, verified with Form 26AS/AIS.</span>
                                        </div>
                                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                                            <span className="font-bold text-slate-900 block">Note 20: Cost of Material</span>
                                            <span>Opening stock of raw materials + inward purchases during period - closing stock. Reconciled with GSTR-2B.</span>
                                        </div>
                                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                                            <span className="font-bold text-slate-900 block">Note 21: Change in Inventories</span>
                                            <span>Opening WIP/FG minus closing WIP/FG. Positive means consumption; negative (bracketed) means production accretion.</span>
                                        </div>
                                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                                            <span className="font-bold text-slate-900 block">Note 22: Employee Benefits</span>
                                            <span>Gross salaries, wages, bonus, staff welfare, employer PF &amp; ESIC contribution, verified with timely deposit dates.</span>
                                        </div>
                                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                                            <span className="font-bold text-slate-900 block">Note 23: Finance Costs</span>
                                            <span>Term loan interest, working capital CC interest, processing fees, LC charges, cross-verified with bank loan statements.</span>
                                        </div>
                                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                                            <span className="font-bold text-slate-900 block">Note 24: Depreciation</span>
                                            <span>Depreciation on tangible assets and amortization of intangible assets as per Companies Act 2013 Schedule II useful lives.</span>
                                        </div>
                                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                                            <span className="font-bold text-slate-900 block">Note 25: Other Expenses</span>
                                            <span>Rent, rates, audit fees, site running overheads, insurance, professional charges, check u/s 40A(3) for cash payments &gt; ₹10k.</span>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Analytical Financial Ratios & Benchmark Comparison */}
                        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-5">
                            <h3 className="text-sm font-bold text-slate-900 mb-4 flex items-center gap-2">
                                <Percent className="w-4 h-4 text-indigo-600" />
                                <span>Key Financial Ratios &amp; Statutory Analytical Review</span>
                            </h3>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1">
                                    <div className="text-xs font-semibold text-slate-500">Operating Margin (EBITDA / Revenue)</div>
                                    <div className="text-lg font-black font-mono text-indigo-700">{profitability.ebitdaMarginPct}%</div>
                                    <div className="text-[11px] text-slate-500">Benchmark: 8-12% for infrastructure contracts</div>
                                </div>

                                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1">
                                    <div className="text-xs font-semibold text-slate-500">Net PBT Margin (PBT / Revenue)</div>
                                    <div className="text-lg font-black font-mono text-emerald-700">{profitability.pbtMarginPct}%</div>
                                    <div className="text-[11px] text-slate-500">Statutory earnings before tax provision</div>
                                </div>

                                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1">
                                    <div className="text-xs font-semibold text-slate-500">Material Cost Ratio (Note 20 / Revenue)</div>
                                    <div className="text-lg font-black font-mono text-blue-700">{profitability.materialConsumptionPct}%</div>
                                    <div className="text-[11px] text-slate-500">Direct contract consumption intensity</div>
                                </div>

                                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1">
                                    <div className="text-xs font-semibold text-slate-500">Employee Cost Ratio (Note 22 / Revenue)</div>
                                    <div className="text-lg font-black font-mono text-amber-700">{profitability.employeeCostPct}%</div>
                                    <div className="text-[11px] text-slate-500">Staff, labor wages &amp; statutory welfare</div>
                                </div>
                            </div>
                        </div>
                    </div>
    </>
  );
}
