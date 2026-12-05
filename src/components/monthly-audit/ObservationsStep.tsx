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
import CollapsibleDescription from './CollapsibleDescription';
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
export interface ObservationsStepProps {
  handleAddObservation: any;
  handleDeleteObservation: any;
  handlePromoteToPendingPoint: any;
  handleUpdateObservationResponse: any;
  isJuniorAllowedToEdit: any;
  newObs: any;
  observations: any;
  setNewObs: any;
}

export default function ObservationsStep({ handleAddObservation, handleDeleteObservation, handlePromoteToPendingPoint, handleUpdateObservationResponse, isJuniorAllowedToEdit, newObs, observations, setNewObs }: ObservationsStepProps) {
  return (
    <>
                    <div className="space-y-4">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                            <div>
                                <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                    Observations recorded
                                </h2>
                            </div>

                            {/* Observation KPI Badges */}
                            <div className="flex items-center gap-1.5 flex-wrap text-xs">
                                <span className="px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700 font-bold border border-slate-200">
                                    Total: {observations.length}
                                </span>
                                {observations.filter(o => o.severity === 'Critical').length > 0 && (
                                    <span className="px-2.5 py-1 rounded-xl bg-rose-50 text-rose-700 font-bold border border-rose-200">
                                        Critical: {observations.filter(o => o.severity === 'Critical').length}
                                    </span>
                                )}
                                {observations.filter(o => o.severity === 'High').length > 0 && (
                                    <span className="px-2.5 py-1 rounded-xl bg-orange-50 text-orange-700 font-bold border border-orange-200">
                                        High: {observations.filter(o => o.severity === 'High').length}
                                    </span>
                                )}
                                {observations.filter(o => o.severity === 'Medium').length > 0 && (
                                    <span className="px-2.5 py-1 rounded-xl bg-amber-50 text-amber-700 font-bold border border-amber-200">
                                        Medium: {observations.filter(o => o.severity === 'Medium').length}
                                    </span>
                                )}
                                {observations.reduce((acc, o) => acc + (Number(o.financialExposure) || 0), 0) > 0 && (
                                    <span className="px-2.5 py-1 rounded-xl bg-rose-100/70 text-rose-900 font-mono font-bold border border-rose-300">
                                        Total Exposure: ₹{observations.reduce((acc, o) => acc + (Number(o.financialExposure) || 0), 0).toLocaleString('en-IN')}
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* ─── Horizontal Line Data Entry Bar (No Popup, Direct Inline Input) ─── */}
                        {isJuniorAllowedToEdit ? (
                            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 space-y-3 transition">
                                <div className="flex items-center justify-between text-xs">
                                    <div className="flex items-center gap-2">
                                        <div className="p-1 rounded-md bg-indigo-50 text-indigo-700">
                                            <AlertTriangle className="w-4 h-4" />
                                        </div>
                                        <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                                            Record observation
                                        </span>
                                    </div>
                                    <span className="text-[11px] text-slate-500 font-medium hidden sm:inline">
                                        Press <strong className="text-slate-700">Enter</strong> to record
                                    </span>
                                </div>

                                {/* The Horizontal Line Input Form */}
                                <form
                                    onSubmit={(e) => {
                                        e.preventDefault();
                                        handleAddObservation();
                                    }}
                                    className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-12 gap-2 items-end"
                                >
                                    {/* 1. Section (lg:col-span-2) */}
                                    <div className="lg:col-span-3 space-y-1">
                                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                            Section / Area
                                        </label>
                                        <select
                                            value={newObs.sectionKey}
                                            onChange={(e) => setNewObs(prev => ({ ...prev, sectionKey: e.target.value }))}
                                            className="w-full bg-slate-50 hover:bg-slate-100/80 focus:bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs text-slate-900 font-medium focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition cursor-pointer"
                                        >
                                            <option value="sales">3.1 Sales (Reco R1)</option>
                                            <option value="purchase">3.2 Purchase (Reco 2B)</option>
                                            <option value="journal">3.3 TDS Working</option>
                                            <option value="bank">3.4 Bank &amp; Loans</option>
                                            <option value="roc">3.5 ROC Charges</option>
                                            <option value="cash">3.6 Cash &amp; Fixed Assets</option>
                                            <option value="labor">4.1 Labor Compliances</option>
                                            <option value="general">4.2 General / Governance</option>
                                        </select>
                                    </div>

                                    {/* 2. Severity (lg:col-span-1) */}
                                    <div className="lg:col-span-2 space-y-1">
                                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                            Severity
                                        </label>
                                        <select
                                            value={newObs.severity}
                                            onChange={(e) => setNewObs(prev => ({ ...prev, severity: e.target.value as any }))}
                                            className={`w-full border rounded-xl px-2 py-2 text-xs font-bold focus:outline-none transition cursor-pointer ${
                                                newObs.severity === 'Critical' ? 'bg-rose-50 text-rose-700 border-rose-300' :
                                                newObs.severity === 'High' ? 'bg-orange-50 text-orange-700 border-orange-300' :
                                                newObs.severity === 'Medium' ? 'bg-amber-50 text-amber-700 border-amber-300' :
                                                'bg-emerald-50 text-emerald-700 border-emerald-300'
                                            }`}
                                        >
                                            <option value="Critical">Critical</option>
                                            <option value="High">High</option>
                                            <option value="Medium">Medium</option>
                                            <option value="Low">Low</option>
                                        </select>
                                    </div>

                                    {/* 3. Title (lg:col-span-3) */}
                                    <div className="lg:col-span-7 space-y-1">
                                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                            Observation Title <span className="text-rose-500">*</span>
                                        </label>
                                        <input
                                            type="text"
                                            value={newObs.title}
                                            onChange={(e) => setNewObs(prev => ({ ...prev, title: e.target.value }))}
                                            placeholder="e.g. Ineligible ITC on motor car / Missing GSTIN..."
                                            className="w-full bg-slate-50 hover:bg-slate-100/80 focus:bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs text-slate-900 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition"
                                        />
                                    </div>

                                    {/* 4. Description (lg:col-span-3) */}
                                    <div className="lg:col-span-6 space-y-1">
                                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                            Finding Details / Description
                                        </label>
                                        <input
                                            type="text"
                                            value={newObs.description}
                                            onChange={(e) => setNewObs(prev => ({ ...prev, description: e.target.value }))}
                                            placeholder="Specific voucher, contravention or shortfall detail..."
                                            className="w-full bg-slate-50 hover:bg-slate-100/80 focus:bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs text-slate-900 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition"
                                        />
                                    </div>

                                    {/* 5. Financial Exposure (lg:col-span-1) */}
                                    <div className="lg:col-span-2 space-y-1">
                                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                            Exposure (₹)
                                        </label>
                                        <input
                                            type="number"
                                            value={newObs.financialExposure || ''}
                                            onChange={(e) => setNewObs(prev => ({ ...prev, financialExposure: Number(e.target.value) || 0 }))}
                                            placeholder="0"
                                            className="w-full bg-slate-50 hover:bg-slate-100/80 focus:bg-white border border-slate-200 rounded-xl px-2 py-2 text-xs text-slate-900 font-mono text-right focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                        />
                                    </div>

                                    {/* 6. Recommendation + Add Button (lg:col-span-2) */}
                                    <div className="lg:col-span-4 space-y-1">
                                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                            Suggested Action / Reco
                                        </label>
                                        <div className="flex items-center gap-1.5">
                                            <input
                                                type="text"
                                                value={newObs.auditorRecommendation}
                                                onChange={(e) => setNewObs(prev => ({ ...prev, auditorRecommendation: e.target.value }))}
                                                placeholder="Action recommended..."
                                                className="w-full bg-slate-50 hover:bg-slate-100/80 focus:bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs text-slate-900 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition"
                                            />
                                            <button
                                                type="submit"
                                                className="shrink-0 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-xs transition flex items-center gap-1 cursor-pointer"
                                                title="Record Observation (or press Enter)"
                                            >
                                                <Plus className="w-3.5 h-3.5" />
                                                <span className="hidden sm:inline">Record</span>
                                            </button>
                                        </div>
                                    </div>
                                </form>
                            </div>
                        ) : (
                            <div className="bg-slate-50 rounded-2xl border border-slate-200 p-3 text-xs text-slate-500 flex items-center gap-2">
                                <Lock className="w-4 h-4 text-slate-500" />
                                <span>Observations are locked because this audit period is currently in senior review or has been released.</span>
                            </div>
                        )}

                        {/* Observations List */}
                        <div className="space-y-3">
                            {observations.length === 0 ? (
                                <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center text-xs text-slate-500 shadow-xs">
                                    No observations recorded for this month. Use the form above to record one.
                                </div>
                            ) : (
                                (observations || []).map(obs => (
                                    <div key={obs.id} className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 space-y-3 text-xs">
                                        <div className="flex items-start justify-between gap-4">
                                            <div className="space-y-1">
                                                <div className="flex items-center gap-2">
                                                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase font-mono ${
                                                        obs.severity === 'Critical' ? 'bg-rose-50 text-rose-700 border border-rose-200' :
                                                        obs.severity === 'High' ? 'bg-orange-50 text-orange-700 border border-orange-200' :
                                                        obs.severity === 'Medium' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                                                        'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                    }`}>
                                                        {obs.severity}
                                                    </span>
                                                    <span className="text-slate-500 font-mono text-[11px]">{obs.sectionKey.toUpperCase()}</span>
                                                    <h3 className="text-sm font-bold text-slate-900">{obs.title}</h3>
                                                </div>
                                                <CollapsibleDescription text={obs.description} />
                                            </div>

                                            <div className="flex items-center gap-2 shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={() => handlePromoteToPendingPoint(obs)}
                                                    className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold transition cursor-pointer"
                                                    title="Push to Cross-Month Work Pending List"
                                                >
                                                    Promote to Pending Point
                                                </button>
                                                {isJuniorAllowedToEdit && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteObservation(obs.id)}
                                                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                                    >
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-slate-100 text-[11px]">
                                            <div>
                                                <span className="text-slate-500 font-semibold block mb-0.5">Financial Exposure</span>
                                                <span className="font-bold font-mono text-rose-700">₹{(obs.financialExposure ?? 0).toLocaleString('en-IN')}</span>
                                            </div>
                                            <div>
                                                <span className="text-slate-500 font-semibold block mb-0.5">Auditor Recommendation</span>
                                                <span className="text-slate-700">{obs.auditorRecommendation}</span>
                                            </div>
                                            <div>
                                                <span className="text-slate-500 font-semibold block mb-0.5">Management Response</span>
                                                {isJuniorAllowedToEdit ? (
                                                    <input
                                                        type="text"
                                                        defaultValue={obs.managementResponse || ''}
                                                        onBlur={(e) => handleUpdateObservationResponse(obs.id, e.target.value)}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter') {
                                                                (e.target as HTMLInputElement).blur();
                                                            }
                                                        }}
                                                        placeholder="Type client / management response..."
                                                        className="w-full bg-slate-50 hover:bg-white focus:bg-white border border-slate-200 rounded-lg px-2 py-1 text-slate-700 italic focus:outline-none focus:border-indigo-500 transition text-[11px]"
                                                    />
                                                ) : (
                                                    <span className="text-slate-600 italic">{obs.managementResponse || 'Pending Client Input'}</span>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
    </>
  );
}
