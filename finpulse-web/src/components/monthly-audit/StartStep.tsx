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
import { MONTHS, PERIOD_PRESETS } from '@/pages/MonthlyAuditSuite';
// Parent state and handlers, passed through unchanged. Tightened in phase 50.7.
export interface StartStepProps {
  auditHeader: any;
  availableSeniorOptions: any;
  customSeniorName: any;
  handleAddTeamMember: any;
  handleApplyPreset: any;
  handleRemoveTeamMember: any;
  handleToggleMonthInMultiMode: any;
  handleUpdateTeamMember: any;
  isJuniorAllowedToEdit: any;
  normalizedTeamMembers: any;
  observations: any;
  selectedFy: any;
  selectedMonth: any;
  selectedSenior: any;
  setActiveTab: any;
  setAuditHeader: any;
  setCustomSeniorName: any;
  setSelectedMonth: any;
  setSelectedSenior: any;
}

export default function StartStep({ auditHeader, availableSeniorOptions, customSeniorName, handleAddTeamMember, handleApplyPreset, handleRemoveTeamMember, handleToggleMonthInMultiMode, handleUpdateTeamMember, isJuniorAllowedToEdit, normalizedTeamMembers, observations, selectedFy, selectedMonth, selectedSenior, setActiveTab, setAuditHeader, setCustomSeniorName, setSelectedMonth, setSelectedSenior }: StartStepProps) {
  return (
    <>
                    <div className="space-y-5">
                        {/* ─── 1. AUDITOR DETAILS & ENGAGEMENT PROFILE (Form-like Structure) ─── */}
                        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5">
                            <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                                <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                                    <Building2 className="w-4 h-4 text-indigo-600" />
                                    <span>1. Auditor Details &amp; Engagement Profile</span>
                                </h2>
                                <span className="text-[11px] font-mono text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-200 font-bold uppercase tracking-wider">
                                    ICAI Standards (SA 210 / SQC-1)
                                </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                                <div>
                                    <label className="block text-slate-600 font-semibold mb-1.5">Engagement Article / Auditor</label>
                                    <input
                                        type="text"
                                        disabled={!isJuniorAllowedToEdit}
                                        value={auditHeader.auditorName || ''}
                                        onChange={(e) => setAuditHeader(prev => ({ ...prev, auditorName: e.target.value }))}
                                        className="w-full bg-slate-50 hover:bg-white focus:bg-white text-slate-900 font-medium border border-slate-200 rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition"
                                        placeholder="Engagement Article Assistant Name"
                                    />
                                </div>

                                <div>
                                    <label className="block text-slate-600 font-semibold mb-1.5">Chartered Accountants Firm Name</label>
                                    <input
                                        type="text"
                                        disabled={!isJuniorAllowedToEdit}
                                        value={auditHeader.firmName || ''}
                                        onChange={(e) => setAuditHeader(prev => ({ ...prev, firmName: e.target.value }))}
                                        className="w-full bg-slate-50 hover:bg-white focus:bg-white text-slate-900 font-medium border border-slate-200 rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition"
                                        placeholder="e.g. Chartered Accountants Firm Name"
                                    />
                                </div>

                                <div>
                                    <label className="block text-slate-600 font-semibold mb-1.5">Firm Registration No. (FRN)</label>
                                    <input
                                        type="text"
                                        disabled={!isJuniorAllowedToEdit}
                                        value={auditHeader.firmRegistrationNo || ''}
                                        onChange={(e) => setAuditHeader(prev => ({ ...prev, firmRegistrationNo: e.target.value }))}
                                        className="w-full bg-slate-50 hover:bg-white focus:bg-white text-slate-900 font-mono font-medium border border-slate-200 rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition"
                                        placeholder="e.g. 123456W"
                                    />
                                </div>

                                <div>
                                    <label className="block text-slate-600 font-semibold mb-1.5">Audit Engagement Type</label>
                                    <select
                                        disabled={!isJuniorAllowedToEdit}
                                        value={auditHeader.auditType}
                                        onChange={(e) => setAuditHeader(prev => ({ ...prev, auditType: e.target.value }))}
                                        className="w-full bg-slate-50 hover:bg-white focus:bg-white text-slate-900 font-medium border border-slate-200 rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition cursor-pointer"
                                    >
                                        <option value="Monthly Statutory Audit">Monthly Statutory Audit</option>
                                        <option value="Concurrent Audit">Concurrent Audit</option>
                                        <option value="Internal Audit">Internal Audit</option>
                                        <option value="Quarterly Review">Quarterly Review</option>
                                        <option value="GST Verification &amp; Reco">GST Verification &amp; Reco</option>
                                        <option value="Tax Audit Pre-Scrutiny">Tax Audit Pre-Scrutiny</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-slate-600 font-semibold mb-1.5">Engagement Ref / UDIN</label>
                                    <input
                                        type="text"
                                        disabled={!isJuniorAllowedToEdit}
                                        value={auditHeader.engagementRef || ''}
                                        onChange={(e) => setAuditHeader(prev => ({ ...prev, engagementRef: e.target.value }))}
                                        className="w-full bg-slate-50 hover:bg-white focus:bg-white text-slate-900 font-mono font-medium border border-slate-200 rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition"
                                        placeholder="e.g. EL/2026-27/01 or UDIN"
                                    />
                                </div>

                                <div>
                                    <label className="block text-slate-600 font-semibold mb-1.5">Fieldwork Start Date</label>
                                    <input
                                        type="date"
                                        disabled={!isJuniorAllowedToEdit}
                                        value={auditHeader.auditStartDate || ''}
                                        onChange={(e) => setAuditHeader(prev => ({ ...prev, auditStartDate: e.target.value }))}
                                        className="w-full bg-slate-50 hover:bg-white focus:bg-white text-slate-900 font-medium border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition"
                                    />
                                </div>

                                <div>
                                    <label className="block text-slate-600 font-semibold mb-1.5">Fieldwork End Date</label>
                                    <input
                                        type="date"
                                        disabled={!isJuniorAllowedToEdit}
                                        value={auditHeader.auditEndDate || ''}
                                        onChange={(e) => setAuditHeader(prev => ({ ...prev, auditEndDate: e.target.value }))}
                                        className="w-full bg-slate-50 hover:bg-white focus:bg-white text-slate-900 font-medium border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition"
                                    />
                                </div>
                            </div>

                            {/* ─── DESIGNATED SENIOR CA REVIEWER (MAKER-CHECKER ASSIGNMENT) ─── */}
                            <div className="mt-5 p-4 rounded-xl border border-indigo-200/90 bg-slate-50 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                                        <ShieldCheck className="w-5 h-5" />
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                                                Designated Senior Reviewer (Maker-Checker Assignment)
                                            </h3>
                                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 border border-indigo-200">
                                                Strict Exclusivity
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-slate-500 mt-0.5">
                                            When submitted, this review request routes <strong>strictly and exclusively</strong> to this Senior Partner's review queue.
                                        </p>
                                    </div>
                                </div>

                                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full md:w-auto">
                                    <select
                                        disabled={!isJuniorAllowedToEdit}
                                        value={selectedSenior}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            setSelectedSenior(val);
                                            setAuditHeader(prev => ({ ...prev, reviewedBy: val }));
                                        }}
                                        className="bg-white border-2 border-indigo-300 text-slate-900 font-bold text-xs rounded-xl px-3.5 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer shadow-2xs min-w-0 sm:min-w-[260px] disabled:cursor-not-allowed"
                                        title="Select which Senior CA Partner will review and sign-off on this monthly audit"
                                    >
                                        {availableSeniorOptions.length > 0 ? (
                                            availableSeniorOptions.map((opt) => (
                                                <option key={opt} value={opt}>{opt}</option>
                                            ))
                                        ) : (
                                            <option value="" disabled>-- No Senior Auditors Configured --</option>
                                        )}
                                        <option value="__custom__">➕ Other Senior Partner...</option>
                                    </select>

                                    {selectedSenior === '__custom__' && (
                                        <input
                                            type="text"
                                            disabled={!isJuniorAllowedToEdit}
                                            value={customSeniorName}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setCustomSeniorName(val);
                                                setAuditHeader(prev => ({ ...prev, reviewedBy: val }));
                                            }}
                                            placeholder="Enter Senior Partner Name..."
                                            className="bg-white border border-indigo-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 min-w-0 sm:min-w-[200px]"
                                        />
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* ─── AUDIT ENGAGEMENT TEAM ROSTER & FIELDWORK ALLOCATION ─── */}
                        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5">
                            <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                                <div className="flex items-center gap-2">
                                    <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                                        <Users className="w-4 h-4 text-indigo-600" />
                                        <span>Audit Engagement Team &amp; Fieldwork Allocation</span>
                                    </h2>
                                    <span className="text-[10px] font-mono font-bold bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full border border-indigo-200">
                                        {normalizedTeamMembers.length} Members
                                    </span>
                                </div>

                                {isJuniorAllowedToEdit && (
                                    <button
                                        type="button"
                                        onClick={handleAddTeamMember}
                                        className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs rounded-xl border border-indigo-200 transition cursor-pointer shadow-2xs"
                                    >
                                        <Plus className="w-3.5 h-3.5" />
                                        <span>Add Team Member</span>
                                    </button>
                                )}
                            </div>

                            <div className="overflow-x-auto rounded-xl border border-slate-200">
                                <table className="w-full text-left text-xs">
                                    <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[11px] border-b border-slate-200">
                                        <tr>
                                            <th className="py-2.5 px-3 w-12 text-center">#</th>
                                            <th className="py-2.5 px-3 w-64">Team Member Name</th>
                                            <th className="py-2.5 px-3 w-56">Engagement Role</th>
                                            <th className="py-2.5 px-3">Assigned Audit Areas</th>
                                            <th className="py-2.5 px-3 w-16 text-center">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {normalizedTeamMembers.map((member, idx) => (
                                            <tr key={member.id || idx} className="hover:bg-slate-50/80 transition-colors">
                                                <td className="py-2.5 px-3 text-center text-slate-500 font-mono font-bold">
                                                    {idx + 1}
                                                </td>
                                                <td className="py-2.5 px-3">
                                                    <input
                                                        type="text"
                                                        disabled={!isJuniorAllowedToEdit}
                                                        value={member.name}
                                                        onChange={(e) => handleUpdateTeamMember(idx, 'name', e.target.value)}
                                                        placeholder="e.g. Article Assistant / Team Member Name"
                                                        className="w-full bg-transparent hover:bg-slate-50 focus:bg-white text-slate-900 font-semibold border border-transparent focus:border-indigo-400 rounded-lg px-2 py-1 text-xs outline-none transition"
                                                    />
                                                </td>
                                                <td className="py-2.5 px-3">
                                                    <select
                                                        disabled={!isJuniorAllowedToEdit}
                                                        value={member.role}
                                                        onChange={(e) => handleUpdateTeamMember(idx, 'role', e.target.value)}
                                                        className="w-full bg-slate-50 hover:bg-white focus:bg-white text-slate-800 font-medium border border-slate-200 rounded-lg px-2 py-1 text-xs outline-none focus:border-indigo-500 transition cursor-pointer"
                                                    >
                                                        <option value="Engagement Partner">Engagement Partner</option>
                                                        <option value="Senior CA Reviewer">Senior CA Reviewer</option>
                                                        <option value="Lead Article Assistant">Lead Article Assistant</option>
                                                        <option value="Audit Assistant">Audit Assistant</option>
                                                        <option value="Tax / GST Specialist">Tax / GST Specialist</option>
                                                        <option value="IT Systems Auditor">IT Systems Auditor</option>
                                                    </select>
                                                </td>
                                                <td className="py-2.5 px-3">
                                                    <input
                                                        type="text"
                                                        disabled={!isJuniorAllowedToEdit}
                                                        value={member.assignedAreas || ''}
                                                        onChange={(e) => handleUpdateTeamMember(idx, 'assignedAreas', e.target.value)}
                                                        placeholder="e.g. Sales Reco, Purchase & 2B Matching, BRS, Labor Laws"
                                                        className="w-full bg-transparent hover:bg-slate-50 focus:bg-white text-slate-700 border border-transparent focus:border-indigo-400 rounded-lg px-2 py-1 text-xs outline-none transition"
                                                    />
                                                </td>
                                                <td className="py-2.5 px-3 text-center">
                                                    {isJuniorAllowedToEdit && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleRemoveTeamMember(idx)}
                                                            className="p-1 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                                            title="Remove Team Member"
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                        </button>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>

                            <div className="mt-3 bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-[11px] text-slate-600 flex items-start gap-2">
                                <UserCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                                <div>
                                    <strong className="text-slate-800">Maker-Checker Operational Hierarchy:</strong> Article assistants and junior audit team members populate substantive evidence, register verifications, and draft observations. Senior CA Reviewers and Engagement Partners verify audit findings, approve sign-offs, or request revisions before report release to the client.
                                </div>
                            </div>
                        </div>

                        {/* ─── 2. AUDIT PERIOD MODE & COVERED MONTHS CONFIGURATION ─── */}
                        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5">
                            <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                                <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                                    <Calendar className="w-4 h-4 text-indigo-600" />
                                    <span>2. Audit Period Mode &amp; Covered Months Configuration</span>
                                </h2>
                                <span className={`text-[11px] font-mono px-2.5 py-1 rounded-lg border font-bold uppercase tracking-wider ${
                                    auditHeader.periodMode === 'multiple'
                                        ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                        : 'bg-blue-50 text-blue-700 border-blue-200'
                                }`}>
                                    {auditHeader.periodMode === 'multiple' ? 'Multi-Month Audit' : 'Single Month Audit'}
                                </span>
                            </div>

                            {/* Mode Selection Cards */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setAuditHeader(prev => ({
                                            ...prev,
                                            periodMode: 'single',
                                            selectedMonths: [selectedMonth]
                                        }));
                                    }}
                                    className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                                        (auditHeader.periodMode || 'single') === 'single'
                                            ? 'bg-indigo-50/70 border-indigo-300 ring-2 ring-indigo-500/20 shadow-xs'
                                            : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                                    }`}
                                >
                                    <div className="flex items-center justify-between mb-1.5">
                                        <span className="font-bold text-xs text-slate-900 flex items-center gap-2">
                                            <Calendar className="w-4 h-4 text-indigo-600" />
                                            <span>Mode 1: Single Month Audit</span>
                                        </span>
                                        {(auditHeader.periodMode || 'single') === 'single' && (
                                            <span className="w-2 h-2 rounded-full bg-indigo-600" />
                                        )}
                                    </div>
                                    <p className="text-[11px] text-slate-500 leading-relaxed">
                                        In-depth monthly statutory audit focusing on one specific calendar month ({selectedMonth} {selectedFy}) with detailed voucher and register sampling.
                                    </p>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => {
                                        setAuditHeader(prev => ({
                                            ...prev,
                                            periodMode: 'multiple',
                                            selectedMonths: prev.selectedMonths && prev.selectedMonths.length > 0 ? prev.selectedMonths : [selectedMonth]
                                        }));
                                    }}
                                    className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                                        auditHeader.periodMode === 'multiple'
                                            ? 'bg-indigo-50/70 border-indigo-300 ring-2 ring-indigo-500/20 shadow-xs'
                                            : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                                    }`}
                                >
                                    <div className="flex items-center justify-between mb-1.5">
                                        <span className="font-bold text-xs text-slate-900 flex items-center gap-2">
                                            <Layers className="w-4 h-4 text-indigo-600" />
                                            <span>Mode 2: Multiple Months Audit</span>
                                        </span>
                                        {auditHeader.periodMode === 'multiple' && (
                                            <span className="w-2 h-2 rounded-full bg-indigo-600" />
                                        )}
                                    </div>
                                    <p className="text-[11px] text-slate-500 leading-relaxed">
                                        Consolidated audit review across a custom multi-month period (e.g. Q1, Q2, H1, or custom months) consolidating turnover, returns, and compliance.
                                    </p>
                                </button>
                            </div>

                            {/* Single Month Configuration */}
                            {(auditHeader.periodMode || 'single') === 'single' ? (
                                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                                    <div className="flex items-center justify-between flex-wrap gap-2">
                                        <span className="text-xs font-bold text-slate-700">Select Audit Month:</span>
                                        <span className="text-xs font-mono font-bold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded border border-indigo-200">
                                            Active Scope: {selectedMonth} FY {selectedFy}
                                        </span>
                                    </div>

                                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
                                        {MONTHS.map(m => {
                                            const isSelected = selectedMonth === m;
                                            return (
                                                <button
                                                    key={m}
                                                    type="button"
                                                    onClick={() => {
                                                        setSelectedMonth(m);
                                                        setAuditHeader(prev => ({
                                                            ...prev,
                                                            periodMode: 'single',
                                                            selectedMonths: [m]
                                                        }));
                                                    }}
                                                    className={`py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-between cursor-pointer ${
                                                        isSelected
                                                            ? 'bg-indigo-600 text-white shadow-xs'
                                                            : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200'
                                                    }`}
                                                >
                                                    <span>{m}</span>
                                                    {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            ) : (
                                /* Multiple Months Configuration */
                                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-4">
                                    {/* Quick Presets */}
                                    <div>
                                        <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-2">
                                            Quick Period Presets:
                                        </span>
                                        <div className="flex items-center gap-2 flex-wrap">
                                            {PERIOD_PRESETS.map(preset => (
                                                <button
                                                    key={preset.label}
                                                    type="button"
                                                    onClick={() => handleApplyPreset(preset.months, preset.label)}
                                                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 transition cursor-pointer shadow-2xs"
                                                >
                                                    {preset.label}
                                                </button>
                                            ))}
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setAuditHeader(prev => ({
                                                        ...prev,
                                                        selectedMonths: [...MONTHS]
                                                    }));
                                                    toast.info('All 12 months selected in audit scope');
                                                }}
                                                className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 transition cursor-pointer shadow-2xs"
                                            >
                                                Select All (12M)
                                            </button>
                                        </div>
                                    </div>

                                    {/* Interactive Month Checklist Pills */}
                                    <div>
                                        <div className="flex items-center justify-between mb-2">
                                            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                                Select Months in Scope (Click to Toggle):
                                            </span>
                                            <span className="text-xs font-mono font-bold text-indigo-700 bg-indigo-100 px-2 py-0.5 rounded">
                                                {(auditHeader.selectedMonths || []).length} of 12 Months Selected
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
                                            {MONTHS.map(m => {
                                                const isChecked = (auditHeader.selectedMonths || []).includes(m);
                                                return (
                                                    <button
                                                        key={m}
                                                        type="button"
                                                        onClick={() => handleToggleMonthInMultiMode(m)}
                                                        className={`py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-between cursor-pointer border ${
                                                            isChecked
                                                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                                                : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                                                        }`}
                                                    >
                                                        <span>{m}</span>
                                                        <span className={`w-4 h-4 rounded flex items-center justify-center ${
                                                            isChecked ? 'bg-white/20 text-slate-900' : 'border border-slate-300'
                                                        }`}>
                                                            {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    {/* Multi-Month Scope Summary Badge Card */}
                                    <div className="bg-white border border-indigo-200 rounded-xl p-3 flex items-center justify-between flex-wrap gap-2">
                                        <div className="flex items-center gap-2">
                                            <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600 shrink-0">
                                                <Calendar className="w-4 h-4" />
                                            </div>
                                            <div>
                                                <div className="text-xs font-bold text-slate-900">
                                                    {(auditHeader.selectedMonths || []).length} Months Covered in Multi-Month Audit
                                                </div>
                                                <div className="text-[11px] font-mono text-slate-500">
                                                    Scope: {(auditHeader.selectedMonths || []).join(', ') || 'No months selected'} (FY {selectedFy})
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* 3. 4 Core Registers Vouching Scope Quick Access Banner */}
                        <div className="p-5 rounded-2xl border border-indigo-200/80 bg-slate-50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-2xs">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                                    <Layers className="w-5 h-5" />
                                </div>
                                <div>
                                    <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                                        <span>3. 4 Core Registers Vouching Scope Checklist</span>
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 border border-indigo-200">
                                            SA 530
                                        </span>
                                    </h3>
                                    <p className="text-[11px] text-slate-500 mt-0.5">
                                        Vouching scope and audit sampling framework shifted to <strong>Audit Sections &amp; Workings</strong> for focused working paper execution.
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setActiveTab('vouching')}
                                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs transition cursor-pointer flex items-center gap-1.5 shrink-0"
                            >
                                <span>Open Vouching Scope</span>
                                <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>
    </>
  );
}
