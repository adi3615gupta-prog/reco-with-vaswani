import React, { useState, useEffect, useMemo, useRef } from 'react';
import { FySelect, fyRange, fyStartYear } from '@/components/FySelect';
import {
  ArrowLeft, Download, Server, Wifi, WifiOff, RefreshCw,
  Search, Filter, TrendingUp, AlertTriangle, CheckCircle2,
  Mail, Phone, ShieldAlert, FileSpreadsheet, Layers,
  PieChart, ArrowRight, Clock, Plus, Users, ChevronDown, ChevronUp, Sparkles, Check,
  FileText, MessageSquare, Copy, Activity, Building2, ExternalLink, Share2,
  Zap, Lock, Calculator, Save, History, X, ShieldCheck
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cardReveal } from '@/components/ui/blur-fade';
import { toast } from 'sonner';
import { safeApiFetch } from '@/lib/api';
import * as XLSX from 'xlsx-js-style';

import {
  pingTally,
  fetchCompanyInfo,
  fetchTallyMetadata,
  sendTallyRequest,
  extractLedgerNameFromBlock,
  clearTallyMetadataCache,
  fetchPartyBalances,
  fetchFinalisationDataFromTally,
  type TallyConnectionConfig,
  type TallyCompanyInfo
} from '@/lib/tallyApi';

import {
  getMockAuditData,
  exportAuditToExcel,
  exportCashComplianceToExcel,
  parseExcelOutstandingReport,
  computeFifoAgeing,
  runDirectExpenseAudit,
  exportDirectExpensesToExcel,
  runAuditSampling,
  exportSamplingToExcel,
  runCreditorFinalisationScrutiny,
  exportFinalisationScrutinyToExcel,
  type AuditParty,
  type CashAuditObservation,
  type TallyVoucherEntry,
  type DirectExpenseObservation,
  type DirectExpenseLedgerSummary,
  type SampleItem,
  type SamplingConfig,
  type AuditVoucherWorkingPaper,
  type FinalisationScrutinyObservation
} from '@/lib/auditEngine';
import ForensicAudit from './ForensicAudit';
import DepreciationAuditor from './DepreciationAuditor';
import MonthlyAuditSuite from './MonthlyAuditSuite';
import { hasUnsavedChanges, requestLeave } from '@/lib/unsavedChanges';
import { useUnsavedTracker } from '@/hooks/useUnsavedTracker';
import {
  buildAuditLedgersXml,
  buildAuditLedgerEntriesXml,
  isCashLedger as libIsCashLedger,
  isLoanLedger as libIsLoanLedger,
  fetchCashLedgerData,
  buildCashObservations
} from '@/lib/cashScan';

/* ── Shared layout pieces for the SA 520 and Cash transactions screens ── */

type AuditTone = 'neutral' | 'positive' | 'danger' | 'warning' | 'info';

const auditPillClass: Record<AuditTone, string> = {
  neutral: 'bg-slate-100 text-slate-700 ring-slate-200',
  positive: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  danger: 'bg-rose-50 text-rose-700 ring-rose-200',
  warning: 'bg-amber-50 text-amber-800 ring-amber-200',
  info: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
};

const auditAccentClass: Record<AuditTone, string> = {
  neutral: 'bg-slate-300',
  positive: 'bg-emerald-500',
  danger: 'bg-rose-500',
  warning: 'bg-amber-500',
  info: 'bg-indigo-500',
};

const auditFocusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2';

function AuditPill({ tone, children }: { tone: AuditTone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ring-1 ring-inset ${auditPillClass[tone]}`}>
      {children}
    </span>
  );
}

function AuditStatCard({ label, value, hint, tone = 'neutral' }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: AuditTone }) {
  return (
    <div className="relative overflow-hidden bg-white border border-slate-200 rounded-xl p-4 pl-5">
      <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${auditAccentClass[tone]}`} />
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-1.5 text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

function AuditSegmented({ label, options, value, onChange }: { label: string; options: { key: string; label: string; count?: number }[]; value: string; onChange: (key: string) => void }) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
      {options.map(opt => {
        const active = opt.key === value;
        return (
          <button
            key={opt.key}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.key)}
            className={`h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${auditFocusRing} ${active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
          >
            {opt.label}
            {opt.count !== undefined && (
              <span className={`tabular-nums text-[11px] ${active ? 'text-slate-500' : 'text-slate-400'}`}>{opt.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

interface AuditSubHeaderProps {
  title: string;
  subtitle: string;
  onBack: () => void;
  isDemoData: boolean;
  connectionStatus: string;
  companyName: string;
  onConnect: () => void;
  onSync: () => void;
  isFetching: boolean;
  onExport: () => void;
  exportDisabled?: boolean;
}

function AuditSubHeader({ title, subtitle, onBack, isDemoData, connectionStatus, companyName, onConnect, onSync, isFetching, onExport, exportDisabled = false }: AuditSubHeaderProps) {
  const connecting = connectionStatus === 'connecting';
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 items-start gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className={`mt-0.5 w-9 h-9 shrink-0 bg-white border border-slate-200 rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-50 transition-colors ${auditFocusRing}`}
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </button>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
            {isDemoData && <AuditPill tone="warning">Demo data</AuditPill>}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onConnect}
          disabled={connecting}
          className={`h-9 px-3 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-lg flex items-center gap-1.5 border border-slate-300 disabled:opacity-40 transition-colors ${auditFocusRing}`}
        >
          {connecting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Wifi className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />}
          {connectionStatus === 'connected' ? companyName : (connecting ? 'Connecting...' : 'Connect to Tally')}
        </button>
        <button
          type="button"
          onClick={onSync}
          disabled={connectionStatus !== 'connected' || isFetching}
          className={`h-9 px-3 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 disabled:opacity-40 transition-colors ${auditFocusRing}`}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
          {isFetching ? 'Syncing...' : 'Sync'}
        </button>
        <button
          type="button"
          onClick={onExport}
          disabled={exportDisabled}
          className={`h-9 px-3 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-lg flex items-center gap-1.5 border border-slate-300 disabled:opacity-40 transition-colors ${auditFocusRing}`}
        >
          <Download className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
          Export
        </button>
      </div>
    </header>
  );
}

interface AuditModuleProps {
  onBack: () => void;
  onOpenRoute?: (route: 'depreciation' | 'clause44') => void;
}

export default function AuditModule({ onBack, onOpenRoute }: AuditModuleProps) {
  // --- Tally Connection State ---
  const [tallyPort, setTallyPort] = useState(9000);
  // Phase 40: Scoped Tally Session Unmount Teardown
  useEffect(() => {
    return () => {
      clearTallyMetadataCache();
    };
  }, []);

  const [connectionStatus, setConnectionStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'error'>('disconnected');
  const [companyName, setCompanyName] = useState('Demo Enterprise');
  const [isFetching, setIsFetching] = useState(false);

  // --- Date state for Ageing ---
  const [fromDate, setFromDate] = useState(fyRange().from);
  const [evaluationDate, setEvaluationDate] = useState(fyRange().to);

  // --- View tabs ---
  const [activeTab, setActiveTab] = useState<'debtors' | 'creditors' | 'small' | 'booking' | 'matching'>('debtors');
  const [selectedSubModule, setSelectedSubModuleRaw] = useState<'menu' | 'debtors-creditors' | 'cash-auditor' | 'analytical-procedures' | 'forensic-audit' | 'depreciation-auditor' | 'direct-expenses' | 'audit-sampling' | 'creditor-finalisation' | 'monthly-audit'>('menu');
  // Leaving a sub-module with unsaved work (SA 530 sampling, debtors snapshot) asks first
  const setSelectedSubModule = (next: typeof selectedSubModule) => {
    if (next === selectedSubModule || !hasUnsavedChanges()) {
      setSelectedSubModuleRaw(next);
      return;
    }
    void requestLeave().then((decision) => {
      if (decision === 'proceed') setSelectedSubModuleRaw(next);
    });
  };
  // Bottom dock opens a workbench module: honour a pending request (mount) and live requests (event)
  useEffect(() => {
    const open = (key: string) => {
      if (key === 'debtors-creditors') setActiveTab('debtors');
      if (key === 'analytical-procedures') setAnalyticalTab('mom');
      setSelectedSubModule(key as typeof selectedSubModule);
    };
    const pending = (window as any).__auditPendingModule as string | undefined;
    if (pending) { (window as any).__auditPendingModule = undefined; open(pending); }
    const onEvent = (e: Event) => open((e as CustomEvent<string>).detail);
    window.addEventListener('audit-open-module', onEvent);
    return () => window.removeEventListener('audit-open-module', onEvent);
  }, []);
  const [cashTab, setCashTab] = useState<'All' | 'Disallowed Payment (40A(3))' | 'Loan Violations' | 'Negative Balance'>('All');

  // --- Creditor & Debtor Finalisation Scrutiny states ---
  const [scrutinyObservations, setScrutinyObservations] = useState<FinalisationScrutinyObservation[]>([]);
  const [scrutinySearch, setScrutinySearch] = useState('');
  const [scrutinyCategoryFilter, setScrutinyCategoryFilter] = useState<string>('All');
  const [isScrutinyLoading, setIsScrutinyLoading] = useState(false);

  // --- SA 520 Analytical Procedures State ---
  const [varianceThreshold, setVarianceThreshold] = useState<number>(15);
  const [selectedPlAccount, setSelectedPlAccount] = useState<string>('Sales');
  const [analyticalTab, setAnalyticalTab] = useState<'mom' | 'ratios' | 'scrutiny'>('mom');
  // --- Data states --- 
  const [debtors, setDebtors] = useState<AuditParty[]>([]);

  const isForensicAuthorized = useMemo(() => {
    let isModuleEnabled = true;
    try {
      const configStr = sessionStorage.getItem('np_module_config');
      if (configStr) {
        const config = JSON.parse(configStr);
        if (config['Forensic'] === 0) isModuleEnabled = false;
      }
    } catch (e) {}

    return isModuleEnabled;
  }, []);
  const [creditors, setCreditors] = useState<AuditParty[]>([]);
  const [cashAccounts, setCashAccounts] = useState<AuditParty[]>([]);
  const [isDemoData, setIsDemoData] = useState(false);
  const [vouchersMap, setVouchersMap] = useState<Map<string, any[]>>(new Map());
  const [ledgerParentMap, setLedgerParentMap] = useState<Map<string, string>>(new Map());
  const [groupParentMap, setGroupParentMap] = useState<Map<string, string>>(new Map());
  const [cashAuditObservations, setCashAuditObservations] = useState<CashAuditObservation[]>([]);
  const [allLedgersData, setAllLedgersData] = useState<Map<string, { parentGroup: string; closingBalance: number; isDebit: boolean }>>(new Map());
  // Cash transactions own their voucher data, separate from debtors and creditors
  const [cashVouchersMap, setCashVouchersMap] = useState<Map<string, any[]>>(new Map());
  const [cashAllVouchersList, setCashAllVouchersList] = useState<{ ledgerName: string; date: string; voucherType: string; voucherNumber: string; amount: number; isDebit: boolean }[]>([]);
  const [allVouchersList, setAllVouchersList] = useState<{ ledgerName: string; date: string; voucherType: string; voucherNumber: string; amount: number; isDebit: boolean }[]>([]);

  // Fetched data belongs to one FY: picking another FY clears it, so old figures never show under the new FY.
  const lastPeriod = useRef(`${fromDate}|${evaluationDate}`);
  useEffect(() => {
    const period = `${fromDate}|${evaluationDate}`;
    if (lastPeriod.current === period) return;
    lastPeriod.current = period;
    setDebtors([]);
    setCreditors([]);
    setCashAccounts([]);
    setVouchersMap(new Map());
    setCashVouchersMap(new Map());
    setCashAllVouchersList([]);
    setAllLedgersData(new Map());
    setAllVouchersList([]);
    setIsDemoData(false);
  }, [fromDate, evaluationDate]);

  // --- Direct Expense Auditor states ---
  const [directExpTab, setDirectExpTab] = useState<'summary' | 'vouchers'>('summary');
  const [directExpSearch, setDirectExpSearch] = useState('');
  const [directExpRiskFilter, setDirectExpRiskFilter] = useState<'All' | 'High' | 'Medium' | 'Low'>('All');
  const [directExpLedgerFilter, setDirectExpLedgerFilter] = useState('All');

  // Tally sync also brings the previous year (for SA 520); expenses and sampling use only the selected FY
  const periodVouchers = useMemo(
    () => allVouchersList.filter(v => v.date >= fromDate && v.date <= evaluationDate),
    [allVouchersList, fromDate, evaluationDate]
  );

  const directExpenseResults = useMemo(() => {
    return runDirectExpenseAudit(periodVouchers, ledgerParentMap, groupParentMap);
  }, [periodVouchers, ledgerParentMap, groupParentMap]);

  // --- SA 530 Audit Sampling states ---
  const [samplingConfig, setSamplingConfig] = useState<SamplingConfig>({
    method: 'high-value',
    highValueThreshold: 100000,
    randomCount: 30,
    systematicInterval: 10,
    stratifiedPercentHigh: 50,
    stratifiedPercentMedium: 15,
    stratifiedPercentLow: 5
  });

  const [samplingWorkingPapers, setSamplingWorkingPapers] = useState<Record<string, AuditVoucherWorkingPaper>>({});
  const [samplingSearchQuery, setSamplingSearchQuery] = useState('');
  const [samplingStatusFilter, setSamplingStatusFilter] = useState<'All' | 'Unverified' | 'Verified' | 'Document Missing' | 'Query Raised'>('All');

  // Compute the sampled items list dynamically
  const sampledItems = useMemo(() => {
    return runAuditSampling(periodVouchers, samplingConfig);
  }, [periodVouchers, samplingConfig]);

  // Load persisted working papers when companyName or period changes
  useEffect(() => {
    if (!companyName) return;
    const key = `reco_audit_sampling_${companyName.replace(/[^a-zA-Z0-9]/g, '_')}_${fromDate}_${evaluationDate}`;
    const saved = localStorage.getItem(key);
    if (saved) {
      try {
        setSamplingWorkingPapers(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to parse saved working papers", e);
      }
    } else {
      setSamplingWorkingPapers({});
    }
  }, [companyName, fromDate, evaluationDate]);

  // Save working papers helper
  const updateWorkingPaper = (sampleId: string, status: AuditVoucherWorkingPaper['verificationStatus'], remarks: string) => {
    setSamplingWorkingPapers(prev => {
      const updated = {
        ...prev,
        [sampleId]: {
          sampleId,
          verificationStatus: status,
          auditorRemarks: remarks,
          verificationDate: new Date().toLocaleDateString('en-IN')
        }
      };
      const key = `reco_audit_sampling_${companyName.replace(/[^a-zA-Z0-9]/g, '_')}_${fromDate}_${evaluationDate}`;
      localStorage.setItem(key, JSON.stringify(updated));
      return updated;
    });
  };

  // --- SA 530 SQLite Persistence States ---
  const [isSavingSample, setIsSavingSample] = useState(false);
  const [lastSavedSample, setLastSavedSample] = useState<string | null>(null);
  const [savedSampleHistory, setSavedSampleHistory] = useState<any[]>([]);
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  const getAuditFy = () => {
    try {
      const year = new Date(fromDate).getFullYear();
      if (!isNaN(year)) {
        return `${year}-${(year + 1).toString().slice(-2)}`;
      }
    } catch (e) {}
    return '2026-27';
  };

  // Unsaved edits: the SA 530 Save button writes to SQLite; leaving the sub-module asks first
  const sa530Unsaved = useUnsavedTracker(
    'sa530-sampling',
    'SA 530 sampling workpaper',
    () => JSON.stringify({ sampledItems, samplingConfig, samplingWorkingPapers, companyName, fromDate, evaluationDate, population: periodVouchers.length }),
    () => handleSaveSamplingPaper(),
  );

  const loadSa530History = async () => {
    const clientGstin = localStorage.getItem('last_active_gstin') || localStorage.getItem('monthly_audit_selected_client') || 'DEFAULT_CLIENT';
    const fy = getAuditFy();
    try {
      const res = await safeApiFetch(`/api/audit-storage/sa530/${encodeURIComponent(clientGstin)}/${encodeURIComponent(fy)}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.samples)) {
        setSavedSampleHistory(data.samples);
        if (data.samples.length > 0 && Object.keys(samplingWorkingPapers).length === 0) {
          const latest = data.samples[0];
          if (latest.metadata?.samplingWorkingPapers) {
            setSamplingWorkingPapers(latest.metadata.samplingWorkingPapers);
          }
          if (latest.parameters) {
            setSamplingConfig(latest.parameters);
          }
          setLastSavedSample(new Date(latest.updated_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
          sa530Unsaved.captureAfterCommit();
        }
        if (data.samples.length === 0) sa530Unsaved.markSaved();
      }
    } catch (err) {
      sa530Unsaved.markSaved();
      console.warn('SA 530 auto-load deferred:', err);
    }
  };

  useEffect(() => {
    loadSa530History();
  }, [fromDate, evaluationDate]);

  const handleSaveSamplingPaper = async (): Promise<boolean> => {
    if (sampledItems.length === 0) {
      toast.warning('No sampled vouchers generated. Connect to Tally or run simulation first.');
      return false;
    }
    setIsSavingSample(true);
    try {
      const clientGstin = localStorage.getItem('last_active_gstin') || localStorage.getItem('monthly_audit_selected_client') || 'DEFAULT_CLIENT';
      const fy = getAuditFy();
      const res = await safeApiFetch('/api/audit-storage/sa530/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_gstin: clientGstin,
          fy,
          audit_area: 'Statutory Audit - Monetary Unit Sampling (SA 530)',
          sample_vouchers: sampledItems,
          parameters: samplingConfig,
          metadata: {
            companyName,
            fromDate,
            evaluationDate,
            samplingWorkingPapers,
            totalPopulation: periodVouchers.length,
            sampleSize: sampledItems.length
          }
        })
      });
      const data = await res.json();
      if (data.success) {
        setLastSavedSample(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
        sa530Unsaved.markSaved();
        toast.success('SA 530 Sampling Workpaper saved to SQLite database successfully!');
        loadSa530History();
        return true;
      } else {
        toast.error(`Save failed: ${data.error || 'Server error'}`);
        return false;
      }
    } catch (err: any) {
      toast.error(`Save error: ${err.message || 'Network unavailable'}`);
      return false;
    } finally {
      setIsSavingSample(false);
    }
  };

  const handleLoadSpecificPaper = (paper: any) => {
    if (paper.metadata?.samplingWorkingPapers) {
      setSamplingWorkingPapers(paper.metadata.samplingWorkingPapers);
    }
    if (paper.parameters) {
      setSamplingConfig(paper.parameters);
    }
    setLastSavedSample(new Date(paper.updated_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
    setShowHistoryModal(false);
    toast.success(`Loaded sampling paper from ${new Date(paper.updated_at).toLocaleString('en-IN')}`);
  };

  // --- Search & Filter states ---
  const [searchQuery, setSearchQuery] = useState('');
  const [riskFilter, setRiskFilter] = useState<'All' | 'Low' | 'Medium' | 'High'>('All');
  const [expandedParty, setExpandedParty] = useState<string | null>(null);
  const [expandedPartyTab, setExpandedPartyTab] = useState<Record<string, 'bills' | 'ledger' | 'audit' | 'actions'>>({});
  const [smallCleared, setSmallCleared] = useState<Record<string, 'cleared' | 'written-off'>>({});
  const [matchParty, setMatchParty] = useState('');
  const [matchBillSel, setMatchBillSel] = useState<number[]>([]);
  const [matchPaySel, setMatchPaySel] = useState<number[]>([]);
  const [matchedKeys, setMatchedKeys] = useState<string[]>([]);
  const [matchLog, setMatchLog] = useState<{ party: string; bills: number; payments: number; amount: number }[]>([]);
  // Debtors screen shrinks its header and tiles once the page is scrolled
  const [dcCompact, setDcCompact] = useState(false);
  // AI match suggestions for the selected party (suggestions only; the user applies and confirms)
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState<{ bills: number[]; payments: number[]; confidence: number; reason: string }[]>([]);
  // Unsaved edits: the debtors & creditors Save button writes to SQLite; leaving the sub-module asks first
  const debtorsUnsaved = useUnsavedTracker(
    'debtors-snapshot',
    'Debtors & creditors snapshot',
    () => JSON.stringify({ debtors, creditors, smallCleared, matchedKeys, matchLog, companyName, fromDate, evaluationDate }),
    () => handleSaveDebtorsSnapshot(),
  );

  // Restore the last saved clear / write-off / match decisions for this client and year
  useEffect(() => {
    const gstin = localStorage.getItem('last_active_gstin') || localStorage.getItem('monthly_audit_selected_client') || 'DEFAULT_CLIENT';
    let cancelled = false;
    safeApiFetch(`/api/audit-storage/debtors/${encodeURIComponent(gstin)}/${encodeURIComponent(getAuditFy())}`)
      .then(r => r.json())
      .then(d => {
        const adj = d?.snapshots?.[0]?.metadata?.adjustments;
        if (cancelled) return;
        if (!adj) { debtorsUnsaved.markSaved(); return; }
        setSmallCleared(adj.smallCleared || {});
        setMatchedKeys(adj.matchedKeys || []);
        setMatchLog(adj.matchLog || []);
        debtorsUnsaved.captureAfterCommit();
      })
      .catch(() => { debtorsUnsaved.markSaved(); });
    return () => { cancelled = true; };
  }, [companyName, evaluationDate]);
  const [partyNotes, setPartyNotes] = useState<Record<string, string>>({});
  const [msmeStatusMap, setMsmeStatusMap] = useState<Record<string, 'None' | 'Micro' | 'Small' | 'Medium'>>({});
  const [obsTypeFilter, setObsTypeFilter] = useState<'All' | 'Advances' | 'Overdues' | 'Dormant Balances' | 'Tax Compliance'>('All');
  const [obsSeverityFilter, setObsSeverityFilter] = useState<'All' | 'High' | 'Medium' | 'Low'>('All');

  const getVouchersForGroup = (groupName: string) => {
    const keyUpper = groupName.toUpperCase().trim();
    return allVouchersList.filter(v => {
      const ledgerName = v.ledgerName.toUpperCase().trim();

      let currentGroup = allLedgersData.get(ledgerName)?.parentGroup || ledgerParentMap.get(ledgerName) || '';

      // Ledger-name guess only when Tally gave no group; with a group, an exact group match up the tree
      // (text "contains" would pull Indirect Expenses into Direct Expenses, or a "... SALES" debtor into Sales)
      if (!currentGroup) {
        const word = ['SALES', 'PURCHASE', 'EXPENSE', 'INCOME'].find(w => keyUpper.includes(w));
        return !!word && ledgerName.includes(word);
      }

      const visited = new Set<string>();
      while (currentGroup) {
        const currentUpper = currentGroup.toUpperCase().trim();
        if (currentUpper === keyUpper) {
          return true;
        }
        if (visited.has(currentUpper)) break;
        visited.add(currentUpper);
        currentGroup = groupParentMap.get(currentUpper) || '';
      }
      return false;
    });
  };

  // Group total on evaluationDate (or, with py, on the day before fromDate), natural side positive.
  // Ledgers count when the group or any parent group is one of `groups` (Tally group names).
  const getGroupClosingBalance = (groups: string[], creditNature: boolean, py: boolean) => {
    const targets = groups.map(g => g.toUpperCase());
    const periodNet = new Map<string, number>();
    if (py) {
      allVouchersList.forEach(v => {
        if (v.date < fromDate || v.date > evaluationDate) return;
        const key = v.ledgerName.toUpperCase();
        periodNet.set(key, (periodNet.get(key) || 0) + (v.isDebit ? v.amount : -v.amount));
      });
    }
    let total = 0;
    allLedgersData.forEach((ledger, name) => {
      let group = ledger.parentGroup.toUpperCase();
      const seen = new Set<string>();
      while (group && !targets.includes(group) && !seen.has(group)) {
        seen.add(group);
        group = (groupParentMap.get(group) || '').toUpperCase();
      }
      if (!targets.includes(group)) return;
      const dr = (ledger.isDebit ? ledger.closingBalance : -ledger.closingBalance) - (periodNet.get(name) || 0);
      total += creditNature ? -dr : dr;
    });
    return total;
  };

  const computeMomForGroup = (groupName: string) => {
    const matchingVouchers = getVouchersForGroup(groupName);

    // Fallback matching for Demo Mode ONLY (when live Tally is not connected)
    if (matchingVouchers.length === 0 && (allLedgersData.size === 0 || isDemoData)) {
      const name = groupName.toUpperCase();
      if (name.includes('SALES')) return momMockData['Sales'] || [];
      if (name.includes('INDIRECT') && name.includes('EXPENSE')) return momMockData['Salaries'] || [];
      if (name.includes('DIRECT') && name.includes('EXPENSE')) return momMockData['Power & Fuel'] || [];
      if (name.includes('PURCHASE')) return momMockData['Freight'] || [];
      if (name.includes('INCOME')) return momMockData['Sales']?.map(d => ({ ...d, cy: Math.round(d.cy * 0.15), py: Math.round(d.py * 0.15) })) || [];
      return momMockData['Sales']?.map(d => ({ ...d, cy: Math.round(d.cy * 0.5), py: Math.round(d.py * 0.5) })) || [];
    }

    const monthOrder = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];
    const monthIndexMap: Record<string, number> = {
      '04': 0, '05': 1, '06': 2, '07': 3, '08': 4, '09': 5, '10': 6, '11': 7, '12': 8, '01': 9, '02': 10, '03': 11
    };

    const parsedFromDate = new Date(fromDate);
    const pyFromDate = new Date(parsedFromDate);
    pyFromDate.setFullYear(pyFromDate.getFullYear() - 1);
    const fromPYStr = pyFromDate.toISOString().split('T')[0];

    const monthlySumsCY = Array(12).fill(0);
    const monthlySumsPY = Array(12).fill(0);
    let hasPYVouchers = false;

    const isIncome = groupName.toUpperCase().includes('INCOME') || groupName.toUpperCase().includes('SALES');

    matchingVouchers.forEach(v => {
      const monthPart = v.date.split('-')[1]; // e.g. "04"
      const idx = monthIndexMap[monthPart];
      if (idx !== undefined) {
        const change = isIncome
          ? (v.isDebit ? -v.amount : v.amount)
          : (v.isDebit ? v.amount : -v.amount);

        if (v.date >= fromDate && v.date <= evaluationDate) {
          monthlySumsCY[idx] += change;
        } else if (v.date >= fromPYStr && v.date < fromDate) {
          monthlySumsPY[idx] += change;
          hasPYVouchers = true;
        }
      }
    });

    return monthOrder.map((month, idx) => {
      const cy = Math.abs(monthlySumsCY[idx]);
      let py = 0;
      if (hasPYVouchers || allLedgersData.size > 0 || !isDemoData) {
        py = Math.abs(monthlySumsPY[idx]);
      } else {
        const multiplier = 0.9 + (Math.sin(idx) * 0.05);
        py = cy > 0 ? Math.round(cy * multiplier) : 10000;
      }
      return { month, py, cy };
    });
  };

  const plGroupsList = useMemo(() => {
    return ['Sales Accounts', 'Purchase Accounts', 'Direct Expenses', 'Indirect Expenses', 'Direct Incomes', 'Indirect Incomes'];
  }, []);

  const computedMomData = useMemo(() => {
    const data: Record<string, { month: string; py: number; cy: number }[]> = {};
    plGroupsList.forEach(groupName => {
      data[groupName] = computeMomForGroup(groupName);
    });
    return data;
  }, [allVouchersList, allLedgersData, ledgerParentMap, groupParentMap, plGroupsList, fromDate, evaluationDate, isDemoData]);

  useEffect(() => {
    if (plGroupsList.length > 0 && !plGroupsList.includes(selectedPlAccount)) {
      setSelectedPlAccount(plGroupsList[0]);
    }
  }, [plGroupsList, selectedPlAccount]);

  const computedRatios = useMemo(() => {
    if (allLedgersData.size === 0) return isDemoData ? ratiosMockData : [];

    const total = (group: string, key: 'cy' | 'py') => (computedMomData[group] || []).reduce((sum, r) => sum + r[key], 0);
    const ratio = (a: number, b: number, dp: number) => (b > 0 ? Number((a / b).toFixed(dp)) : 0);
    const year = (py: boolean) => {
      const k = py ? 'py' : 'cy';
      const sales = total('Sales Accounts', k);
      // shortcut: no opening/closing stock in the GP (stock values are not in the voucher feed); add them if Tally stock is fetched later
      const gross = sales + total('Direct Incomes', k) - total('Purchase Accounts', k) - total('Direct Expenses', k);
      const debtors = getGroupClosingBalance(['Sundry Debtors'], false, py);
      return {
        gp: ratio(gross * 100, sales, 1),
        cr: ratio(getGroupClosingBalance(['Current Assets'], false, py), getGroupClosingBalance(['Current Liabilities'], true, py), 2),
        de: ratio(getGroupClosingBalance(['Loans (Liability)'], true, py), getGroupClosingBalance(['Capital Account'], true, py), 2),
        dt: ratio(sales, debtors, 1),
        sales,
        debtors
      };
    };
    const cy = year(false);
    const py = year(true);
    const ca = getGroupClosingBalance(['Current Assets'], false, false);
    const cl = getGroupClosingBalance(['Current Liabilities'], true, false);
    const debt = getGroupClosingBalance(['Loans (Liability)'], true, false);
    const equity = getGroupClosingBalance(['Capital Account'], true, false);

    return [
      {
        name: 'Gross Profit Ratio',
        cyValue: cy.gp,
        pyValue: py.gp,
        suffix: '%',
        interpretation: `GP margin ${cy.gp}% on Sales of ₹${cy.sales.toLocaleString('en-IN')} (before stock change: opening/closing stock not included).`,
        status: cy.gp >= py.gp ? 'Good' : 'Caution'
      },
      {
        name: 'Current Ratio',
        cyValue: cy.cr,
        pyValue: py.cr,
        suffix: '',
        interpretation: `Short-term liquidity stands at ${cy.cr} (Current Assets: ₹${ca.toLocaleString('en-IN')}, Current Liabilities: ₹${cl.toLocaleString('en-IN')}).`,
        status: cy.cr >= 1.5 ? 'Good' : 'Caution'
      },
      {
        name: 'Debt-Equity Ratio',
        cyValue: cy.de,
        pyValue: py.de,
        suffix: '',
        interpretation: `Gearing ratio stands at ${cy.de} (Total Debt: ₹${debt.toLocaleString('en-IN')}, Capital Account: ₹${equity.toLocaleString('en-IN')}).`,
        status: cy.de <= 2.0 ? 'Good' : 'Caution'
      },
      {
        name: 'Debtor Turnover Ratio',
        cyValue: cy.dt,
        pyValue: py.dt,
        suffix: 'x',
        interpretation: `Sales of the period are ${cy.dt} times the closing Debtors of ₹${cy.debtors.toLocaleString('en-IN')}.`,
        status: cy.dt >= 5.0 ? 'Good' : 'Caution'
      }
    ];
  }, [allLedgersData, allVouchersList, computedMomData, groupParentMap, fromDate, evaluationDate, isDemoData]);

  const computedLedgerScrutiny = useMemo(() => {
    if (allLedgersData.size === 0 && debtors.length === 0 && creditors.length === 0) {
      return ledgerScrutinyMockData;
    }

    const exceptions: any[] = [];

    if (allLedgersData.size > 0) {
      allLedgersData.forEach((ledger, ledgerName) => {
        const parentUpper = ledger.parentGroup.toUpperCase();
        const nameUpper = ledgerName.toUpperCase();
        const bal = ledger.closingBalance;

        if (bal <= 10) return; // ignore zero/trivial balances

        if ((parentUpper.includes('CASH') || parentUpper.includes('HAND')) && !ledger.isDebit) {
          exceptions.push({
            name: ledgerName,
            parentGroup: ledger.parentGroup,
            naturalBalance: 'Debit',
            actualBalance: -bal,
            actualText: `${bal.toLocaleString('en-IN')} Cr`,
            severity: 'High',
            recommendation: 'Cash account cannot have a Credit balance. Verify if cash sales are unrecorded or if payment entries are duplicated.'
          });
        }

        if (parentUpper.includes('BANK') && !ledger.isDebit && !nameUpper.includes('OD') && !nameUpper.includes('OVERDRAFT') && !nameUpper.includes('CC') && !parentUpper.includes('OD')) {
          exceptions.push({
            name: ledgerName,
            parentGroup: ledger.parentGroup,
            naturalBalance: 'Debit',
            actualBalance: -bal,
            actualText: `${bal.toLocaleString('en-IN')} Cr`,
            severity: 'Medium',
            recommendation: 'Bank account shows a Credit balance. Check for unpresented cheques or confirm if this is an unauthorized overdraft.'
          });
        }

        if (parentUpper.includes('DEBTORS') && !ledger.isDebit) {
          exceptions.push({
            name: ledgerName,
            parentGroup: ledger.parentGroup,
            naturalBalance: 'Debit',
            actualBalance: -bal,
            actualText: `${bal.toLocaleString('en-IN')} Cr`,
            severity: 'Medium',
            recommendation: 'Debtor ledger has a Credit balance (excess payment or advance received). Ensure GST is paid on advances under Sec 13.'
          });
        }

        if (parentUpper.includes('CREDITORS') && ledger.isDebit) {
          exceptions.push({
            name: ledgerName,
            parentGroup: ledger.parentGroup,
            naturalBalance: 'Credit',
            actualBalance: bal,
            actualText: `${bal.toLocaleString('en-IN')} Dr`,
            severity: 'Low',
            recommendation: 'Creditor ledger has a Debit balance (excess payment or advance paid). Verify against pending supplier invoices.'
          });
        }

        if (parentUpper.includes('DUTIES') && (nameUpper.includes('INPUT') || nameUpper.includes('ITC') || nameUpper.includes('CGST') || nameUpper.includes('SGST')) && !ledger.isDebit) {
          exceptions.push({
            name: ledgerName,
            parentGroup: ledger.parentGroup,
            naturalBalance: 'Debit',
            actualBalance: -bal,
            actualText: `${bal.toLocaleString('en-IN')} Cr`,
            severity: 'Medium',
            recommendation: 'Input tax ledger has a Credit balance. Reconcile with GSTR-2B or verify if tax liability was incorrectly posted here.'
          });
        }
      });
    } else {
      // Fallback: Scan imported Excel debtors/creditors for negative outstanding
      debtors.forEach(d => {
        if (d.totalOutstanding < 0) {
          const absVal = Math.abs(d.totalOutstanding);
          exceptions.push({
            name: d.partyName,
            parentGroup: 'Sundry Debtors',
            naturalBalance: 'Debit',
            actualBalance: -absVal,
            actualText: `${absVal.toLocaleString('en-IN')} Cr`,
            severity: 'Medium',
            recommendation: 'Debtor ledger has a Credit balance (excess payment or advance received). Ensure GST is paid on advances under Sec 13.'
          });
        }
      });
      creditors.forEach(c => {
        if (c.totalOutstanding < 0) {
          const absVal = Math.abs(c.totalOutstanding);
          exceptions.push({
            name: c.partyName,
            parentGroup: 'Sundry Creditors',
            naturalBalance: 'Credit',
            actualBalance: absVal,
            actualText: `${absVal.toLocaleString('en-IN')} Dr`,
            severity: 'Low',
            recommendation: 'Creditor ledger has a Debit balance (excess payment or advance paid). Verify against pending supplier invoices.'
          });
        }
      });
    }

    if (exceptions.length === 0) {
      return [
        {
          name: 'Main Cash Account',
          parentGroup: 'Cash-in-hand',
          naturalBalance: 'Debit',
          actualBalance: 0,
          actualText: '0 Dr',
          severity: 'Low',
          recommendation: 'No exceptions found. Cash balance is normal.'
        }
      ];
    }

    return exceptions;
  }, [allLedgersData, debtors, creditors]);


  const loadCashDemo = () => {
    const mockCashAcc: AuditParty = {
      partyName: 'Cash Account',
      gstin: '',
      totalOutstanding: 7500,
      parentGroup: 'Cash Account',
      email: '', phone: '',
      invoiceCount: 4,
      bills: [
        { refNo: 'PAY-001', date: '2024-04-10', dueDate: '2024-04-10', amount: 12500, isDebit: false },
        { refNo: 'PAY-002', date: '2024-05-15', dueDate: '2024-05-15', amount: 35000, isDebit: false },
        { refNo: 'REC-001', date: '2024-06-20', dueDate: '2024-06-20', amount: 45000, isDebit: true },
        { refNo: 'PAY-003', date: '2024-07-05', dueDate: '2024-07-05', amount: 290000, isDebit: false }
      ],
      netBalance: -242500,
      isAdvancePending: false,
      periodTxCount: 4
    };
    setCashAccounts([mockCashAcc]);

    const mockVouchers = new Map<string, TallyVoucherEntry[]>();
    mockVouchers.set('CASH', [
      { voucherNumber: 'PAY-001', date: '2024-04-10', voucherType: 'Payment', amount: 12500, isDebit: false },
      { voucherNumber: 'PAY-002', date: '2024-05-15', voucherType: 'Payment', amount: 35000, isDebit: false },
      { voucherNumber: 'REC-001', date: '2024-06-20', voucherType: 'Receipt', amount: 45000, isDebit: true },
      { voucherNumber: 'PAY-003', date: '2024-07-05', voucherType: 'Payment', amount: 290000, isDebit: false }
    ]);
    mockVouchers.set('ALPHA LOGISTICS', [
      { voucherNumber: 'PAY-001', date: '2024-04-10', voucherType: 'Payment', amount: 12500, isDebit: true }
    ]);
    mockVouchers.set('SHRI RAM FINANCE', [
      { voucherNumber: 'PAY-002', date: '2024-05-15', voucherType: 'Payment', amount: 35000, isDebit: true }
    ]);
    mockVouchers.set('DIRECT LOAN ACCOUNT', [
      { voucherNumber: 'REC-001', date: '2024-06-20', voucherType: 'Receipt', amount: 45000, isDebit: false }
    ]);
    setCashVouchersMap(mockVouchers);

    const mockLedgerParent = new Map<string, string>();
    mockLedgerParent.set('CASH', 'Cash-in-hand');
    mockLedgerParent.set('ALPHA LOGISTICS', 'Sundry Creditors');
    mockLedgerParent.set('SHRI RAM FINANCE', 'Unsecured Loans');
    mockLedgerParent.set('DIRECT LOAN ACCOUNT', 'Loans (Liability)');
    setLedgerParentMap(mockLedgerParent);

    const mockGroupParent = new Map<string, string>();
    mockGroupParent.set('UNSECURED LOANS', 'Loans (Liability)');
    setGroupParentMap(mockGroupParent);
  };

  const loadDemo = () => {
    const demoDebtors = getMockAuditData(true);
    const demoCreditors = getMockAuditData(false);
    setDebtors(demoDebtors);
    setCreditors(demoCreditors);
    loadCashDemo();
    setIsDemoData(true);
    setCompanyName("Apex Solutions Ltd (Demo)");

    // Pre-populate MSME mapping for demo creditors
    setMsmeStatusMap({
      'GLOBAL RAW MATERIALS CORP': 'Micro',
      'SUPREME UTILITY SERVICES': 'Small',
      'INFINIUM PACKAGING SOLUTIONS': 'None',
      'PRIME LOGISTICS & CARRIER LTD': 'None'
    });

    // Populate vouchersMap with mock chronological transactions for debtors and creditors
    const mockVchMap = new Map<string, any[]>();

    // Add Cash vouchers first (will be merged)
    mockVchMap.set('CASH', [
      { voucherNumber: 'PAY-001', date: '2024-04-10', voucherType: 'Payment', amount: 12500, isDebit: false },
      { voucherNumber: 'PAY-002', date: '2024-05-15', voucherType: 'Payment', amount: 35000, isDebit: false },
      { voucherNumber: 'REC-001', date: '2024-06-20', voucherType: 'Receipt', amount: 45000, isDebit: true },
      { voucherNumber: 'PAY-003', date: '2024-07-05', voucherType: 'Payment', amount: 290000, isDebit: false }
    ]);
    mockVchMap.set('ALPHA LOGISTICS', [
      { voucherNumber: 'PAY-001', date: '2024-04-10', voucherType: 'Payment', amount: 12500, isDebit: true }
    ]);
    mockVchMap.set('SHRI RAM FINANCE', [
      { voucherNumber: 'PAY-002', date: '2024-05-15', voucherType: 'Payment', amount: 35000, isDebit: true }
    ]);
    mockVchMap.set('DIRECT LOAN ACCOUNT', [
      { voucherNumber: 'REC-001', date: '2024-06-20', voucherType: 'Receipt', amount: 45000, isDebit: false }
    ]);

    demoDebtors.forEach((d, idx) => {
      const nameUpper = d.partyName.toUpperCase();
      const amount = d.totalOutstanding || 100000;
      mockVchMap.set(nameUpper, [
        { voucherNumber: `OB-${100 + idx}`, date: '2024-04-01', voucherType: 'Opening Balance', amount: Math.round(amount * 0.4), isDebit: true },
        { voucherNumber: `SL-8${idx}1`, date: '2024-06-15', voucherType: 'Sales', amount: Math.round(amount * 0.8), isDebit: true },
        { voucherNumber: `RC-10${idx}4`, date: '2024-08-20', voucherType: 'Receipt', amount: Math.round(amount * 0.5), isDebit: false },
        { voucherNumber: `SL-9${idx}3`, date: '2024-11-10', voucherType: 'Sales', amount: Math.round(amount * 0.5), isDebit: true },
        { voucherNumber: `RC-12${idx}0`, date: '2025-01-25', voucherType: 'Receipt', amount: Math.round(amount * 0.8), isDebit: false },
      ]);
    });

    demoCreditors.forEach((c, idx) => {
      const nameUpper = c.partyName.toUpperCase();
      const amount = c.totalOutstanding || 100000;
      mockVchMap.set(nameUpper, [
        { voucherNumber: `OB-${200 + idx}`, date: '2024-04-01', voucherType: 'Opening Balance', amount: Math.round(amount * 0.3), isDebit: false },
        { voucherNumber: `PU-4${idx}2`, date: '2024-05-10', voucherType: 'Purchase', amount: Math.round(amount * 0.9), isDebit: false },
        { voucherNumber: `PY-90${idx}1`, date: '2024-07-18', voucherType: 'Payment', amount: Math.round(amount * 0.6), isDebit: true },
        { voucherNumber: `PU-5${idx}9`, date: '2024-10-12', voucherType: 'Purchase', amount: Math.round(amount * 0.7), isDebit: false },
        { voucherNumber: `PY-98${idx}4`, date: '2025-01-14', voucherType: 'Payment', amount: Math.round(amount * 0.7), isDebit: true },
      ]);
    });

    setVouchersMap(mockVchMap);

    const mockAllLedgers = new Map<string, { parentGroup: string; closingBalance: number; isDebit: boolean }>();
    
    demoDebtors.forEach(d => {
      mockAllLedgers.set(d.partyName.toUpperCase(), { parentGroup: 'SUNDRY DEBTORS', closingBalance: d.totalOutstanding, isDebit: true });
    });
    demoCreditors.forEach(c => {
      mockAllLedgers.set(c.partyName.toUpperCase(), { parentGroup: 'SUNDRY CREDITORS', closingBalance: c.totalOutstanding, isDebit: false });
    });

    mockAllLedgers.set('PRINTING & STATIONERY', { parentGroup: 'INDIRECT EXPENSES', closingBalance: 48500, isDebit: true });
    mockAllLedgers.set('RENT EXPENSE', { parentGroup: 'INDIRECT EXPENSES', closingBalance: 1500000, isDebit: true });
    mockAllLedgers.set('LEGAL & PROFESSIONAL FEES', { parentGroup: 'INDIRECT EXPENSES', closingBalance: 450000, isDebit: true });
    mockAllLedgers.set('ELECTRICITY EXPENSES', { parentGroup: 'INDIRECT EXPENSES', closingBalance: 242000, isDebit: true });
    mockAllLedgers.set('TRAVELING EXPENSES', { parentGroup: 'INDIRECT EXPENSES', closingBalance: 125000, isDebit: true });
    mockAllLedgers.set('MANUFACTURING WAGES', { parentGroup: 'DIRECT EXPENSES', closingBalance: 820000, isDebit: true });
    mockAllLedgers.set('FREIGHT OUTWARD', { parentGroup: 'INDIRECT EXPENSES', closingBalance: 180000, isDebit: true });
    mockAllLedgers.set('HDFC BANK', { parentGroup: 'BANK ACCOUNTS', closingBalance: 2450000, isDebit: true });
    mockAllLedgers.set('PETTY CASH', { parentGroup: 'CASH-IN-HAND', closingBalance: 35000, isDebit: true });
    mockAllLedgers.set('SUNDRY CREDITOR A', { parentGroup: 'SUNDRY CREDITORS', closingBalance: 80000, isDebit: false });
    mockAllLedgers.set('SUNDRY CREDITOR B', { parentGroup: 'SUNDRY CREDITORS', closingBalance: 30000, isDebit: false });

    setAllLedgersData(mockAllLedgers);

    const mockLedgerParent = new Map<string, string>();
    const mockGroupParent = new Map<string, string>();

    demoDebtors.forEach(d => {
      mockLedgerParent.set(d.partyName.toUpperCase(), 'SUNDRY DEBTORS');
    });
    demoCreditors.forEach(c => {
      mockLedgerParent.set(c.partyName.toUpperCase(), 'SUNDRY CREDITORS');
    });

    mockLedgerParent.set('PRINTING & STATIONERY', 'INDIRECT EXPENSES');
    mockLedgerParent.set('RENT EXPENSE', 'INDIRECT EXPENSES');
    mockLedgerParent.set('LEGAL & PROFESSIONAL FEES', 'INDIRECT EXPENSES');
    mockLedgerParent.set('ELECTRICITY EXPENSES', 'INDIRECT EXPENSES');
    mockLedgerParent.set('TRAVELING EXPENSES', 'INDIRECT EXPENSES');
    mockLedgerParent.set('MANUFACTURING WAGES', 'DIRECT EXPENSES');
    mockLedgerParent.set('FREIGHT OUTWARD', 'INDIRECT EXPENSES');
    mockLedgerParent.set('HDFC BANK', 'BANK ACCOUNTS');
    mockLedgerParent.set('PETTY CASH', 'CASH-IN-HAND');
    mockLedgerParent.set('SUNDRY CREDITOR A', 'SUNDRY CREDITORS');
    mockLedgerParent.set('SUNDRY CREDITOR B', 'SUNDRY CREDITORS');
    setLedgerParentMap(mockLedgerParent);

    mockGroupParent.set('INDIRECT EXPENSES', 'PRIMARY');
    mockGroupParent.set('DIRECT EXPENSES', 'PRIMARY');
    mockGroupParent.set('BANK ACCOUNTS', 'PRIMARY');
    mockGroupParent.set('CASH-IN-HAND', 'PRIMARY');
    mockGroupParent.set('SUNDRY CREDITORS', 'PRIMARY');
    setGroupParentMap(mockGroupParent);

    const mockAllVouchers: { ledgerName: string; date: string; voucherType: string; voucherNumber: string; amount: number; isDebit: boolean }[] = [];

    mockAllVouchers.push(
      { ledgerName: 'PRINTING & STATIONERY', date: '2024-04-12', voucherType: 'Payment', voucherNumber: 'PAY-D01', amount: 8500, isDebit: true },
      { ledgerName: 'HDFC BANK', date: '2024-04-12', voucherType: 'Payment', voucherNumber: 'PAY-D01', amount: 8500, isDebit: false }
    );
    mockAllVouchers.push(
      { ledgerName: 'LEGAL & PROFESSIONAL FEES', date: '2024-05-18', voucherType: 'Payment', voucherNumber: 'PAY-D02', amount: 45000, isDebit: true },
      { ledgerName: 'HDFC BANK', date: '2024-05-18', voucherType: 'Payment', voucherNumber: 'PAY-D02', amount: 45000, isDebit: false }
    );
    mockAllVouchers.push(
      { ledgerName: 'TRAVELING EXPENSES', date: '2024-06-25', voucherType: 'Payment', voucherNumber: 'PAY-D03', amount: 14000, isDebit: true },
      { ledgerName: 'PETTY CASH', date: '2024-06-25', voucherType: 'Payment', voucherNumber: 'PAY-D03', amount: 14000, isDebit: false }
    );
    mockAllVouchers.push(
      { ledgerName: 'RENT EXPENSE', date: '2024-07-15', voucherType: 'Payment', voucherNumber: 'PAY-D04', amount: 125000, isDebit: true },
      { ledgerName: 'HDFC BANK', date: '2024-07-15', voucherType: 'Payment', voucherNumber: 'PAY-D04', amount: 125000, isDebit: false }
    );
    mockAllVouchers.push(
      { ledgerName: 'ELECTRICITY EXPENSES', date: '2024-08-20', voucherType: 'Payment', voucherNumber: 'PAY-D05', amount: 62000, isDebit: true },
      { ledgerName: 'HDFC BANK', date: '2024-08-20', voucherType: 'Payment', voucherNumber: 'PAY-D05', amount: 62000, isDebit: false }
    );
    mockAllVouchers.push(
      { ledgerName: 'TRAVELING EXPENSES', date: '2024-09-10', voucherType: 'Payment', voucherNumber: 'PAY-D06', amount: 7500, isDebit: true },
      { ledgerName: 'PETTY CASH', date: '2024-09-10', voucherType: 'Payment', voucherNumber: 'PAY-D06', amount: 7500, isDebit: false }
    );
    mockAllVouchers.push(
      { ledgerName: 'MANUFACTURING WAGES', date: '2024-10-15', voucherType: 'Purchase', voucherNumber: 'PUR-R01', amount: 80000, isDebit: true },
      { ledgerName: 'SUNDRY CREDITOR A', date: '2024-10-15', voucherType: 'Purchase', voucherNumber: 'PUR-R01', amount: 80000, isDebit: false }
    );
    mockAllVouchers.push(
      { ledgerName: 'SUNDRY CREDITOR A', date: '2024-10-20', voucherType: 'Payment', voucherNumber: 'PAY-R01', amount: 80000, isDebit: true },
      { ledgerName: 'HDFC BANK', date: '2024-10-20', voucherType: 'Payment', voucherNumber: 'PAY-R01', amount: 80000, isDebit: false }
    );
    mockAllVouchers.push(
      { ledgerName: 'PRINTING & STATIONERY', date: '2024-11-05', voucherType: 'Journal', voucherNumber: 'JRN-R02', amount: 30000, isDebit: true },
      { ledgerName: 'SUNDRY CREDITOR B', date: '2024-11-05', voucherType: 'Journal', voucherNumber: 'JRN-R02', amount: 30000, isDebit: false }
    );
    mockAllVouchers.push(
      { ledgerName: 'MANUFACTURING WAGES', date: '2024-12-01', voucherType: 'Payment', voucherNumber: 'PAY-D07', amount: 18000, isDebit: true },
      { ledgerName: 'HDFC BANK', date: '2024-12-01', voucherType: 'Payment', voucherNumber: 'PAY-D07', amount: 18000, isDebit: false }
    );
    mockAllVouchers.push(
      { ledgerName: 'TRAVELING EXPENSES', date: '2024-12-15', voucherType: 'Payment', voucherNumber: 'PAY-D08', amount: 9500, isDebit: true },
      { ledgerName: 'PETTY CASH', date: '2024-12-15', voucherType: 'Payment', voucherNumber: 'PAY-D08', amount: 9500, isDebit: false }
    );
    mockAllVouchers.push(
      { ledgerName: 'PRINTING & STATIONERY', date: '2025-01-20', voucherType: 'Payment', voucherNumber: 'PAY-D09', amount: 11000, isDebit: true },
      { ledgerName: 'PETTY CASH', date: '2025-01-20', voucherType: 'Payment', voucherNumber: 'PAY-D09', amount: 11000, isDebit: false }
    );

    setAllVouchersList(mockAllVouchers);
  };

  const isDebtorOrCreditor = (partyName: string, metadata: any, parentGroupName?: string): 'Sundry Debtors' | 'Sundry Creditors' | null => {
    let current = (parentGroupName || '').toUpperCase().trim();
    if (!current && metadata) {
      const nameUpper = partyName.toUpperCase().trim();
      current = (metadata.ledgerParentMap.get(nameUpper) || '').toUpperCase().trim();
    }

    const visited = new Set<string>();
    while (current && !visited.has(current)) {
      if (current === 'SUNDRY DEBTORS' || current === 'SUNDRY DEBTOR') return 'Sundry Debtors';
      if (current === 'SUNDRY CREDITORS' || current === 'SUNDRY CREDITOR') return 'Sundry Creditors';
      visited.add(current);
      current = metadata ? ((metadata.groupParentMap?.get(current) || '').toUpperCase().trim()) : '';
    }
    return null;
  };

  // Cash and loan ledger rules live in src/lib/cashScan.ts; these fall back to this screen's maps
  const isCashLedger = (ledgerName: string, metadata?: any, parentGroupName?: string): boolean =>
    libIsCashLedger(ledgerName, metadata ?? { ledgerParentMap, groupParentMap }, parentGroupName);

  const isLoanLedger = (ledgerName: string, metadata?: any): boolean =>
    libIsLoanLedger(ledgerName, metadata ?? { ledgerParentMap, groupParentMap });

  const handleLaunchCashAuditor = () => {
    let hasCash = false;
    for (const name of cashVouchersMap.keys()) {
      if (isCashLedger(name)) {
        hasCash = true;
        break;
      }
    }
    // Data loads only on Sync, so open the screen even before any sync; warn only when synced data has no cash
    if (!hasCash && cashVouchersMap.size > 0) {
      toast.error("No cash transactions found to audit.");
      return;
    }
    setSelectedSubModule('cash-auditor');
  };
  // ─── Tally Connection ──────────────────────────────────────────────
  const handleLaunchForensicAuditor = () => {
    setSelectedSubModule('forensic-audit');
  };

  const handleConnectAndRunFinalisationScrutiny = async () => {
    setIsScrutinyLoading(true);
    toast.loading("Connecting to Tally & extracting vouchers for Creditor Finalisation Scrutiny...", { id: 'creditor-finalisation' });
    try {
      const config: TallyConnectionConfig = { host: 'localhost', port: tallyPort };
      const tallyData = await fetchFinalisationDataFromTally(fromDate, evaluationDate, config);
      const obs = runCreditorFinalisationScrutiny(tallyData);
      setScrutinyObservations(obs);
      setSelectedSubModule('creditor-finalisation');
      toast.success(`Scrutiny complete! Identified ${obs.length} audit finalisation queries across 12 rule categories.`, { id: 'creditor-finalisation' });
    } catch (err: any) {
      toast.error("Failed to run Tally Finalisation Scrutiny", { id: 'creditor-finalisation', description: err.message || String(err) });
    } finally {
      setIsScrutinyLoading(false);
    }
  };

  // --- Debtors & Creditors: explicit Save to SQLite (sync is click-only) ---
  const [isSavingDebtors, setIsSavingDebtors] = useState(false);
  const handleSaveDebtorsSnapshot = async (): Promise<boolean> => {
    setIsSavingDebtors(true);
    try {
      const clientGstin = localStorage.getItem('last_active_gstin') || localStorage.getItem('monthly_audit_selected_client') || 'DEFAULT_CLIENT';
      const res = await safeApiFetch('/api/audit-storage/debtors/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_gstin: clientGstin,
          fy: getAuditFy(),
          company_name: companyName,
          debtors,
          creditors,
          metadata: { fromDate, evaluationDate, adjustments: { smallCleared, matchedKeys, matchLog } }
        })
      });
      const data = await res.json();
      if (data.success) {
        debtorsUnsaved.markSaved();
        toast.success('Debtors & creditors saved', {
          description: data.folder ? `Folder: ${data.folder}` : (data.folderError ? `Folder not written: ${data.folderError}` : undefined),
        });
        return true;
      } else {
        toast.error(`Save failed: ${data.error || 'Server error'}`);
        return false;
      }
    } catch (err: any) {
      toast.error(`Save error: ${err.message || 'Network unavailable'}`);
      return false;
    } finally {
      setIsSavingDebtors(false);
    }
  };

  const connectToTally = async () => {
    setConnectionStatus('connecting');
    try {
      const config: TallyConnectionConfig = { host: 'localhost', port: tallyPort };
      const alive = await pingTally(config);
      if (!alive) {
        setConnectionStatus('error');
        toast.error('Cannot reach Tally', { description: `TallyPrime not responding on port ${tallyPort}.` });
        return;
      }
      const info = await fetchCompanyInfo(config);
      setCompanyName(info.name);
      setConnectionStatus('connected');
      toast.success('Connected to Tally!');
    } catch (err) {
      setConnectionStatus('error');
      toast.error('Connection failed', { description: String(err) });
    }
  };

  const handleFetchTallyData = async () => {
    // One toast for the whole sync: each step updates it, the end turns it into success/error.
    const syncToastId = 'audit-tally-sync';
    setIsFetching(true);

    const safeNum = (val: string | null | undefined): number => {
      if (!val) return 0;
      const cleaned = val.replace(/[₹,\s]/g, '').replace(/Dr|Cr/gi, '').trim();
      const n = parseFloat(cleaned);
      return isNaN(n) ? 0 : Math.abs(n);
    };

    const tallyDateToISO = (tallyDate: string): string => {
      if (!tallyDate || tallyDate.length < 8) return tallyDate;
      const clean = tallyDate.replace(/[^0-9]/g, '');
      if (clean.length >= 8) {
        return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
      }
      return tallyDate;
    };

    const unescapeXml = (safe: string): string => {
      if (!safe) return '';
      return safe
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
    };

    try {
      clearTallyMetadataCache();
      const config: TallyConnectionConfig = { host: 'localhost', port: tallyPort };
      toast.loading("Fetching company info & metadata from Tally...", { id: syncToastId });
      const companyInfo = await fetchCompanyInfo(config);
      if (companyInfo && companyInfo.name) {
        setCompanyName(companyInfo.name);
      }

      const metadata = await fetchTallyMetadata(config);

      toast.loading(`Fetching all ledger closing balances as of ${evaluationDate}...`, { id: syncToastId });
      const ledgersXml = buildAuditLedgersXml(evaluationDate);
      const ledgersResp = await sendTallyRequest(ledgersXml, config, 25000);

      const activeParties = new Map<string, {
        partyName: string;
        gstin: string;
        closingBalance: number; // For Debtors/Creditors, this is the net outstanding. For Cash, it's the closing balance.
        parentGroup: 'Sundry Debtors' | 'Sundry Creditors';
        email: string;
        phone: string;
      }>();

      const parsedAllLedgers = new Map<string, { parentGroup: string; closingBalance: number; isDebit: boolean }>();

      const ledgerRegex = /<LEDGER([^>]*)>([\s\S]*?)<\/LEDGER>/ig;
      let lMatch: RegExpExecArray | null;

      while ((lMatch = ledgerRegex.exec(ledgersResp)) !== null) {
        const partyName = extractLedgerNameFromBlock(lMatch[1], lMatch[2]);
        const block = lMatch[0];

        const parentTag = block.match(/<PARENT\b[^>]*>([^<]+)<\/PARENT>/i);
        const balTag = block.match(/<CLOSINGBALANCE\b[^>]*>([^<]+)<\/CLOSINGBALANCE>/i);
        const gstinTag = block.match(/<PARTYGSTIN\b[^>]*>([^<]+)<\/PARTYGSTIN>/i);
        const emailTag = block.match(/<EMAIL\b[^>]*>([^<]+)<\/EMAIL>/i);
        const phoneTag = block.match(/<PHONE\b[^>]*>([^<]+)<\/PHONE>/i);

        if (!partyName || !parentTag) continue;

        const parentGroupName = parentTag[1].trim();

        const balStr = balTag ? balTag[1].trim() : '0';
        let rawBal = parseFloat(balStr.replace(/[₹,\s]/g, '').trim());
        if (isNaN(rawBal)) rawBal = 0;

        let isDebit = false;
        if (balTag && balTag[1].toUpperCase().includes('DR')) {
          isDebit = true;
        } else if (balTag && balTag[1].toUpperCase().includes('CR')) {
          isDebit = false;
        } else {
          isDebit = rawBal < 0;
        }

        parsedAllLedgers.set(partyName.toUpperCase(), {
          parentGroup: parentGroupName.toUpperCase(),
          closingBalance: Math.abs(rawBal),
          isDebit
        });

        const group = isDebtorOrCreditor(partyName, metadata, parentGroupName);
        if (!group) continue; // Debtors and creditors only

        const absBal = Math.abs(rawBal);
        let outstanding = 0;
        if (group === 'Sundry Debtors') {
          outstanding = isDebit ? absBal : -absBal;
        } else if (group === 'Sundry Creditors') {
          outstanding = !isDebit ? absBal : -absBal;
        } else {
          outstanding = isDebit ? absBal : -absBal; // Cash: Debit balance is positive asset
        }

        const gstin = gstinTag ? gstinTag[1].trim() : (metadata.gstinMap.get(partyName.toUpperCase()) || '');
        const email = emailTag ? emailTag[1].trim() : '';
        const phone = phoneTag ? phoneTag[1].trim() : '';

        activeParties.set(partyName.toUpperCase(), {
          partyName,
          gstin,
          closingBalance: outstanding,
          parentGroup: group || ('Cash Account' as any), // Assign a type for cash accounts
          email,
          phone
        });
      }

      const parsedFromDate = new Date(fromDate);
      const pyFromDate = new Date(parsedFromDate);
      pyFromDate.setFullYear(pyFromDate.getFullYear() - 1);
      const fromPYStr = pyFromDate.toISOString().split('T')[0];

      // Tally ignores SVTODATE for ledger closing (it returns today's balance), so vouchers are fetched up to
      // the current FY end and the ones after the selected FY are taken back off the closing below.
      const currentFyEnd = `${fyStartYear() + 1}-03-31`;
      const fetchTo = currentFyEnd > evaluationDate ? currentFyEnd : evaluationDate;
      toast.loading(`Querying transaction ledger entries for period ${fromPYStr} to ${fetchTo}...`, { id: syncToastId });
      const from = fromPYStr.replace(/-/g, '');
      const to = fetchTo.replace(/-/g, '');
      const netAfter = new Map<string, number>(); // Dr-positive movement after evaluationDate, per ledger

      const xml = buildAuditLedgerEntriesXml(from, to);
      // shortcut: one request for prior FY start..current FY end; an old FY means several years of vouchers. Split by year if Tally times out.
      const resp = await sendTallyRequest(xml, config, 120000);

      const partyVouchers = new Map<string, {
        date: string;
        voucherType: string;
        voucherNumber: string;
        amount: number;
        isDebit: boolean;
      }[]>();

      const parsedAllVouchers: { ledgerName: string; date: string; voucherType: string; voucherNumber: string; amount: number; isDebit: boolean }[] = [];

      const entryBlockRegex = /<(?:AUDIT|ALL)?LEDGERENTR(?:IES|Y)(?:\.LIST)?[^>]*>([\s\S]*?)<\/(?:AUDIT|ALL)?LEDGERENTR(?:IES|Y)(?:\.LIST)?>/ig;
      let match: RegExpExecArray | null;

      while ((match = entryBlockRegex.exec(resp)) !== null) {
        const block = match[1];
        const ledgerNameTag = block.match(/<LEDGERNAME[^>]*>([^<]+)<\/LEDGERNAME>/i);
        if (!ledgerNameTag) continue;

        const ledgerName = unescapeXml(ledgerNameTag[1]).trim().toUpperCase();

        const dateTag = block.match(/<(?:VCHDATE|DATE)[^>]*>([^<]+)<\/(?:VCHDATE|DATE)>/i);
        const numTag = block.match(/<(?:VCHNUMBER|VOUCHERNUMBER)[^>]*>([^<]+)<\/(?:VCHNUMBER|VOUCHERNUMBER)>/i);
        const typeTag = block.match(/<(?:VCHTYPE|VOUCHERTYPENAME)[^>]*>([^<]+)<\/(?:VCHTYPE|VOUCHERTYPENAME)>/i);
        const amtTag = block.match(/<AMOUNT[^>]*>([^<]+)<\/AMOUNT>/i);
        const posTag = block.match(/<ISDEEMEDPOSITIVE[^>]*>([^<]+)<\/ISDEEMEDPOSITIVE>/i);

        const vDate = dateTag ? tallyDateToISO(dateTag[1].trim()) : '';
        const idTag = block.match(/<VCHID[^>]*>([^<]+)<\/VCHID>/i);
        const vNum = numTag ? numTag[1].trim() : `#${idTag ? idTag[1].trim() : 'Ref'}`; // unnumbered vouchers stay apart
        const vType = typeTag ? typeTag[1].trim() : 'Voucher';
        const amt = amtTag ? safeNum(amtTag[1]) : 0;
        const isDebit = posTag ? posTag[1].trim() === 'Yes' : true;

        if (vDate > evaluationDate) {
          netAfter.set(ledgerName, (netAfter.get(ledgerName) || 0) + (isDebit ? amt : -amt));
          continue;
        }

        // Contra is fetched only for the cash book's running balance; other modules keep their old population
        if (amt > 0 && !/contra/i.test(vType)) {
          parsedAllVouchers.push({
            ledgerName: unescapeXml(ledgerNameTag[1]).trim(),
            date: vDate,
            voucherType: vType,
            voucherNumber: vNum,
            amount: amt,
            isDebit
          });
        }

        if (!activeParties.has(ledgerName)) continue;

        if (amt === 0) continue;

        if (!partyVouchers.has(ledgerName)) {
          partyVouchers.set(ledgerName, []);
        }

        partyVouchers.get(ledgerName)!.push({
          date: vDate,
          voucherType: vType,
          voucherNumber: vNum,
          amount: amt,
          isDebit: isDebit
        });
      }

      // Closing on evaluationDate = Tally's current closing minus the movement after it
      netAfter.forEach((net, key) => {
        const led = parsedAllLedgers.get(key);
        if (led) {
          const dr = (led.isDebit ? led.closingBalance : -led.closingBalance) - net;
          led.closingBalance = Math.abs(dr);
          led.isDebit = dr > 0;
        }
        const party = activeParties.get(key);
        if (party) party.closingBalance += party.parentGroup === 'Sundry Creditors' ? net : -net;
      });
      for (const [key, party] of activeParties) {
        if (Math.abs(party.closingBalance) < 0.01 && !isCashLedger(party.partyName, metadata)) activeParties.delete(key);
      }


      toast.loading("Processing FIFO calculations and opening balances...", { id: syncToastId });
      const parsedDebtors: AuditParty[] = [];
      const parsedCreditors: AuditParty[] = [];

      const priorDate = new Date(parsedFromDate);
      priorDate.setDate(priorDate.getDate() - 1);
      const priorDateStr = priorDate.toISOString().split('T')[0];

      for (const [key, party] of activeParties.entries()) {
        const periodVouchers = (partyVouchers.get(key) || []).filter(v => v.date >= fromDate);


        const isDebtor = party.parentGroup === 'Sundry Debtors';

        let netChange = 0;
        periodVouchers.forEach(v => {
          const change = isDebtor
            ? (v.isDebit ? v.amount : -v.amount)
            : (!v.isDebit ? v.amount : -v.amount);
          netChange += change;
        });

        const openingBal = party.closingBalance - netChange;

        const combinedVouchers = [...periodVouchers];
        if (Math.abs(openingBal) > 0.01) {
          const opIsDebit = isDebtor ? (openingBal >= 0) : (openingBal < 0);
          combinedVouchers.unshift({
            date: priorDateStr,
            voucherType: 'Opening Balance',
            voucherNumber: 'Opening Bal',
            amount: Math.abs(openingBal),
            isDebit: opIsDebit
          });
        }

        const res = computeFifoAgeing(combinedVouchers, isDebtor);

        res.totalOutstanding = party.closingBalance < 0 ? -Math.abs(party.closingBalance) : Math.abs(party.closingBalance);

        const partyData: AuditParty = {
          partyName: party.partyName,
          gstin: party.gstin,
          totalOutstanding: res.totalOutstanding,
          parentGroup: party.parentGroup,
          email: party.email,
          phone: party.phone,
          invoiceCount: res.invoiceCount,
          bills: res.openInvoices.map(bill => ({
            refNo: bill.voucherNumber || 'Invoice',
            date: bill.date,
            dueDate: bill.date,
            amount: bill.remaining
          })),
          isAdvancePending: res.isAdvancePending,
          netBalance: res.netBalance,
          periodTxCount: periodVouchers.length
        };

        if (party.parentGroup === 'Sundry Debtors') {
          parsedDebtors.push(partyData);
        } else {
          parsedCreditors.push(partyData);
        }
      }

      setDebtors(parsedDebtors);
      setCreditors(parsedCreditors);
      setVouchersMap(partyVouchers);
      setLedgerParentMap(metadata.ledgerParentMap);
      setGroupParentMap(metadata.groupParentMap);
      setAllLedgersData(parsedAllLedgers);
      setAllVouchersList(parsedAllVouchers);
      setIsDemoData(false);

      toast.success(`Sync complete: ${parsedDebtors.length} debtors, ${parsedCreditors.length} creditors.`, { id: syncToastId });
    } catch (err) {
      toast.error('Sync failed', { id: syncToastId, description: String(err) });
    } finally {
      setIsFetching(false);
    }
  };

  // ─── Cash transactions: Tally fetch via shared cash scan core (src/lib/cashScan.ts) ───
  const handleFetchCashData = async () => {
    const toastId = 'cash-tally-sync';
    setIsFetching(true);
    try {
      const currentFyEnd = `${fyStartYear() + 1}-03-31`;
      const fetchTo = currentFyEnd > evaluationDate ? currentFyEnd : evaluationDate;
      const data = await fetchCashLedgerData({ host: 'localhost', port: tallyPort }, {
        fromDate,
        evaluationDate,
        fetchTo,
        onProgress: (done, total, label) => toast.loading(`Fetching cash vouchers ${label} (${done + 1}/${total})...`, { id: toastId })
      });
      setLedgerParentMap(data.metadata.ledgerParentMap ?? new Map());
      setGroupParentMap(data.metadata.groupParentMap ?? new Map());
      setCashAccounts(data.accounts);
      setCashVouchersMap(data.cashMap);
      setCashAllVouchersList(data.entries);
      setIsDemoData(false);
      const count = [...data.cashMap.values()].reduce((s, v) => s + v.length, 0);
      toast.success(`Cash sync complete: ${data.accounts.length} cash ledger(s), ${count} cash entries.`, { id: toastId });
    } catch (err) {
      toast.error('Cash sync failed', { id: toastId, description: String(err) });
    } finally {
      setIsFetching(false);
    }
  };

  // ─── Excel File Import ─────────────────────────────────────────────
  const handleExcelImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = new Uint8Array(event.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const sheetData = XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[][];

        const parsed = parseExcelOutstandingReport(sheetData);
        if (parsed.length === 0) {
          toast.error("No valid outstanding party records found in Excel sheet");
          return;
        }

        // Split into debtors and creditors (defaulting upload to debtors, but separate if negative balance)
        const debts = parsed.filter(p => p.totalOutstanding >= 0);
        const creds = parsed.filter(p => p.totalOutstanding < 0).map(p => ({
          ...p,
          totalOutstanding: Math.abs(p.totalOutstanding),
          parentGroup: "Sundry Creditors" as const
        }));

        setDebtors(debts);
        if (creds.length > 0) {
          setCreditors(creds);
        }
        setIsDemoData(false);
        setCompanyName(file.name.split('.')[0]);
        toast.success(`Imported ${parsed.length} outstanding accounts!`);
      } catch (err) {
        toast.error("Failed to parse Excel file", { description: String(err) });
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  // ─── Export to Styled Excel ────────────────────────────────────────
  const triggerExcelExport = () => {
    exportAuditToExcel(debtors, creditors, companyName, evaluationDate);
    toast.success("Excel audit report generated successfully!");
  };

  // ─── Metrics Calculations ──────────────────────────────────────────
  const metrics = useMemo(() => {
    const totalDebtors = debtors.reduce((sum, d) => sum + d.totalOutstanding, 0);
    const totalCreditors = creditors.reduce((sum, c) => sum + c.totalOutstanding, 0);
    return { totalDebtors, totalCreditors };
  }, [debtors, creditors]);

  // --- Audit Observations Exception Scanner ---

  // --- Cash Transaction Compliance Observations (shared scan: src/lib/cashScan.ts) ---
  useEffect(() => {
    const { observations } = buildCashObservations({
      accounts: cashAccounts,
      cashMap: cashVouchersMap,
      entries: cashAllVouchersList,
      maps: { ledgerParentMap, groupParentMap },
      fromDate,
      evaluationDate
    });
    setCashAuditObservations(observations);
  }, [cashVouchersMap, cashAllVouchersList, cashAccounts, ledgerParentMap, groupParentMap, fromDate, evaluationDate]);

  const cashMetrics = useMemo(() => {
    let sec40aCount = 0;
    let sec40aAmt = 0;
    let sec269Count = 0;
    let sec269Amt = 0;
    let negCashCount = 0;
    let maxNegCash = 0;

    cashAuditObservations.forEach(obs => {
      if (obs.type === 'Disallowed Payment (40A(3))') {
        sec40aCount++;
        sec40aAmt += obs.amount;
      } else if (obs.type === 'Loan Violation (269SS/T)') {
        sec269Count++;
        sec269Amt += obs.amount;
      } else if (obs.type === 'Negative Cash Balance') {
        negCashCount++;
        if (obs.amount > maxNegCash) {
          maxNegCash = obs.amount;
        }
      }
    });

    return { sec40aCount, sec40aAmt, sec269Count, sec269Amt, negCashCount, maxNegCash };
  }, [cashAuditObservations]);

  const filteredCashObservations = useMemo(() => {
    return cashAuditObservations.filter(obs => {
      // Hide the system-generated closing balance summary row from the main log view
      if (obs.voucherNumber === 'CLOSING') {
        return false;
      }
      const matchesTab = cashTab === 'All' || obs.type.includes(cashTab);
      const matchesSearch = obs.partyName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        obs.description.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesTab && matchesSearch;
    });
  }, [cashAuditObservations, cashTab, searchQuery]);

  // --- Filtering & Sorting ---



  if (selectedSubModule === 'monthly-audit') {
    return <MonthlyAuditSuite onBack={() => { void requestLeave().then((decision) => { if (decision === 'proceed') setSelectedSubModule('menu'); }); }} />;
  }

  if (selectedSubModule === 'menu') {
    return (
      <div className="min-h-screen w-full bg-slate-50 text-slate-900 p-4 sm:p-6 lg:p-8 font-sans">
        <div className="w-full space-y-6">

          {/* ─── TOP ELEVATED HEADER BAR (Suite 05 · Live) ─── */}
          <header className="mb-3 bg-white/95 backdrop-blur-xl shadow-xs rounded-2xl px-5 py-2.5 flex flex-wrap items-center justify-between gap-4 border border-slate-200/80">
            <div className="flex items-center gap-3">
              <button
                onClick={onBack}
                className="w-10 h-10 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-all shadow-2xs group"
                title="Return to Master Central Hub"
              >
                <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
              </button>
              <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-200/70 flex items-center justify-center text-indigo-600 shrink-0 shadow-2xs">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-base sm:text-lg font-bold tracking-wide uppercase text-slate-900 leading-tight">
                    Statutory &amp; Tax Audit Workbench
                  </h1>
                  <span className="text-[10px] font-mono font-bold bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded border border-indigo-200 uppercase tracking-wider">
                    Suite 05 · Live
                  </span>
                </div>
                <p className="text-xs text-slate-500 font-mono">
                  Sampling, Analytical Procedures (SA 520), Debtors &amp; Creditors, Cash Compliance
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold font-mono px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Active Engagement
              </span>
            </div>
          </header>

          {/* Module cards: compact, tap or Enter to open */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              { key: 'debtors', title: 'Debtors and creditors', desc: 'Advances, GSTIN gaps', icon: ShieldAlert, tile: 'bg-sky-50 text-sky-600', open: () => { setSelectedSubModule('debtors-creditors'); setActiveTab('debtors'); } },
              { key: 'cash', title: 'Cash transactions', desc: 'Sec 40A(3) and 269SS/T limits, daily cash balance', icon: Layers, tile: 'bg-emerald-50 text-emerald-600', open: handleLaunchCashAuditor },
              { key: 'sa520', title: 'Analytical procedures', desc: 'SA 520 month-on-month, ratios, ledger checks', icon: Activity, tile: 'bg-purple-50 text-purple-600', open: () => { setSelectedSubModule('analytical-procedures'); setAnalyticalTab('mom'); } },
              { key: 'forensic', title: 'Forensic toolkit', desc: "Numbering gaps, Benford's Law, journal anomalies", icon: Zap, tile: 'bg-rose-50 text-rose-600', locked: !isForensicAuthorized, open: () => { if (!isForensicAuthorized) { toast.error('Access Denied', { description: 'This module has been disabled by the Administrator.' }); return; } handleLaunchForensicAuditor(); } },
              { key: 'fixed', title: 'Fixed assets', desc: 'Schedule II vs Sec 32 rates, 180-day rule, DTA/DTL', icon: Calculator, tile: 'bg-orange-50 text-orange-600', open: () => setSelectedSubModule('depreciation-auditor') },
              { key: 'expenses', title: 'Direct expenses', desc: 'Bypassed creditors, 40A(3) disallowance, Excel report', icon: FileText, tile: 'bg-cyan-50 text-cyan-700', open: () => setSelectedSubModule('direct-expenses') },
              { key: 'sampling', title: 'SA 530 sampling', desc: 'High-value, random, systematic and stratified samples', icon: Layers, tile: 'bg-indigo-50 text-indigo-600', open: () => setSelectedSubModule('audit-sampling') },
              { key: 'depreciation', title: 'Dual depreciation engine', desc: 'Companies Act Schedule II and Income Tax Sec 32 depreciation', icon: Calculator, tile: 'bg-rose-50 text-rose-600', open: () => onOpenRoute?.('depreciation') },
              { key: 'clause44', title: 'Tax audit, Clause 44', desc: 'Split expenses into GST and non-GST buckets for Form 3CD', icon: FileText, tile: 'bg-emerald-50 text-emerald-700', open: () => onOpenRoute?.('clause44') },
            ].map((c, idx) => {
              const Icon = c.icon;
              return (
                <motion.button {...cardReveal(idx)}
                  key={c.key}
                  type="button"
                  onClick={c.open}
                  aria-disabled={c.locked || undefined}
                  className="relative text-left bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm rounded-xl p-3 flex flex-col gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 aria-disabled:opacity-60 aria-disabled:cursor-not-allowed"
                >
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${c.tile}`}>
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-slate-900 leading-snug">{c.title}</p>
                    <p className="text-xs text-slate-500 leading-relaxed mt-0.5">{c.desc}</p>
                  </div>
                  {c.locked && <Lock className="absolute top-3 right-3 w-3.5 h-3.5 text-rose-500" aria-label="Disabled" />}
                </motion.button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  const handleCashExport = () => {
    const cashAcc = cashAccounts.find(acc => acc.parentGroup === 'Cash Account') || cashAccounts[0];
    const netChange = cashAcc?.netBalance || 0;
    const openingBalance = (cashAcc?.totalOutstanding || 0) - netChange;
    exportCashComplianceToExcel(cashAuditObservations, companyName, evaluationDate, openingBalance);
    toast.success("Cash Compliance Audit report exported!");
  };

    const getFyLabel = (dateStr: string): string => {
      if (!dateStr || dateStr.length < 4) return 'FY';
      const year = parseInt(dateStr.slice(0, 4), 10);
      const month = parseInt(dateStr.slice(5, 7), 10);
      if (isNaN(year)) return 'FY';
      const startYr = month >= 4 ? year : year - 1;
      const endYrShort = String(startYr + 1).slice(-2);
      return `FY ${startYr}-${endYrShort}`;
    };

  if (selectedSubModule === 'analytical-procedures') {
    const cyFyLabel = getFyLabel(fromDate);
    const pyFromDate = new Date(fromDate);
    pyFromDate.setFullYear(pyFromDate.getFullYear() - 1);
    const pyFyLabel = getFyLabel(pyFromDate.toISOString().split('T')[0]);

    const handleExportSa520 = () => {
      const wb = XLSX.utils.book_new();

      // 1. MoM Sheet
      const momRows: any[][] = [];
      momRows.push(["Month-on-Month Fluctuation Analysis (As per SA 520)"]);
      momRows.push([`Variance Alert Threshold: ${varianceThreshold}%`]);
      momRows.push([]);

      let currentRowNum = 4; // Excel 1-indexed row number
      Object.entries(computedMomData).forEach(([accName, monthlyData]) => {
        momRows.push([`${accName} Account Fluctuation`]);
        currentRowNum++;
        momRows.push(["Month", `Previous Year (PY — ${pyFyLabel})`, `Current Year (CY — ${cyFyLabel})`, "Net Change", "Variance %", "Alert Status"]);
        currentRowNum++;

        monthlyData.forEach((row) => {
          momRows.push([
            row.month,
            row.py,
            row.cy,
            { f: `=C${currentRowNum}-B${currentRowNum}` },
            { f: `=IF(B${currentRowNum}<>0, D${currentRowNum}/B${currentRowNum}, 0)` },
            { f: `=IF(ABS(E${currentRowNum})>${varianceThreshold}/100, "🚨 EXCEEDS LIMIT", "OK")` }
          ]);
          currentRowNum++;
        });
        momRows.push([]); // blank row
        currentRowNum++;
      });

      const wsMom = XLSX.utils.aoa_to_sheet(momRows);
      XLSX.utils.book_append_sheet(wb, wsMom, "MoM Fluctuation");

      // 2. Ratios Sheet
      const ratioRows: any[][] = [];
      ratioRows.push(["Financial Ratio Analysis Comparative"]);
      ratioRows.push([]);
      ratioRows.push(["Ratio Name", "Previous Period (PY)", "Current Period (CY)", "Variance %", "Auditor Verdict"]);

      computedRatios.forEach(r => {
        const changePct = r.pyValue > 0 ? ((r.cyValue - r.pyValue) / r.pyValue) * 100 : 0;
        ratioRows.push([
          r.name,
          `${r.pyValue}${r.suffix}`,
          `${r.cyValue}${r.suffix}`,
          `${changePct > 0 ? '+' : ''}${changePct.toFixed(1)}%`,
          r.interpretation
        ]);
      });

      const wsRatios = XLSX.utils.aoa_to_sheet(ratioRows);
      XLSX.utils.book_append_sheet(wb, wsRatios, "Financial Ratios");

      // 3. Ledger Scrutiny
      const scrutinyRows: any[][] = [];
      scrutinyRows.push(["Natural Balance Ledger Scrutiny & Exceptions"]);
      scrutinyRows.push([]);
      scrutinyRows.push(["Ledger Name", "Parent Group", "Expected Balance Type", "Actual Closing Balance", "Risk Severity", "Auditor Action Checklist"]);

      computedLedgerScrutiny.forEach(s => {
        scrutinyRows.push([
          s.name,
          s.parentGroup,
          s.naturalBalance,
          s.actualText,
          s.severity,
          s.recommendation
        ]);
      });

      const wsScrutiny = XLSX.utils.aoa_to_sheet(scrutinyRows);
      XLSX.utils.book_append_sheet(wb, wsScrutiny, "Ledger Scrutiny");

      XLSX.writeFile(wb, `SA_520_Analytical_Procedures_${companyName.replace(/[^a-zA-Z0-9]/g, '_')}.xlsx`);
      toast.success("SA 520 Advanced Analytical Procedures report exported!");
    };

    return (
      <div className="min-h-screen w-full bg-slate-50 text-slate-900 p-4 sm:p-8 font-sans">
        <div className="max-w-7xl mx-auto space-y-6">

          <AuditSubHeader
            title="Analytical procedures (SA 520)"
            subtitle={`${companyName} · CY ${getAuditFy()} vs PY ${pyFyLabel}`}
            onBack={() => setSelectedSubModule('menu')}
            isDemoData={isDemoData}
            connectionStatus={connectionStatus}
            companyName={companyName}
            onConnect={connectToTally}
            onSync={handleFetchTallyData}
            isFetching={isFetching}
            onExport={handleExportSa520}
          />

          {/* Headline numbers for the selected P&L head */}
          {(() => {
            const momRows = computedMomData[selectedPlAccount] || [];
            const cyTotal = momRows.reduce((s, r) => s + r.cy, 0);
            const pyTotal = momRows.reduce((s, r) => s + r.py, 0);
            const changePct = pyTotal > 0 ? ((cyTotal - pyTotal) / pyTotal) * 100 : 0;
            const flagged = momRows.filter(r => r.py > 0 && Math.abs(((r.cy - r.py) / r.py) * 100) > varianceThreshold).length;
            return (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <AuditStatCard label={`${selectedPlAccount} (CY)`} value={`₹${cyTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`} hint={cyFyLabel} />
                <AuditStatCard label={`${selectedPlAccount} (PY)`} value={`₹${pyTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`} hint={pyFyLabel} />
                <AuditStatCard label="Change" value={`${changePct.toFixed(1)}%`} tone={changePct < 0 ? 'danger' : 'neutral'} hint="CY vs PY" />
                <AuditStatCard label="Months flagged" value={flagged} tone={flagged > 0 ? 'warning' : 'positive'} hint={`Outside ±${varianceThreshold}%`} />
              </div>
            );
          })()}

          {/* Toolbar: view switch on the left, period and threshold on the right */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 lg:flex-row lg:items-center lg:justify-between">
            <AuditSegmented
              label="SA 520 views"
              value={analyticalTab}
              onChange={(key) => setAnalyticalTab(key as 'mom' | 'ratios' | 'scrutiny')}
              options={[
                { key: 'mom', label: 'Month-on-month' },
                { key: 'ratios', label: 'Ratios' },
                { key: 'scrutiny', label: 'Natural balance', count: computedLedgerScrutiny.length },
              ]}
            />
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
              <label className="flex items-center gap-2">
                <span className="font-medium text-slate-700">Financial year</span>
                <FySelect fromDate={fromDate} onChange={(from, to) => { setFromDate(from); setEvaluationDate(to); }} />
              </label>
              <label className="flex items-center gap-2">
                <span className="font-medium text-slate-700">Flag variance above</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={varianceThreshold}
                  onChange={(e) => setVarianceThreshold(Number(e.target.value))}
                  className="h-8 w-20 px-2 bg-white border border-slate-200 rounded-lg text-slate-900 outline-none focus:border-indigo-500"
                />
                <span>%</span>
              </label>
            </div>
          </div>

          {/* Content Area */}
          <AnimatePresence mode="wait">
            {analyticalTab === 'mom' && (
              <motion.div
                key="mom"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="space-y-4"
              >
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 p-4">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">Month-on-month trend</h2>
                      <p className="mt-0.5 text-xs text-slate-500">PY {pyFyLabel} vs CY {cyFyLabel}. Red bars breach the {varianceThreshold}% limit.</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-4">
                      <div className="flex gap-3 text-[11px] text-slate-500">
                        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-slate-300" />Previous year</span>
                        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" />Current year</span>
                        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />Above limit</span>
                      </div>
                      <select
                        aria-label="P&L head"
                        value={selectedPlAccount}
                        onChange={(e) => setSelectedPlAccount(e.target.value)}
                        className="h-8 max-w-[240px] rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-900 outline-none focus:border-indigo-500"
                      >
                        {plGroupsList.map((g) => (
                          <option key={g} value={g}>{g}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="p-5">
                    <div className="flex h-56 items-end justify-between gap-2 border-b border-slate-200 pb-2">
                      {(() => {
                        const dataList = computedMomData[selectedPlAccount] || [];
                        const maxVal = Math.max(0, ...dataList.flatMap(d => [d.py, d.cy]));

                        return dataList.map((d, idx) => {
                          const pyHeight = maxVal > 0 ? (d.py / maxVal) * 100 : 0;
                          const cyHeight = maxVal > 0 ? (d.cy / maxVal) * 100 : 0;
                          const changePct = d.py > 0 ? ((d.cy - d.py) / d.py) * 100 : 0;
                          const isAnomalous = Math.abs(changePct) > varianceThreshold;

                          return (
                            <div key={idx} className="group relative flex flex-1 flex-col items-center">
                              <div className="pointer-events-none absolute bottom-full z-50 mb-2 hidden w-36 rounded-lg border border-slate-200 bg-white p-2.5 text-center text-[11px] shadow-md group-hover:block">
                                <div className="mb-1 border-b border-slate-200 pb-1 font-medium text-slate-900">{d.month}</div>
                                <div className="tabular-nums text-slate-600">{cyFyLabel}: ₹{(d.cy / 1000).toFixed(0)}k</div>
                                <div className="tabular-nums text-slate-600">{pyFyLabel}: ₹{(d.py / 1000).toFixed(0)}k</div>
                                <div className={`mt-1 font-medium tabular-nums ${changePct > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                                  {changePct > 0 ? '+' : ''}{changePct.toFixed(1)}%
                                </div>
                              </div>
                              <div className="flex h-44 w-full items-end justify-center gap-1">
                                <div style={{ height: `${pyHeight}%` }} className="w-2.5 rounded-t-sm bg-slate-300 sm:w-3.5" />
                                <div style={{ height: `${cyHeight}%` }} className={`w-2.5 rounded-t-sm sm:w-3.5 ${isAnomalous ? 'bg-rose-500' : 'bg-indigo-500'}`} />
                              </div>
                              <span className="mt-2 text-[10px] text-slate-500">{d.month}</span>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </div>

                  <div className="overflow-x-auto border-t border-slate-200">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50/70 text-slate-500">
                        <tr className="border-b border-slate-200">
                          <th scope="col" className="px-4 py-2.5 text-left font-medium">Month</th>
                          <th scope="col" className="px-4 py-2.5 text-right font-medium">Previous year</th>
                          <th scope="col" className="px-4 py-2.5 text-right font-medium">Current year</th>
                          <th scope="col" className="px-4 py-2.5 text-right font-medium">Change</th>
                          <th scope="col" className="px-4 py-2.5 text-right font-medium">Variance</th>
                          <th scope="col" className="px-4 py-2.5 text-center font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(() => {
                          const dataList = computedMomData[selectedPlAccount] || [];
                          return dataList.map((row, idx) => {
                            const change = row.cy - row.py;
                            const pct = row.py > 0 ? (change / row.py) * 100 : 0;
                            const isAnomalous = Math.abs(pct) > varianceThreshold;

                            return (
                              <tr key={idx} className="transition-colors hover:bg-slate-50">
                                <td className="px-4 py-2.5 font-medium text-slate-800">{row.month}</td>
                                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600">₹{row.py.toLocaleString('en-IN')}</td>
                                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">₹{row.cy.toLocaleString('en-IN')}</td>
                                <td className={`px-4 py-2.5 text-right font-mono tabular-nums ${change > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                                  {change > 0 ? '+' : ''}₹{change.toLocaleString('en-IN')}
                                </td>
                                <td className={`px-4 py-2.5 text-right font-mono tabular-nums ${isAnomalous ? 'font-medium text-rose-600' : 'text-slate-600'}`}>
                                  {pct > 0 ? '+' : ''}{pct.toFixed(1)}%
                                </td>
                                <td className="px-4 py-2.5 text-center">
                                  <AuditPill tone={isAnomalous ? 'danger' : 'positive'}>{isAnomalous ? 'Above limit' : 'Within limit'}</AuditPill>
                                </td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                    </table>
                  </div>
                </div>
              </motion.div>
            )}

            {analyticalTab === 'ratios' && (
              <motion.div
                key="ratios"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3"
              >
                {computedRatios.map((r, idx) => {
                  const changePct = r.pyValue > 0 ? ((r.cyValue - r.pyValue) / r.pyValue) * 100 : 0;
                  const total = r.pyValue + r.cyValue;
                  return (
                    <div key={idx} className="flex flex-col rounded-xl border border-slate-200 bg-white p-5">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="text-sm font-semibold text-slate-900">{r.name}</h3>
                        <AuditPill tone={r.status === 'Good' ? 'positive' : 'warning'}>{r.status}</AuditPill>
                      </div>

                      <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span className="font-mono text-2xl font-semibold tabular-nums text-slate-900">{r.cyValue}{r.suffix}</span>
                        <span className={`text-xs font-medium tabular-nums ${changePct > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {changePct > 0 ? '+' : ''}{changePct.toFixed(1)}% vs PY
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs tabular-nums text-slate-500">PY {r.pyValue}{r.suffix}</p>

                      <div className="mt-3 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div style={{ width: `${total > 0 ? (r.pyValue / total) * 100 : 0}%` }} className="h-full bg-slate-300" />
                        <div style={{ width: `${total > 0 ? (r.cyValue / total) * 100 : 0}%` }} className="h-full bg-indigo-500" />
                      </div>

                      <p className="mt-4 flex-1 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
                        <span className="font-medium text-slate-800">Auditor view. </span>{r.interpretation}
                      </p>
                    </div>
                  );
                })}
              </motion.div>
            )}

            {analyticalTab === 'scrutiny' && (
              <motion.div
                key="scrutiny"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white"
              >
                <div className="border-b border-slate-200 p-4">
                  <h2 className="text-sm font-semibold text-slate-900">Natural balance exceptions</h2>
                  <p className="mt-0.5 text-xs text-slate-500">Ledgers whose closing balance is on the opposite side to their natural balance.</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50/70 text-slate-500">
                      <tr className="border-b border-slate-200">
                        <th scope="col" className="px-4 py-2.5 text-left font-medium">Ledger</th>
                        <th scope="col" className="px-4 py-2.5 text-left font-medium">Group</th>
                        <th scope="col" className="px-4 py-2.5 text-center font-medium">Natural balance</th>
                        <th scope="col" className="px-4 py-2.5 text-right font-medium">Closing balance</th>
                        <th scope="col" className="px-4 py-2.5 text-center font-medium">Severity</th>
                        <th scope="col" className="px-4 py-2.5 text-left font-medium">Recommendation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {computedLedgerScrutiny.map((row, idx) => (
                        <tr key={idx} className="transition-colors hover:bg-slate-50">
                          <td className="px-4 py-2.5 font-medium text-slate-900">{row.name}</td>
                          <td className="px-4 py-2.5 text-slate-600">{row.parentGroup}</td>
                          <td className="px-4 py-2.5 text-center text-slate-600">{row.naturalBalance}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-rose-600">{row.actualText}</td>
                          <td className="px-4 py-2.5 text-center">
                            <AuditPill tone={row.severity === 'High' ? 'danger' : row.severity === 'Medium' ? 'warning' : 'info'}>{row.severity}</AuditPill>
                          </td>
                          <td className="max-w-sm px-4 py-2.5 leading-relaxed text-slate-700">{row.recommendation}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

        </div>
      </div>
    );
  }

  if (selectedSubModule === 'cash-auditor') {
    return (
      <div className="min-h-screen w-full bg-slate-50 text-slate-900 p-4 sm:p-8 font-sans">
        <div className="max-w-7xl mx-auto space-y-6">

          <AuditSubHeader
            title="Cash transactions"
            subtitle={`${companyName} · Sec 40A(3), 269SS and 269T`}
            onBack={() => setSelectedSubModule('menu')}
            isDemoData={isDemoData}
            connectionStatus={connectionStatus}
            companyName={companyName}
            onConnect={connectToTally}
            onSync={handleFetchCashData}
            isFetching={isFetching}
            onExport={handleCashExport}
            exportDisabled={cashAuditObservations.length === 0}
          />

          {/* Review period */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500">Exceptions for the selected financial year</p>
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <span className="font-medium text-slate-700">Financial year</span>
              <FySelect fromDate={fromDate} onChange={(from, to) => { setFromDate(from); setEvaluationDate(to); }} />
            </label>
          </div>

          {/* Headline numbers */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <AuditStatCard
              label="Sec 40A(3) cases"
              value={cashMetrics.sec40aCount}
              tone="danger"
              hint={`Impacted ₹${cashMetrics.sec40aAmt.toLocaleString('en-IN')} · limit ₹10,000 a day`}
            />
            <AuditStatCard
              label="Sec 269SS/T cases"
              value={cashMetrics.sec269Count}
              tone="warning"
              hint={`Penal ₹${cashMetrics.sec269Amt.toLocaleString('en-IN')} · limit ₹20,000 cash loan`}
            />
            <AuditStatCard
              label="Negative cash days"
              value={cashMetrics.negCashCount}
              tone={cashMetrics.negCashCount > 0 ? 'warning' : 'positive'}
              hint={`Deepest -₹${cashMetrics.maxNegCash.toLocaleString('en-IN')}`}
            />
          </div>

          {/* Toolbar: filter by exception type, search on the right */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 lg:flex-row lg:items-center lg:justify-between">
            <AuditSegmented
              label="Exception type"
              value={cashTab}
              onChange={(key) => setCashTab(key as typeof cashTab)}
              options={[
                { key: 'All', label: 'All exceptions', count: cashAuditObservations.length },
                { key: 'Disallowed Payment (40A(3))', label: 'Sec 40A(3)', count: cashMetrics.sec40aCount },
                { key: 'Loan Violations', label: 'Sec 269SS/T', count: cashMetrics.sec269Count },
                { key: 'Negative Balance', label: 'Negative cash', count: cashMetrics.negCashCount },
              ]}
            />
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <input
                type="text"
                aria-label="Search party or details"
                placeholder="Search party or details"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-8 w-full lg:w-72 pl-8 pr-3 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {/* Exceptions table */}
          {filteredCashObservations.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white py-14 text-center">
              <p className="text-sm font-medium text-slate-700">No matching cash exceptions</p>
              <p className="mt-1 text-xs text-slate-500">Try another exception type or clear the search.</p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50/70 text-slate-500">
                    <tr className="border-b border-slate-200">
                      <th scope="col" className="px-4 py-2.5 text-left font-medium">Date</th>
                      <th scope="col" className="px-4 py-2.5 text-left font-medium">Violation</th>
                      <th scope="col" className="px-4 py-2.5 text-left font-medium">Party and voucher</th>
                      <th scope="col" className="px-4 py-2.5 text-left font-medium">Details and recommendation</th>
                      <th scope="col" className="px-4 py-2.5 text-right font-medium">Amount</th>
                      <th scope="col" className="px-4 py-2.5 text-center font-medium">Severity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredCashObservations.map(obs => (
                      <tr key={`${obs.date}-${obs.voucherNumber}-${obs.partyName}`} className="align-top transition-colors hover:bg-slate-50">
                        <td className="whitespace-nowrap px-4 py-3 font-mono tabular-nums text-slate-600">{obs.date}</td>
                        <td className="px-4 py-3">
                          <AuditPill tone={obs.type === 'Disallowed Payment (40A(3))' ? 'danger' : obs.type === 'Loan Violation (269SS/T)' ? 'warning' : 'info'}>
                            {obs.type}
                          </AuditPill>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{obs.partyName}</div>
                          <div className="mt-0.5 font-mono text-[11px] text-slate-500">{obs.voucherNumber}</div>
                          {obs.voucherRefs && obs.voucherRefs.length > 1 && (
                            <details className="mt-1 text-[11px] text-slate-600">
                              <summary className="cursor-pointer font-semibold text-indigo-700">Show {obs.voucherRefs.length} vouchers</summary>
                              <div className="mt-1 max-h-40 overflow-y-auto font-mono leading-relaxed">{obs.voucherRefs.join(', ')}</div>
                            </details>
                          )}
                        </td>
                        <td className="max-w-md px-4 py-3">
                          <div className="leading-relaxed text-slate-700">{obs.description}</div>
                          <div className="mt-1.5 text-[11px] text-emerald-700">
                            <span className="font-medium">Recommendation: </span>{obs.recommendation}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900">₹{obs.amount.toLocaleString('en-IN')}</td>
                        <td className="px-4 py-3 text-center">
                          <AuditPill tone={obs.severity === 'High' ? 'danger' : 'warning'}>{obs.severity}</AuditPill>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (selectedSubModule === 'audit-sampling') {
    const totalPopulation = periodVouchers.length;
    const sampleSize = sampledItems.length;

    const filteredSamples = sampledItems.filter(item => {
      const wp = samplingWorkingPapers[item.id];
      const status = wp?.verificationStatus || 'Unverified';
      const matchesSearch = item.ledgerName.toLowerCase().includes(samplingSearchQuery.toLowerCase()) ||
                            item.voucherNumber.toLowerCase().includes(samplingSearchQuery.toLowerCase()) ||
                            item.voucherType.toLowerCase().includes(samplingSearchQuery.toLowerCase());
      const matchesStatus = samplingStatusFilter === 'All' || status === samplingStatusFilter;
      return matchesSearch && matchesStatus;
    });

    const stats = {
      verified: sampledItems.filter(item => (samplingWorkingPapers[item.id]?.verificationStatus || 'Unverified') === 'Verified').length,
      missing: sampledItems.filter(item => (samplingWorkingPapers[item.id]?.verificationStatus || 'Unverified') === 'Document Missing').length,
      queries: sampledItems.filter(item => (samplingWorkingPapers[item.id]?.verificationStatus || 'Unverified') === 'Query Raised').length,
      unverified: sampledItems.filter(item => (samplingWorkingPapers[item.id]?.verificationStatus || 'Unverified') === 'Unverified').length
    };

    const handleExportSampling = () => {
      exportSamplingToExcel(
        sampledItems,
        samplingWorkingPapers,
        companyName,
        `${fromDate} to ${evaluationDate}`
      );
      toast.success("SA 530 Audit Sampling working papers exported!");
    };

    return (
      <div className="min-h-screen w-full bg-slate-50/40 text-slate-900 p-4 sm:p-8 font-sans">
        <div className="max-w-7xl mx-auto space-y-6">

          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
            <div className="flex items-center gap-4">
              <button
                onClick={() => setSelectedSubModule('menu')}
                className="w-10 h-10 bg-slate-800/80 border border-slate-200 rounded-xl flex items-center justify-center hover:bg-slate-700 hover:text-slate-900 transition-all text-slate-600"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div>
                <h1 className="text-3xl font-black tracking-tight">
                  <span className="bg-gradient-to-r from-indigo-400 to-violet-400 bg-clip-text text-transparent">
                    SA 530 Audit Sampling Hub
                  </span>
                </h1>
                <p className="text-xs text-slate-600 mt-1 flex items-center gap-2">
                  <span>Statistical &amp; Judgemental Sampling Verification Board</span>
                  {isDemoData && (
                    <span className="px-2 py-0.5 rounded bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 text-[9px] font-bold uppercase tracking-wider animate-pulse">
                      Simulation Mode
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 self-start md:self-end">
              {lastSavedSample && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Saved {lastSavedSample}
                </span>
              )}
              {savedSampleHistory.length > 0 && (
                <button
                  onClick={() => setShowHistoryModal(true)}
                  className="px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border border-slate-200 shadow-2xs"
                  title="View & load previously saved audit samples"
                >
                  <History className="w-4 h-4 text-slate-500" />
                  Saved Papers ({savedSampleHistory.length})
                </button>
              )}
              <button
                onClick={handleSaveSamplingPaper}
                disabled={isSavingSample}
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-md shadow-emerald-900/20 hover:scale-[1.02] disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {isSavingSample ? 'Saving...' : 'Save SA 530 Paper'}
              </button>
              <button
                onClick={handleExportSampling}
                className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-md shadow-indigo-900/30 hover:scale-[1.02]"
              >
                <Download className="w-4 h-4" /> Export Working Papers (Excel)
              </button>
            </div>
          </div>

          {/* Top Controls: Tally Connection & Configuration */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Tally Integration */}
            <div className="lg:col-span-2 bg-white/30 border border-slate-850 rounded-2xl p-5 backdrop-blur-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-3">
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${connectionStatus === 'connected' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-slate-800 text-slate-500 border border-slate-200'}`}>
                    <Server className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Tally Prime Port Setup</h2>
                    <p className="text-[10px] text-slate-500">Live Client Integration</p>
                  </div>
                </div>
                <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-3 py-1">
                  <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mr-2">Port:</span>
                  <input
                    type="number"
                    value={tallyPort}
                    onChange={(e) => setTallyPort(Number(e.target.value))}
                    className="w-16 bg-transparent text-xs text-slate-900 focus:outline-none font-bold"
                  />
                </div>
                <button
                  onClick={connectToTally}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all border ${
                    connectionStatus === 'connected'
                      ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'
                      : 'bg-slate-800 border-slate-750 text-slate-700 hover:bg-slate-700 hover:text-slate-900'
                  }`}
                >
                  {connectionStatus === 'connecting' ? 'Connecting...' : (connectionStatus === 'connected' ? 'Connected' : 'Connect')}
                </button>
                <button
                  onClick={handleFetchTallyData}
                  disabled={connectionStatus !== 'connected' || isFetching}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:hover:bg-indigo-600 text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5"
                >
                  {isFetching ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  Sync Tally Database
                </button>
              </div>

              {/* Company Info */}
              <div className="text-right flex items-center gap-3 self-start md:self-center">
                <div className={`w-2 h-2 rounded-full ${connectionStatus === 'connected' ? 'bg-emerald-500 animate-pulse' : 'bg-slate-600'}`} />
                <span className="text-xs text-slate-600 font-semibold font-mono whitespace-nowrap">
                  Entity: <span className="text-slate-900 font-bold">{companyName}</span>
                </span>
              </div>
            </div>

            {/* Date Parameters */}
            <div className="bg-white/30 border border-slate-850 rounded-2xl p-5 backdrop-blur-sm flex flex-col justify-center space-y-3">
              <div>
                <label className="text-[10px] text-slate-600 font-bold uppercase tracking-wider mb-1 block">Financial Year</label>
                <FySelect fromDate={fromDate} onChange={(from, to) => { setFromDate(from); setEvaluationDate(to); }} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs text-slate-900 outline-none focus:border-indigo-500/50 cursor-pointer" />
              </div>
            </div>
          </div>

          {/* Dynamic Grid Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

            {/* Left Column: Config Panel */}
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xl space-y-5">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-200">
                  <Filter className="w-4.5 h-4.5 text-indigo-400" />
                  <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">Sampling Method</h3>
                </div>

                <div className="space-y-4">
                  {/* Method Select */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] text-slate-600 font-bold uppercase">Selection Type</label>
                    <select
                      value={samplingConfig.method}
                      onChange={(e) => setSamplingConfig(prev => ({ ...prev, method: e.target.value as any }))}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-indigo-500/50"
                    >
                      <option value="high-value">High-Value Focus (Judgemental)</option>
                      <option value="random">Random Sampling (Statistical)</option>
                      <option value="systematic">Systematic Interval Selection</option>
                      <option value="stratified">Stratified Percentages</option>
                    </select>
                  </div>

                  {/* High Value Fields */}
                  {samplingConfig.method === 'high-value' && (
                    <div className="space-y-1.5">
                      <label className="text-[10px] text-slate-600 font-bold uppercase">Voucher Value Threshold (₹)</label>
                      <input
                        type="number"
                        value={samplingConfig.highValueThreshold}
                        onChange={(e) => setSamplingConfig(prev => ({ ...prev, highValueThreshold: Number(e.target.value) }))}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-indigo-500/50 font-bold font-mono"
                      />
                    </div>
                  )}

                  {/* Random Fields */}
                  {samplingConfig.method === 'random' && (
                    <div className="space-y-1.5">
                      <label className="text-[10px] text-slate-600 font-bold uppercase">Sample Count Limit</label>
                      <input
                        type="number"
                        value={samplingConfig.randomCount}
                        onChange={(e) => setSamplingConfig(prev => ({ ...prev, randomCount: Number(e.target.value) }))}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-indigo-500/50 font-bold font-mono"
                      />
                    </div>
                  )}

                  {/* Systematic Fields */}
                  {samplingConfig.method === 'systematic' && (
                    <div className="space-y-1.5">
                      <label className="text-[10px] text-slate-600 font-bold uppercase">Voucher Interval Step (N-th)</label>
                      <input
                        type="number"
                        value={samplingConfig.systematicInterval}
                        onChange={(e) => setSamplingConfig(prev => ({ ...prev, systematicInterval: Number(e.target.value) }))}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-indigo-500/50 font-bold font-mono"
                      />
                    </div>
                  )}

                  {/* Stratified Fields */}
                  {samplingConfig.method === 'stratified' && (
                    <div className="space-y-3 bg-slate-50/60 p-4 rounded-xl border border-slate-850">
                      <div className="text-[9px] text-slate-600 font-bold uppercase tracking-wider mb-1">Stratum Selection Rates</div>
                      
                      <div className="grid grid-cols-3 gap-2">
                        <div className="space-y-1">
                          <span className="text-[8px] text-slate-500 font-bold block font-mono">HIGH (&gt;1L)</span>
                          <input
                            type="number"
                            value={samplingConfig.stratifiedPercentHigh}
                            onChange={(e) => setSamplingConfig(prev => ({ ...prev, stratifiedPercentHigh: Number(e.target.value) }))}
                            className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs text-slate-900 font-mono text-center font-bold"
                          />
                          <span className="text-[8px] text-slate-600 block text-center">%</span>
                        </div>
                        <div className="space-y-1">
                          <span className="text-[8px] text-slate-500 font-bold block font-mono">MED (20k-1L)</span>
                          <input
                            type="number"
                            value={samplingConfig.stratifiedPercentMedium}
                            onChange={(e) => setSamplingConfig(prev => ({ ...prev, stratifiedPercentMedium: Number(e.target.value) }))}
                            className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs text-slate-900 font-mono text-center font-bold"
                          />
                          <span className="text-[8px] text-slate-600 block text-center">%</span>
                        </div>
                        <div className="space-y-1">
                          <span className="text-[8px] text-slate-500 font-bold block font-mono">LOW (&lt;20k)</span>
                          <input
                            type="number"
                            value={samplingConfig.stratifiedPercentLow}
                            onChange={(e) => setSamplingConfig(prev => ({ ...prev, stratifiedPercentLow: Number(e.target.value) }))}
                            className="w-full bg-white border border-slate-200 rounded px-2 py-1 text-xs text-slate-900 font-mono text-center font-bold"
                          />
                          <span className="text-[8px] text-slate-600 block text-center">%</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Standard Guidance Info */}
                  <div className="bg-indigo-950/20 border border-indigo-500/10 p-3.5 rounded-xl text-[11px] text-slate-600 leading-relaxed font-sans">
                    <span className="font-bold text-indigo-400 uppercase tracking-wider block mb-1 font-mono">💡 SA 530 Compliance Guidance</span>
                    {samplingConfig.method === 'high-value' && 'Judgemental focus scans 100% of large financial items, covering maximum statement value while bypassing low-risk transactions.'}
                    {samplingConfig.method === 'random' && 'Statistical random sampling selects an unbiased cross-section of vouchers, enabling mathematical projections of error ratios.'}
                    {samplingConfig.method === 'systematic' && 'Systematic interval sampling selects items based on chronological order. Ensure the list has no cyclical patterns to avoid selection bias.'}
                    {samplingConfig.method === 'stratified' && 'Stratified sampling segments the dataset by size to apply higher audit focus on large risk brackets and smaller percentages to low-value pools.'}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Working Papers Panel */}
            <div className="lg:col-span-2 space-y-6">

              {/* Stats Row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow shadow-slate-950 space-y-2">
                  <div className="text-[9.5px] text-slate-500 font-bold uppercase tracking-wider font-mono">Voucher Population</div>
                  <h4 className="text-xl font-bold text-slate-900 font-mono">{totalPopulation}</h4>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow shadow-slate-950 space-y-2">
                  <div className="text-[9.5px] text-slate-500 font-bold uppercase tracking-wider font-mono">Sample Size</div>
                  <h4 className="text-xl font-bold text-indigo-400 font-mono">{sampleSize} <span className="text-[10px] text-slate-500 font-normal">({totalPopulation > 0 ? ((sampleSize / totalPopulation) * 100).toFixed(1) : 0}%)</span></h4>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow shadow-slate-950 space-y-2">
                  <div className="text-[9.5px] text-slate-500 font-bold uppercase tracking-wider font-mono">Verified Samples</div>
                  <h4 className="text-xl font-bold text-emerald-400 font-mono">{stats.verified} <span className="text-[10px] text-slate-500 font-normal">({sampleSize > 0 ? ((stats.verified / sampleSize) * 100).toFixed(0) : 0}%)</span></h4>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow shadow-slate-950 space-y-2">
                  <div className="text-[9.5px] text-slate-500 font-bold uppercase tracking-wider font-mono">Outstanding Queries</div>
                  <h4 className="text-xl font-bold text-rose-450 font-mono">{stats.missing + stats.queries}</h4>
                </div>
              </div>

              {/* Working Papers Grid Panel */}
              <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xl space-y-6">

                {/* Filter and Search controls */}
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs">
                      <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mr-2">Audit Status:</span>
                      <select
                        value={samplingStatusFilter}
                        onChange={(e) => setSamplingStatusFilter(e.target.value as any)}
                        className="bg-transparent text-slate-900 font-bold focus:outline-none select-dark"
                      >
                        <option value="All">All Vouchers</option>
                        <option value="Verified">Verified Only</option>
                        <option value="Document Missing">Document Missing Only</option>
                        <option value="Query Raised">Query Raised Only</option>
                        <option value="Unverified">Unverified Only</option>
                      </select>
                    </div>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-500" />
                    <input
                      type="text"
                      placeholder="Search ledger or number..."
                      value={samplingSearchQuery}
                      onChange={(e) => setSamplingSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-500 focus:outline-none focus:border-indigo-500/40"
                    />
                  </div>
                </div>

                {filteredSamples.length === 0 ? (
                  <div className="text-center py-16 bg-slate-50/20 border border-slate-850 rounded-2xl">
                    <p className="text-sm text-slate-500 font-medium">No sampled vouchers match the current filters.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 text-[10px] font-bold uppercase tracking-wider">
                          <th className="text-left py-3 px-3">Date</th>
                          <th className="text-left py-3 px-3">Voucher Details</th>
                          <th className="text-left py-3 px-3">Account Name</th>
                          <th className="text-right py-3 px-3 font-mono">Amount</th>
                          <th className="text-center py-3 px-3">Stratum</th>
                          <th className="text-center py-3 px-3 min-w-[130px]">Verification Status</th>
                          <th className="text-left py-3 px-3 min-w-[200px]">Remarks / Auditor Notes</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredSamples.map(item => {
                          const wp = samplingWorkingPapers[item.id];
                          const status = wp?.verificationStatus || 'Unverified';
                          const remarks = wp?.auditorRemarks || '';

                          return (
                            <tr
                              key={item.id}
                              className="border-b border-slate-850 hover:bg-white/20 transition-all text-xs font-sans"
                            >
                              <td className="py-3 px-3 text-slate-600 font-mono whitespace-nowrap">{item.date}</td>
                              <td className="py-3 px-3 text-slate-600 font-mono text-[11px] whitespace-nowrap">
                                {item.voucherType} ({item.voucherNumber})
                              </td>
                              <td className="py-3 px-3 font-bold text-slate-900">{item.ledgerName}</td>
                              <td className="py-3 px-3 text-right font-mono font-bold text-slate-800">
                                ₹{item.amount.toLocaleString('en-IN')}
                              </td>
                              <td className="py-3 px-3 text-center">
                                <span className="text-[10px] px-2 py-0.5 rounded bg-slate-50 text-slate-500 font-mono border border-slate-850">
                                  {item.stratum || 'N/A'}
                                </span>
                              </td>
                              <td className="py-3 px-3 text-center">
                                <select
                                  value={status}
                                  onChange={(e) => updateWorkingPaper(item.id, e.target.value as any, remarks)}
                                  className={`px-2 py-1 rounded text-[10px] font-bold outline-none border transition-all cursor-pointer ${
                                    status === 'Verified' ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-450' :
                                    status === 'Document Missing' ? 'bg-rose-500/10 border-rose-500/25 text-rose-450' :
                                    status === 'Query Raised' ? 'bg-amber-500/10 border-amber-500/25 text-amber-450' :
                                    'bg-slate-50 border-slate-200 text-slate-600'
                                  }`}
                                >
                                  <option value="Unverified">🔘 Unverified</option>
                                  <option value="Verified">🟢 Verified</option>
                                  <option value="Document Missing">🔴 Doc Missing</option>
                                  <option value="Query Raised">🟡 Query Raised</option>
                                </select>
                              </td>
                              <td className="py-3 px-3">
                                <input
                                  type="text"
                                  placeholder="Add comments/remarks..."
                                  value={remarks}
                                  onChange={(e) => updateWorkingPaper(item.id, status, e.target.value)}
                                  className="w-full bg-slate-50 border border-slate-850 hover:border-slate-200 focus:border-indigo-500/40 rounded px-2.5 py-1 text-[11px] text-slate-800 outline-none placeholder-slate-600 transition-all"
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

              </div>

            </div>

          </div>

          {/* Saved SA 530 Papers Modal */}
          {showHistoryModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/50 backdrop-blur-xs p-4">
              <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-2xl w-full p-6 space-y-4 max-h-[85vh] flex flex-col">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <History className="w-5 h-5 text-indigo-600" />
                    <h3 className="font-bold text-slate-900 text-base">Saved SA 530 Sampling Workpapers</h3>
                  </div>
                  <button
                    onClick={() => setShowHistoryModal(false)}
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-600 hover:bg-slate-100 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto space-y-3 pr-1">
                  {savedSampleHistory.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">No saved sampling papers found for this client and FY.</p>
                  ) : (
                    savedSampleHistory.map((sample) => (
                      <div
                        key={sample.id}
                        className="p-4 rounded-xl border border-slate-200 hover:border-indigo-300 bg-slate-50/50 hover:bg-indigo-50/20 transition-all flex items-center justify-between gap-4"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900 text-sm">{sample.audit_area || 'Audit Sample'}</span>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 font-semibold">
                              FY {sample.fy}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500">
                            Saved on: {new Date(sample.updated_at).toLocaleString('en-IN')} &bull; Sample Count: {Array.isArray(sample.sample_vouchers) ? sample.sample_vouchers.length : 'N/A'}
                          </p>
                          {sample.parameters && (
                            <p className="text-[11px] text-slate-600">
                              Method: <strong className="capitalize">{sample.parameters.method}</strong>
                              {sample.parameters.highValueThreshold ? ` (Threshold: ₹${Number(sample.parameters.highValueThreshold).toLocaleString('en-IN')})` : ''}
                            </p>
                          )}
                        </div>
                        <button
                          onClick={() => handleLoadSpecificPaper(sample)}
                          className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold transition-all shrink-0 shadow-2xs"
                        >
                          Load Paper
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <div className="flex justify-end pt-3 border-t border-slate-100">
                  <button
                    onClick={() => setShowHistoryModal(false)}
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}

        </div>
      </div>
    );
  }

  if (selectedSubModule === 'direct-expenses') {
    const handleExportDirectExpenses = () => {
      exportDirectExpensesToExcel(
        directExpenseResults.observations,
        directExpenseResults.ledgerSummaries,
        directExpenseResults.totalAuditedExpenses,
        directExpenseResults.totalBypassedAmount,
        directExpenseResults.bypassedPercentage,
        companyName,
        `${fromDate} to ${evaluationDate}`
      );
      toast.success("Direct Expenses compliance report exported successfully!");
    };

    // Filter observations based on search & selectors
    const filteredObservations = directExpenseResults.observations.filter(o => {
      const matchesSearch = o.ledgerName.toLowerCase().includes(directExpSearch.toLowerCase()) ||
                            o.description.toLowerCase().includes(directExpSearch.toLowerCase()) ||
                            o.paymentLedger.toLowerCase().includes(directExpSearch.toLowerCase());
      const matchesRisk = directExpRiskFilter === 'All' || o.riskLevel === directExpRiskFilter;
      const matchesLedger = directExpLedgerFilter === 'All' || o.ledgerName.toUpperCase() === directExpLedgerFilter.toUpperCase();
      return matchesSearch && matchesRisk && matchesLedger;
    });

    const uniqueLedgers = Array.from(new Set(directExpenseResults.observations.map(o => o.ledgerName)));

    return (
      <div className="min-h-screen w-full bg-white text-slate-800 p-4 sm:p-8 font-sans selection:bg-cyan-500/30">
        <div className="max-w-7xl mx-auto space-y-6">

          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setSelectedSubModule('menu')}
                aria-label="Back"
                className="w-9 h-9 bg-white border border-slate-200 rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-50 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <div>
                <h1 className="text-lg font-semibold text-slate-900">Direct expenses</h1>
                <p className="text-xs text-slate-500">{companyName} · {fromDate} to {evaluationDate}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isDemoData && (
                <span className="text-[11px] bg-amber-50 border border-amber-200 text-amber-700 px-2.5 py-1 rounded-full font-medium">Demo data</span>
              )}
              <button
                onClick={connectToTally}
                disabled={connectionStatus === 'connecting'}
                className="h-9 px-3 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-lg flex items-center gap-1.5 border border-slate-300 disabled:opacity-40 transition-colors"
              >
                {connectionStatus === 'connecting' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Wifi className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />}
                {connectionStatus === 'connected' ? 'Connected' : (connectionStatus === 'connecting' ? 'Connecting...' : 'Connect to Tally')}
              </button>
              <button
                onClick={handleFetchTallyData}
                disabled={connectionStatus !== 'connected' || isFetching}
                className="h-9 px-3 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 disabled:opacity-40 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
                {isFetching ? 'Syncing...' : 'Sync'}
              </button>
              <button
                onClick={handleExportDirectExpenses}
                className="h-9 px-3 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-lg flex items-center gap-1.5 border border-slate-300 transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                Export
              </button>
            </div>
          </div>

          {/* Period controls */}
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <label className="flex items-center gap-1.5">
              Financial year
              <FySelect fromDate={fromDate} onChange={(from, to) => { setFromDate(from); setEvaluationDate(to); }} />
            </label>
          </div>

          {/* Stats Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-lg space-y-4 hover:border-slate-750 transition-all">
              <div className="flex items-center justify-between text-slate-600">
                <span className="text-[10px] font-bold uppercase tracking-wider">Total Audited Expenses</span>
                <Calculator className="w-4 h-4 text-slate-500" />
              </div>
              <div className="space-y-1">
                <h3 className="text-2xl font-black text-slate-900">₹{directExpenseResults.totalAuditedExpenses.toLocaleString('en-IN')}</h3>
                <p className="text-[10px] text-slate-500">Debits to Direct &amp; Indirect ledger groups</p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-lg space-y-4 hover:border-slate-750 transition-all">
              <div className="flex items-center justify-between text-slate-600">
                <span className="text-[10px] font-bold uppercase tracking-wider">Bypassed Direct Payments</span>
                <Layers className="w-4 h-4 text-blue-700 font-bold" />
              </div>
              <div className="space-y-1">
                <h3 className="text-2xl font-black text-blue-700 font-bold">₹{directExpenseResults.totalBypassedAmount.toLocaleString('en-IN')}</h3>
                <p className="text-[10px] text-slate-600 font-bold uppercase tracking-wider">
                  {directExpenseResults.observations.length} Flagged Vouchers
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-lg space-y-4 hover:border-slate-750 transition-all">
              <div className="flex items-center justify-between text-slate-600">
                <span className="text-[10px] font-bold uppercase tracking-wider">Internal Control Bypass Ratio</span>
                <TrendingUp className="w-4 h-4 text-indigo-400" />
              </div>
              <div className="flex items-center gap-3">
                <div className="space-y-1 flex-1">
                  <h3 className="text-2xl font-black text-slate-900">{directExpenseResults.bypassedPercentage.toFixed(1)}%</h3>
                  <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                    <div 
                      className={`h-full rounded-full ${
                        directExpenseResults.bypassedPercentage > 30 ? 'bg-rose-500' : (directExpenseResults.bypassedPercentage > 15 ? 'bg-amber-500' : 'bg-emerald-500')
                      }`} 
                      style={{ width: `${Math.min(100, directExpenseResults.bypassedPercentage)}%` }} 
                    />
                  </div>
                </div>
                <span className={`px-2 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider ${
                  directExpenseResults.bypassedPercentage > 30 ? 'bg-rose-500/10 text-rose-600 border border-rose-500/20' : 
                  (directExpenseResults.bypassedPercentage > 15 ? 'bg-amber-500/10 text-amber-700 border border-amber-500/20' : 
                  'bg-emerald-500/10 text-emerald-600 border border-emerald-500/20')
                }`}>
                  {directExpenseResults.bypassedPercentage > 30 ? 'Critical' : (directExpenseResults.bypassedPercentage > 15 ? 'Review' : 'Healthy')}
                </span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-lg space-y-4 hover:border-slate-750 transition-all">
              <div className="flex items-center justify-between text-slate-600">
                <span className="text-[10px] font-bold uppercase tracking-wider">High Risk Violations</span>
                <AlertTriangle className="w-4 h-4 text-rose-500" />
              </div>
              <div className="space-y-1">
                <h3 className="text-2xl font-black text-rose-600">{directExpenseResults.highRiskCount}</h3>
                <p className="text-[10px] text-slate-500">Sec 40A(3) cash limit &amp; high value bypasses</p>
              </div>
            </div>
          </div>

          {/* Tab Panel Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xl space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex gap-2">
                <button
                  onClick={() => setDirectExpTab('summary')}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                    directExpTab === 'summary'
                      ? 'bg-indigo-50 border border-indigo-200 text-indigo-700 font-medium'
                      : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Expense Ledger Analysis ({directExpenseResults.ledgerSummaries.length})
                </button>
                <button
                  onClick={() => setDirectExpTab('vouchers')}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                    directExpTab === 'vouchers'
                      ? 'bg-indigo-50 border border-indigo-200 text-indigo-700 font-medium'
                      : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>Flagged Vouchers Ledger</span>
                  <span className="bg-slate-50 px-2 py-0.5 rounded text-[10px] font-bold text-slate-600">
                    {filteredObservations.length}
                  </span>
                </button>
              </div>

              {directExpTab === 'vouchers' && (
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs">
                    <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mr-2">Ledger:</span>
                    <select
                      value={directExpLedgerFilter}
                      onChange={(e) => setDirectExpLedgerFilter(e.target.value)}
                      className="bg-transparent text-slate-900 font-bold focus:outline-none min-w-[120px] select-dark"
                    >
                      <option value="All">All Ledgers</option>
                      {uniqueLedgers.map(l => (
                        <option key={l} value={l.toUpperCase()}>{l}</option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs">
                    <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mr-2">Risk:</span>
                    <select
                      value={directExpRiskFilter}
                      onChange={(e) => setDirectExpRiskFilter(e.target.value as any)}
                      className="bg-transparent text-slate-900 font-bold focus:outline-none select-dark"
                    >
                      <option value="All">All Risks</option>
                      <option value="High">High Risk Only</option>
                      <option value="Medium">Medium Risk Only</option>
                      <option value="Low">Low Risk Only</option>
                    </select>
                  </div>

                  <div className="relative w-full lg:w-64">
                    <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-500" />
                    <input
                      type="text"
                      placeholder="Search vouchers & details..."
                      value={directExpSearch}
                      onChange={(e) => setDirectExpSearch(e.target.value)}
                      className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-500 focus:outline-none focus:border-cyan-500/40"
                    />
                  </div>
                </div>
              )}
            </div>

            {directExpTab === 'summary' && (
              <div className="space-y-4">
                {directExpenseResults.ledgerSummaries.length === 0 ? (
                  <div className="text-center py-16 bg-white border border-slate-200 rounded-2xl">
                    <CheckCircle2 className="w-8 h-8 text-emerald-500/80 mx-auto mb-3" />
                    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">Perfect Internal Controls</h3>
                    <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto leading-relaxed">
                      Absolutely zero direct payment vouchers detected. All expenses were correctly routed via Creditor ledger accounts.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 text-[10px] font-bold uppercase tracking-wider">
                          <th className="text-left py-3 px-4">Expense Ledger Name</th>
                          <th className="text-left py-3 px-4">Primary Tally Group</th>
                          <th className="text-right py-3 px-4">Bypassed Amount</th>
                          <th className="text-center py-3 px-4">Flagged Count</th>
                          <th className="text-center py-3 px-4">Risk Profile</th>
                          <th className="text-right py-3 px-4">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {directExpenseResults.ledgerSummaries.map((s, idx) => (
                          <tr
                            key={idx}
                            className="border-b border-slate-200 hover:bg-slate-50 transition-all text-xs"
                          >
                            <td className="py-4 px-4 font-bold text-slate-900">{s.ledgerName}</td>
                            <td className="py-4 px-4 text-slate-600 uppercase font-mono text-[10px]">{s.parentGroup}</td>
                            <td className="py-4 px-4 text-right font-mono font-bold text-blue-700 font-bold">
                              ₹{s.directPaymentAmount.toLocaleString('en-IN')}
                            </td>
                            <td className="py-4 px-4 text-center font-mono font-bold text-slate-700">
                              {s.transactionCount} Voucher(s)
                            </td>
                            <td className="py-4 px-4 text-center">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                s.riskProfile === 'High' ? 'bg-rose-500/10 border border-rose-500/20 text-rose-600' :
                                (s.riskProfile === 'Medium' ? 'bg-amber-500/10 border border-amber-500/20 text-amber-700' :
                                'bg-emerald-500/10 border border-emerald-500/20 text-emerald-600')
                              }`}>
                                {s.riskProfile} Risk
                              </span>
                            </td>
                            <td className="py-4 px-4 text-right">
                              <button
                                onClick={() => {
                                  setDirectExpLedgerFilter(s.ledgerName.toUpperCase());
                                  setDirectExpTab('vouchers');
                                }}
                                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-700 hover:text-slate-900 rounded-md text-[10px] font-bold uppercase transition-all"
                              >
                                View Entries
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {directExpTab === 'vouchers' && (
              <div className="space-y-4">
                {filteredObservations.length === 0 ? (
                  <div className="text-center py-12 bg-white border border-slate-200 rounded-2xl">
                    <p className="text-sm text-slate-500">No vouchers match the active filters or search criteria.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 text-[10px] font-bold uppercase tracking-wider">
                          <th className="text-left py-3 px-4">Date</th>
                          <th className="text-left py-3 px-4">Expense Ledger</th>
                          <th className="text-left py-3 px-4">Voucher (No.)</th>
                          <th className="text-left py-3 px-4">Cash/Bank Ledger</th>
                          <th className="text-left py-3 px-4">Control Gap Observation &amp; Recommendation</th>
                          <th className="text-right py-3 px-4">Bypassed Amt</th>
                          <th className="text-center py-3 px-4">Risk</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredObservations.map((obs, idx) => (
                          <tr
                            key={idx}
                            className="border-b border-slate-200 hover:bg-slate-50 transition-all text-xs"
                          >
                            <td className="py-4 px-4 text-slate-600 font-mono whitespace-nowrap">{obs.date}</td>
                            <td className="py-4 px-4 font-bold text-slate-900">{obs.ledgerName}</td>
                            <td className="py-4 px-4 text-slate-600 font-mono text-[11px] whitespace-nowrap">
                              {obs.voucherType} ({obs.voucherNumber})
                            </td>
                            <td className="py-4 px-4 font-semibold text-slate-700">{obs.paymentLedger}</td>
                            <td className="py-4 px-4 max-w-md space-y-1.5">
                              <div className="text-slate-800 font-medium leading-relaxed">{obs.description}</div>
                              <div className="text-[11px] text-blue-700 font-bold italic font-mono flex items-start gap-1">
                                <span className="text-[10px] font-bold">Recommendation:</span>
                                <span>{obs.recommendation}</span>
                              </div>
                            </td>
                            <td className="py-4 px-4 text-right font-mono font-bold text-slate-900">
                              ₹{obs.amount.toLocaleString('en-IN')}
                            </td>
                            <td className="py-4 px-4 text-center">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                obs.riskLevel === 'High' ? 'bg-rose-500/15 text-rose-600 border border-rose-500/25' :
                                (obs.riskLevel === 'Medium' ? 'bg-amber-500/15 text-amber-700 border border-amber-500/25' :
                                'bg-emerald-500/15 text-emerald-600 border border-emerald-500/25')
                              }`}>
                                {obs.riskLevel}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

          </div>

        </div>
      </div>
    );
  }

  if (selectedSubModule === 'forensic-audit') {
    return (
      <ForensicAudit 
        onBack={() => setSelectedSubModule('menu')} 
        tallyPort={tallyPort} 
        companyName={companyName}
        connectionStatus={connectionStatus}
        setTallyPort={setTallyPort}
        setCompanyName={setCompanyName}
        setConnectionStatus={setConnectionStatus}
      />
    );
  }

  if (selectedSubModule === 'depreciation-auditor') {
    return (
      <DepreciationAuditor 
        onBack={() => setSelectedSubModule('menu')} 
        tallyPort={tallyPort} 
        companyName={companyName}
        connectionStatus={connectionStatus}
        setTallyPort={setTallyPort}
        setCompanyName={setCompanyName}
        setConnectionStatus={setConnectionStatus}
      />
    );
  }

  // ─── Creditor & debtor finalisation scrutiny: query list from the Tally scan ───
  if (selectedSubModule === 'creditor-finalisation') {
    const fmtRs = (n: number) => `₹${Math.round(Math.abs(n)).toLocaleString('en-IN')}`;
    const q = scrutinySearch.trim().toLowerCase();
    const categories = Array.from(new Set(scrutinyObservations.map(o => o.category))).sort();
    const visibleObs = scrutinyObservations.filter(o =>
      (scrutinyCategoryFilter === 'All' || o.category === scrutinyCategoryFilter) &&
      (!q || o.partyName.toLowerCase().includes(q) || o.queryDescription.toLowerCase().includes(q))
    );
    const highCount = scrutinyObservations.filter(o => o.severity === 'High').length;
    const amountInvolved = scrutinyObservations.reduce((s, o) => s + (o.amount || 0), 0);
    const partiesFlagged = new Set(scrutinyObservations.map(o => o.partyName.toUpperCase())).size;
    const severityStyle: Record<string, string> = {
      High: 'bg-rose-50 text-rose-700 border-rose-200',
      Medium: 'bg-amber-50 text-amber-800 border-amber-200',
      Low: 'bg-slate-100 text-slate-700 border-slate-200'
    };
    return (
      <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-100 text-slate-900 font-sans">
        <div className="w-full min-h-full space-y-5 p-4 sm:p-6 lg:p-8">

          {/* Header */}
          <div className="rounded-2xl bg-gradient-to-r from-indigo-600 via-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-600/20 p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                <button
                  onClick={() => setSelectedSubModule('debtors-creditors')}
                  aria-label="Back to debtors and creditors"
                  className="w-10 h-10 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <div>
                  <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Debtor &amp; creditor finalisation scrutiny</h1>
                  <p className="text-indigo-100 mt-0.5 text-xs sm:text-sm">{companyName} · FY {getAuditFy()} · as on {evaluationDate}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleConnectAndRunFinalisationScrutiny}
                  disabled={connectionStatus !== 'connected' || isScrutinyLoading}
                  className="h-9 px-3.5 bg-white/15 hover:bg-white/25 text-white text-xs font-semibold rounded-lg flex items-center gap-2 disabled:opacity-40 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isScrutinyLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {isScrutinyLoading ? 'Scanning...' : 'Re-run scan'}
                </button>
                <button
                  onClick={() => { exportFinalisationScrutinyToExcel(scrutinyObservations, companyName); toast.success('Finalisation scrutiny exported'); }}
                  disabled={scrutinyObservations.length === 0}
                  className="h-9 px-3.5 bg-white text-indigo-700 hover:bg-indigo-50 text-xs font-bold rounded-lg flex items-center gap-2 disabled:opacity-40 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Export Excel
                </button>
              </div>
            </div>
          </div>

          {/* Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
              <p className="text-[11px] font-semibold text-slate-500">Queries raised</p>
              <p className="mt-1 text-2xl font-bold font-mono tabular-nums">{scrutinyObservations.length}</p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
              <p className="text-[11px] font-semibold text-slate-500">High severity</p>
              <p className={`mt-1 text-2xl font-bold font-mono tabular-nums ${highCount > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{highCount}</p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
              <p className="text-[11px] font-semibold text-slate-500">Parties flagged</p>
              <p className="mt-1 text-2xl font-bold font-mono tabular-nums">{partiesFlagged}</p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
              <p className="text-[11px] font-semibold text-slate-500">Amount involved</p>
              <p className="mt-1 text-2xl font-bold font-mono tabular-nums">{fmtRs(amountInvolved)}</p>
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="text"
                aria-label="Search party or query"
                placeholder="Search party or query"
                value={scrutinySearch}
                onChange={(e) => setScrutinySearch(e.target.value)}
                className="h-9 w-64 pl-9 pr-3 text-xs bg-white border border-slate-200 rounded-xl outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
            <div className="relative">
              <Filter className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <select
                aria-label="Filter by category"
                value={scrutinyCategoryFilter}
                onChange={(e) => setScrutinyCategoryFilter(e.target.value)}
                className="h-9 pl-9 pr-3 text-xs bg-white border border-slate-200 rounded-xl outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
              >
                <option value="All">All categories</option>
                {categories.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <span className="text-xs text-slate-500">Showing {visibleObs.length} of {scrutinyObservations.length}</span>
          </div>

          {/* Query list */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            {scrutinyObservations.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <p className="text-sm font-semibold text-slate-700">No scrutiny run yet</p>
                <p className="mt-1 text-xs text-slate-500">Connect to Tally, then run the scan from this page or the debtors and creditors page.</p>
              </div>
            ) : visibleObs.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <p className="text-sm font-semibold text-slate-700">No queries match this filter</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[960px] text-left text-[13px] border-collapse">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th scope="col" className="px-4 py-2.5 w-[18%]">Party</th>
                      <th scope="col" className="px-4 py-2.5 w-[16%]">Category</th>
                      <th scope="col" className="px-4 py-2.5 w-[9%]">Severity</th>
                      <th scope="col" className="px-4 py-2.5 w-[27%]">Query</th>
                      <th scope="col" className="px-4 py-2.5 w-[22%]">Suggested action</th>
                      <th scope="col" className="px-4 py-2.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleObs.map((o, i) => (
                      <tr key={o.id || i} className="hover:bg-slate-50/60 align-top">
                        <td className="px-4 py-2.5 font-medium text-slate-900">{o.partyName}</td>
                        <td className="px-4 py-2.5 text-slate-700">{o.category}</td>
                        <td className="px-4 py-2.5">
                          <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${severityStyle[o.severity] || severityStyle.Low}`}>{o.severity}</span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-700 leading-snug">{o.queryDescription}</td>
                        <td className="px-4 py-2.5 text-slate-600 leading-snug">{o.suggestedAction}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">{o.amount !== undefined ? fmtRs(o.amount) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ─── Debtors & creditors: full-page workspace ───
  const inr = (n: number) => `₹${Math.round(Math.abs(n)).toLocaleString('en-IN')}`;
  const SMALL_LIMIT = 10000;
  const dcRows = [
    ...debtors.map(p => ({ p, kind: 'Debtor' as const })),
    ...creditors.map(p => ({ p, kind: 'Creditor' as const })),
  ];
  // Sign convention from sync: a normal balance is positive for both debtors (Dr) and creditors (Cr)
  const isAbnormal = (p: AuditParty) => p.totalOutstanding < 0;
  const isSmall = (p: AuditParty) => p.totalOutstanding !== 0 && Math.abs(p.totalOutstanding) < SMALL_LIMIT;
  const reasonsOf = (r: { p: AuditParty; kind: 'Debtor' | 'Creditor' }) => {
    const out: string[] = [];
    if (isAbnormal(r.p)) out.push(r.kind === 'Debtor' ? 'Credit balance: advance received, book pending' : 'Debit balance: advance given, bill booking pending');
    if (r.p.periodTxCount === 0 && r.p.totalOutstanding !== 0) out.push('Opening balance only, no transactions this year');
    return out;
  };
  const smallRows = dcRows.filter(r => isSmall(r.p));
  const bookingRows = dcRows.filter(r => reasonsOf(r).length > 0);
  const matchable = dcRows.filter(r => (r.p.bills?.length || 0) > 0 || (vouchersMap.get(r.p.partyName.toUpperCase())?.length || 0) > 0);
  const selParty = matchable.find(r => r.p.partyName === matchParty) || null;
  const selKey = selParty ? selParty.p.partyName.toUpperCase() : '';
  const openBills = selParty
    ? (selParty.p.bills || []).map((b, i) => ({ b, i })).filter(({ i }) => !matchedKeys.includes(`${selKey}|b|${i}`))
    : [];
  const payVouchers = selParty
    ? (vouchersMap.get(selKey) || []).map((v: any, i: number) => ({ v, i }))
        .filter(({ v }) => (selParty.kind === 'Debtor' ? !v.isDebit : v.isDebit))
        .filter(({ i }) => !matchedKeys.includes(`${selKey}|p|${i}`))
    : [];
  const billTotal = openBills.filter(({ i }) => matchBillSel.includes(i)).reduce((s, { b }) => s + b.amount, 0);
  const payTotal = payVouchers.filter(({ i }) => matchPaySel.includes(i)).reduce((s, { v }) => s + v.amount, 0);
  const matchDiff = billTotal - payTotal;
  const canMatch = matchBillSel.length > 0 && matchPaySel.length > 0 && Math.abs(matchDiff) < 1;
  const doMatch = () => {
    if (!selParty) return;
    setMatchedKeys(prev => [...prev, ...matchBillSel.map(i => `${selKey}|b|${i}`), ...matchPaySel.map(i => `${selKey}|p|${i}`)]);
    setMatchLog(prev => [{ party: selParty.p.partyName, bills: matchBillSel.length, payments: matchPaySel.length, amount: billTotal }, ...prev]);
    setMatchBillSel([]);
    setMatchPaySel([]);
  };
  const runAiMatch = async () => {
    if (!selParty) return;
    setAiBusy(true);
    try {
      const res = await safeApiFetch('/api/local-ai/match-bills', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          party: selParty.p.partyName,
          bills: openBills.map(({ b, i }) => ({ i, ref: b.refNo, date: b.date, amount: b.amount })),
          payments: payVouchers.map(({ v, i }) => ({ i, ref: v.voucherNumber || v.voucherType, date: v.date, amount: v.amount })),
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        toast.error(data.error || 'AI match failed');
        setAiSuggestions([]);
        return;
      }
      setAiSuggestions(data.matches || []);
      if ((data.matches || []).length === 0) toast.info('No confident matches found');
    } catch (err: any) {
      toast.error('AI match error: ' + (err?.message || 'network unavailable'));
    } finally {
      setAiBusy(false);
    }
  };

  const setSmallStatus = (name: string, status: 'cleared' | 'written-off' | null) => {
    setSmallCleared(prev => {
      const next = { ...prev };
      if (status) next[name] = status; else delete next[name];
      return next;
    });
  };
  const q = searchQuery.trim().toLowerCase();
  const matchesQ = (p: AuditParty) => !q || p.partyName.toLowerCase().includes(q) || (p.gstin || '').toLowerCase().includes(q);
  const initials = (name: string) => name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  const listRows =
    activeTab === 'creditors' ? creditors.map(p => ({ p, kind: 'Creditor' as const }))
    : activeTab === 'small' ? smallRows
    : activeTab === 'booking' ? bookingRows
    : debtors.map(p => ({ p, kind: 'Debtor' as const }));
  const visibleRows = listRows.filter(r => matchesQ(r.p));
  const tabs: { id: 'debtors' | 'creditors' | 'small' | 'booking' | 'matching'; label: string; count: number }[] = [
    { id: 'debtors', label: 'Debtors', count: debtors.length },
    { id: 'creditors', label: 'Creditors', count: creditors.length },
    { id: 'small', label: 'Small balances', count: smallRows.length },
    { id: 'booking', label: 'Needs booking', count: bookingRows.length },
    { id: 'matching', label: 'Bill matching', count: matchable.length },
  ];

  return (
    <div onScroll={(e) => setDcCompact(e.currentTarget.scrollTop > 60)} className="fixed inset-0 z-50 overflow-y-auto bg-slate-100 text-slate-900 font-sans silk-reveal">
      <div className={`w-full min-h-full space-y-5 transition-all duration-300 ${dcCompact ? 'p-3' : 'p-4 sm:p-6 lg:p-8'}`}>

        {/* Hero header */}
        <div className={`rounded-2xl bg-gradient-to-r from-indigo-600 via-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-600/20 transition-all duration-300 ${dcCompact ? 'p-3' : 'p-5 sm:p-6'}`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              <button
                onClick={() => setSelectedSubModule('menu')}
                aria-label="Back"
                className="w-10 h-10 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center transition-colors"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <div>
                <h1 className={`font-bold tracking-tight transition-all duration-300 ${dcCompact ? 'text-base' : 'text-xl sm:text-2xl'}`}>Debtors &amp; creditors</h1>
                <p className={`text-indigo-100 mt-0.5 transition-all duration-300 ${dcCompact ? 'hidden' : 'text-xs sm:text-sm'}`}>{companyName} · FY {getAuditFy()} · as on {evaluationDate}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isDemoData && <span className="text-[11px] bg-amber-300/90 text-amber-950 px-2.5 py-1 rounded-full font-semibold">Demo data</span>}
              <button
                onClick={connectToTally}
                disabled={connectionStatus === 'connecting'}
                className="h-9 px-3.5 bg-white/15 hover:bg-white/25 text-white text-xs font-semibold rounded-lg flex items-center gap-2 disabled:opacity-40 transition-colors"
              >
                {connectionStatus === 'connecting' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Wifi className="w-3.5 h-3.5" aria-hidden="true" />}
                {connectionStatus === 'connected' ? companyName : (connectionStatus === 'connecting' ? 'Connecting...' : 'Connect to Tally')}
              </button>
              <button
                onClick={handleFetchTallyData}
                disabled={connectionStatus !== 'connected' || isFetching}
                className="h-9 px-3.5 bg-white text-indigo-700 hover:bg-indigo-50 text-xs font-bold rounded-lg flex items-center gap-2 disabled:opacity-40 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
                {isFetching ? 'Syncing...' : 'Sync'}
              </button>
              <button
                onClick={handleConnectAndRunFinalisationScrutiny}
                disabled={connectionStatus !== 'connected' || isScrutinyLoading}
                title={connectionStatus === 'connected' ? 'Scan vouchers for audit finalisation queries' : 'Connect to Tally first'}
                className="h-9 px-3.5 bg-white/15 hover:bg-white/25 text-white text-xs font-semibold rounded-lg flex items-center gap-2 disabled:opacity-40 transition-colors"
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                {isScrutinyLoading ? 'Scanning...' : 'Finalisation scrutiny'}
              </button>
              <button
                onClick={handleSaveDebtorsSnapshot}
                disabled={isSavingDebtors || (debtors.length === 0 && creditors.length === 0)}
                className="h-9 px-3.5 bg-emerald-400 hover:bg-emerald-300 text-emerald-950 text-xs font-bold rounded-lg flex items-center gap-2 disabled:opacity-40 transition-colors"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                {isSavingDebtors ? 'Saving...' : 'Save'}
              </button>
              <button
                onClick={triggerExcelExport}
                disabled={debtors.length === 0 && creditors.length === 0}
                className="h-9 px-3.5 bg-white/15 hover:bg-white/25 text-white text-xs font-semibold rounded-lg flex items-center gap-2 disabled:opacity-40 transition-colors"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Export
              </button>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-2 bg-white/15 rounded-lg px-2.5 py-1.5">
              <span className="text-indigo-100">Financial year</span>
              <FySelect fromDate={fromDate} onChange={(from, to) => { setFromDate(from); setEvaluationDate(to); }} />
            </label>
            <label className="h-8 px-3 flex items-center gap-1.5 bg-white/15 hover:bg-white/25 rounded-lg cursor-pointer transition-colors">
              Upload Excel
              <input type="file" accept=".xlsx,.xls" onChange={handleExcelImport} className="hidden" />
            </label>
            {!isDemoData && (
              <button onClick={loadDemo} className="h-8 px-3 bg-white/15 hover:bg-white/25 rounded-lg transition-colors">Load demo</button>
            )}
          </div>
        </div>

        {/* Summary cards */}
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
          <div className={`bg-white rounded-2xl shadow-sm border border-slate-200/70 transition-all duration-300 ${dcCompact ? 'p-3' : 'p-5'}`}>
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">Receivables</p>
              <span className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center"><TrendingUp className="w-4 h-4" aria-hidden="true" /></span>
            </div>
            <p className={`font-bold text-slate-900 transition-all duration-300 ${dcCompact ? 'text-lg mt-1' : 'text-2xl mt-3'}`}>{inr(metrics.totalDebtors)}</p>
            <p className="text-xs text-slate-500 mt-1">{debtors.length} debtors</p>
          </div>
          <div className={`bg-white rounded-2xl shadow-sm border border-slate-200/70 transition-all duration-300 ${dcCompact ? 'p-3' : 'p-5'}`}>
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">Payables</p>
              <span className="w-9 h-9 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center"><Building2 className="w-4 h-4" aria-hidden="true" /></span>
            </div>
            <p className={`font-bold text-slate-900 transition-all duration-300 ${dcCompact ? 'text-lg mt-1' : 'text-2xl mt-3'}`}>{inr(metrics.totalCreditors)}</p>
            <p className="text-xs text-slate-500 mt-1">{creditors.length} creditors</p>
          </div>
          <div className={`bg-white rounded-2xl shadow-sm border border-slate-200/70 transition-all duration-300 ${dcCompact ? 'p-3' : 'p-5'}`}>
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">Small balances</p>
              <span className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center"><CheckCircle2 className="w-4 h-4" aria-hidden="true" /></span>
            </div>
            <p className={`font-bold text-slate-900 transition-all duration-300 ${dcCompact ? 'text-lg mt-1' : 'text-2xl mt-3'}`}>{smallRows.length}</p>
            <p className="text-xs text-slate-500 mt-1">Under ₹10,000, can be cleared</p>
          </div>
          <div className={`bg-white rounded-2xl shadow-sm border border-slate-200/70 transition-all duration-300 ${dcCompact ? 'p-3' : 'p-5'}`}>
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">Needs booking</p>
              <span className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center"><AlertTriangle className="w-4 h-4" aria-hidden="true" /></span>
            </div>
            <p className={`font-bold text-amber-600 transition-all duration-300 ${dcCompact ? 'text-lg mt-1' : 'text-2xl mt-3'}`}>{bookingRows.length}</p>
            <p className="text-xs text-slate-500 mt-1">Advances and opening-only balances</p>
          </div>
        </div>

        {/* Tabs and search */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap gap-1 p-1 bg-white rounded-xl border border-slate-200 shadow-sm">
            {tabs.map(t => (
              <button
                key={t.id}
                onClick={() => { setActiveTab(t.id); setExpandedParty(null); }}
                className={`${dcCompact ? 'h-8 px-3' : 'h-9 px-3.5'} rounded-lg text-xs font-semibold flex items-center gap-2 transition-all ${activeTab === t.id ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}
              >
                {t.label}
                <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold ${activeTab === t.id ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>{t.count}</span>
              </button>
            ))}
          </div>
          {activeTab !== 'matching' && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="text"
                placeholder="Search party or GSTIN"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 w-64 pl-9 pr-3 text-xs bg-white border border-slate-200 rounded-xl outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          )}
        </div>

        {/* Bill matching workspace */}
        {activeTab === 'matching' ? (
          <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
            <div className="xl:col-span-3 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Match bills with payments</h2>
                  <p className="text-xs text-slate-500">Pick one party, then tick bills and payments. Totals must match.</p>
                </div>
                <select
                  value={matchParty}
                  onChange={(e) => { setMatchParty(e.target.value); setMatchBillSel([]); setMatchPaySel([]); setAiSuggestions([]); }}
                  className="h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-indigo-500 min-w-[16rem]"
                >
                  <option value="">Select party</option>
                  {matchable.map(r => (
                    <option key={`${r.kind}-${r.p.partyName}`} value={r.p.partyName}>{r.p.partyName} ({r.kind})</option>
                  ))}
                </select>
              </div>

              {selParty && (
                <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-indigo-900">AI match suggestions</p>
                      <p className="text-[11px] text-slate-500">Suggestions only. Nothing is matched until you apply and confirm.</p>
                    </div>
                    <button
                      onClick={runAiMatch}
                      disabled={aiBusy || openBills.length === 0 || payVouchers.length === 0}
                      className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-40 transition-colors"
                    >
                      {aiBusy ? 'Thinking...' : 'Suggest matches'}
                    </button>
                  </div>
                  {aiSuggestions.length > 0 && (
                    <ul className="space-y-2">
                      {aiSuggestions.map((s, idx) => {
                        const total = openBills.filter(({ i }) => s.bills.includes(i)).reduce((sum, { b }) => sum + b.amount, 0);
                        return (
                          <li key={idx} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white border border-indigo-100 p-3 text-xs">
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900">{s.bills.length} bill(s) to {s.payments.length} payment(s) · {inr(total)}</p>
                              <p className="text-slate-500 mt-0.5">{s.reason}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-semibold">{s.confidence}%</span>
                              <button
                                onClick={() => { setMatchBillSel(s.bills); setMatchPaySel(s.payments); }}
                                className="h-7 px-2.5 rounded-lg border border-indigo-300 text-indigo-700 font-semibold hover:bg-indigo-50"
                              >
                                Apply
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
              {!selParty ? (
                <div className="py-16 text-center text-sm text-slate-500">Select a party to see its open bills and payments.</div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 text-xs font-semibold text-slate-600 flex justify-between">
                      <span>{selParty.kind === 'Debtor' ? 'Open invoices' : 'Open bills'}</span>
                      <span>{openBills.length}</span>
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {openBills.length === 0 && <p className="p-4 text-xs text-slate-500">No open bills.</p>}
                      {openBills.map(({ b, i }) => (
                        <label key={i} className="px-4 py-2.5 flex items-center gap-3 hover:bg-slate-50 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={matchBillSel.includes(i)}
                            onChange={(e) => setMatchBillSel(prev => e.target.checked ? [...prev, i] : prev.filter(x => x !== i))}
                            className="w-4 h-4 accent-indigo-600"
                          />
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold text-slate-900 truncate">{b.refNo || 'Invoice'}</p>
                            <p className="text-[11px] text-slate-500">{b.date}</p>
                          </div>
                          <span className="text-xs font-bold tabular-nums">{inr(b.amount)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 text-xs font-semibold text-slate-600 flex justify-between">
                      <span>{selParty.kind === 'Debtor' ? 'Receipts' : 'Payments'}</span>
                      <span>{payVouchers.length}</span>
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {payVouchers.length === 0 && <p className="p-4 text-xs text-slate-500">No open payments.</p>}
                      {payVouchers.map(({ v, i }) => (
                        <label key={i} className="px-4 py-2.5 flex items-center gap-3 hover:bg-slate-50 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={matchPaySel.includes(i)}
                            onChange={(e) => setMatchPaySel(prev => e.target.checked ? [...prev, i] : prev.filter(x => x !== i))}
                            className="w-4 h-4 accent-emerald-600"
                          />
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold text-slate-900 truncate">{v.voucherNumber || v.voucherType}</p>
                            <p className="text-[11px] text-slate-500">{v.date}</p>
                          </div>
                          <span className="text-xs font-bold tabular-nums">{inr(v.amount)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {selParty && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <div className="text-xs text-slate-600 space-x-4">
                    <span>Bills <b className="text-slate-900">{inr(billTotal)}</b></span>
                    <span>Payments <b className="text-slate-900">{inr(payTotal)}</b></span>
                    <span>Difference <b className={Math.abs(matchDiff) < 1 ? 'text-emerald-600' : 'text-rose-600'}>{inr(matchDiff)}</b></span>
                  </div>
                  <button
                    onClick={doMatch}
                    disabled={!canMatch}
                    className="h-9 px-4 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-lg disabled:opacity-40 transition-colors"
                  >
                    Match selected
                  </button>
                </div>
              )}
            </div>

            <div className="xl:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">Matched this session</h2>
                {matchedKeys.length > 0 && (
                  <button onClick={() => { setMatchedKeys([]); setMatchLog([]); }} className="text-xs text-slate-500 hover:text-rose-600">Reset</button>
                )}
              </div>
              {matchLog.length === 0 ? (
                <p className="text-xs text-slate-500">Nothing matched yet.</p>
              ) : (
                <ul className="space-y-2">
                  {matchLog.map((m, idx) => (
                    <li key={idx} className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-100 text-xs">
                      <p className="font-semibold text-slate-900">{m.party}</p>
                      <p className="text-slate-600 mt-0.5">{m.bills} bill(s) against {m.payments} payment(s) · {inr(m.amount)}</p>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-[11px] text-slate-400 pt-2">Matches are kept for this screen session.</p>
            </div>
          </div>
        ) : (
          /* Party table: debtors, creditors, small balances, needs booking */
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            {activeTab === 'small' && (
              <div className="px-5 py-3 bg-emerald-50/60 border-b border-emerald-100 text-xs text-slate-700">
                Balances under ₹10,000. Clear them against a bill, or write off the amount.
              </div>
            )}
            {activeTab === 'booking' && (
              <div className="px-5 py-3 bg-amber-50/70 border-b border-amber-100 text-xs text-slate-700">
                Book these in Tally: advances, debit or credit balances, and opening balances with no transactions.
              </div>
            )}
            <div>
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50">
                  <tr className={`font-semibold uppercase tracking-wider text-slate-500 transition-all duration-300 ${dcCompact ? 'text-[9px]' : 'text-[11px]'}`}>
                    <th className="py-3 px-5">Party</th>
                    <th className="py-3 px-4 text-right">Balance</th>
                    <th className="py-3 px-4">Status</th>
                    {activeTab === 'small' && <th className="py-3 px-5 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {visibleRows.length === 0 && (
                    <tr><td colSpan={4} className="py-16 text-center text-slate-500">Nothing to show here.</td></tr>
                  )}
                  {visibleRows.map(({ p, kind }) => {
                    const status = smallCleared[p.partyName];
                    const reasons = reasonsOf({ p, kind });
                    return (
                      <tr key={`${kind}-${p.partyName}`} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-5">
                          <div className="flex items-center gap-3">
                            <span className={`w-8 h-8 rounded-lg flex items-center justify-center text-[11px] font-bold ${kind === 'Debtor' ? 'bg-indigo-50 text-indigo-700' : 'bg-violet-50 text-violet-700'}`}>{initials(p.partyName)}</span>
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 truncate">{p.partyName}</p>
                              <p className="text-[11px] text-slate-500 font-mono">{p.gstin || 'GSTIN missing'}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <p className="font-bold text-slate-900 tabular-nums">{inr(p.totalOutstanding)}</p>
                          <p className="text-[10px] text-slate-500">{p.totalOutstanding < 0 ? (kind === 'Debtor' ? 'Cr' : 'Dr') : (kind === 'Debtor' ? 'Dr' : 'Cr')}</p>
                        </td>
                        <td className="py-3 px-4">
                          {activeTab === 'small' ? (
                            status === 'cleared' ? <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-semibold">Cleared</span>
                            : status === 'written-off' ? <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold">Written off</span>
                            : <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-semibold">Open</span>
                          ) : reasons.length > 0 ? (
                            <div className="flex flex-col gap-1">
                              {reasons.map(r => <span key={r} className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 w-fit">{r}</span>)}
                            </div>
                          ) : (
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">{p.periodTxCount} transactions</span>
                          )}
                        </td>
                        {activeTab === 'small' && (
                          <td className="py-3 px-5 text-right">
                            {status ? (
                              <button onClick={() => setSmallStatus(p.partyName, null)} className="h-7 px-2.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 font-semibold">Undo</button>
                            ) : (
                              <div className="inline-flex gap-1.5">
                                <button onClick={() => setSmallStatus(p.partyName, 'cleared')} className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold">Clear</button>
                                <button onClick={() => setSmallStatus(p.partyName, 'written-off')} className="h-7 px-2.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold">Write off</button>
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const momMockData: Record<string, { month: string; py: number; cy: number }[]> = {
  Sales: [
    { month: 'Apr', py: 1200000, cy: 1250000 },
    { month: 'May', py: 1250000, cy: 1280000 },
    { month: 'Jun', py: 1180000, cy: 1350000 },
    { month: 'Jul', py: 1300000, cy: 1100000 },
    { month: 'Aug', py: 1220000, cy: 1280000 },
    { month: 'Sep', py: 1400000, cy: 1650000 },
    { month: 'Oct', py: 1550000, cy: 1950000 },
    { month: 'Nov', py: 1450000, cy: 1480000 },
    { month: 'Dec', py: 1380000, cy: 1420000 },
    { month: 'Jan', py: 1320000, cy: 1150000 },
    { month: 'Feb', py: 1280000, cy: 1320000 },
    { month: 'Mar', py: 1600000, cy: 1980000 },
  ],
  'Power & Fuel': [
    { month: 'Apr', py: 85000, cy: 92000 },
    { month: 'May', py: 92000, cy: 115000 },
    { month: 'Jun', py: 98000, cy: 128000 },
    { month: 'Jul', py: 90000, cy: 98000 },
    { month: 'Aug', py: 88000, cy: 91000 },
    { month: 'Sep', py: 82000, cy: 85000 },
    { month: 'Oct', py: 78000, cy: 89000 },
    { month: 'Nov', py: 75000, cy: 78000 },
    { month: 'Dec', py: 72000, cy: 74000 },
    { month: 'Jan', py: 70000, cy: 72000 },
    { month: 'Feb', py: 73000, cy: 75000 },
    { month: 'Mar', py: 88000, cy: 112000 },
  ],
  Freight: [
    { month: 'Apr', py: 110000, cy: 112000 },
    { month: 'May', py: 115000, cy: 118000 },
    { month: 'Jun', py: 108000, cy: 132000 },
    { month: 'Jul', py: 120000, cy: 101000 },
    { month: 'Aug', py: 112000, cy: 119000 },
    { month: 'Sep', py: 125000, cy: 154000 },
    { month: 'Oct', py: 140000, cy: 182000 },
    { month: 'Nov', py: 130000, cy: 135000 },
    { month: 'Dec', py: 122000, cy: 128000 },
    { month: 'Jan', py: 118000, cy: 105000 },
    { month: 'Feb', py: 115000, cy: 120000 },
    { month: 'Mar', py: 145000, cy: 191000 },
  ],
  Salaries: [
    { month: 'Apr', py: 450000, cy: 480000 },
    { month: 'May', py: 450000, cy: 480000 },
    { month: 'Jun', py: 450000, cy: 480000 },
    { month: 'Jul', py: 450000, cy: 480000 },
    { month: 'Aug', py: 450000, cy: 480000 },
    { month: 'Sep', py: 450000, cy: 480000 },
    { month: 'Oct', py: 450000, cy: 620000 },
    { month: 'Nov', py: 450000, cy: 490000 },
    { month: 'Dec', py: 450000, cy: 490000 },
    { month: 'Jan', py: 450000, cy: 490000 },
    { month: 'Feb', py: 450000, cy: 490000 },
    { month: 'Mar', py: 450000, cy: 510000 },
  ]
};

const ratiosMockData = [
  {
    name: 'Gross Profit Ratio',
    cyValue: 24.5,
    pyValue: 22.1,
    suffix: '%',
    interpretation: 'GP margin increased by 2.40% due to optimized procurement costs and value pricing.',
    status: 'Good'
  },
  {
    name: 'Current Ratio',
    cyValue: 2.15,
    pyValue: 1.85,
    suffix: '',
    interpretation: 'Short-term liquidity is robust at 2.15, exceeding the industry norm of 2.0.',
    status: 'Good'
  },
  {
    name: 'Debt-Equity Ratio',
    cyValue: 0.85,
    pyValue: 1.15,
    suffix: '',
    interpretation: 'Gearing ratio improved as long-term debt was amortized using operations surplus.',
    status: 'Good'
  },
  {
    name: 'Debtor Turnover Ratio',
    cyValue: 6.2,
    pyValue: 7.8,
    suffix: 'x',
    interpretation: 'Debtor recovery rate declined. Average collection periods are drifting upward.',
    status: 'Caution'
  }
];

const ledgerScrutinyMockData = [
  {
    name: 'Main Cash Account',
    parentGroup: 'Cash-in-hand',
    naturalBalance: 'Debit',
    actualBalance: -142500,
    actualText: '1,42,500 Cr',
    severity: 'High',
    recommendation: 'Cash ledger cannot sustain a credit balance. Audit for unrecorded receipts or payment entry duplication.'
  },
  {
    name: 'HDFC Bank A/c - 4022',
    parentGroup: 'Bank Accounts',
    naturalBalance: 'Debit',
    actualBalance: -28500,
    actualText: '28,500 Cr',
    severity: 'Medium',
    recommendation: 'Verify check clearance timings or overdraft facilities. Trace unpresented cheques.'
  },
  {
    name: 'Alpha Logistics (Creditor)',
    parentGroup: 'Sundry Creditors',
    naturalBalance: 'Credit',
    actualBalance: 35000,
    actualText: '35,000 Dr',
    severity: 'Low',
    recommendation: 'Debit balances in suppliers denote advance deposits. Reconcile against pending purchase invoices.'
  },
  {
    name: 'Apex Solutions (Debtor)',
    parentGroup: 'Sundry Debtors',
    naturalBalance: 'Debit',
    actualBalance: -89000,
    actualText: '89,000 Cr',
    severity: 'Medium',
    recommendation: 'Credit balances in customers represent unearned income advances. Ensure correct GST tax liability is recognized.'
  },
  {
    name: 'GST Input CGST Account',
    parentGroup: 'Duties & Taxes',
    naturalBalance: 'Debit',
    actualBalance: -15400,
    actualText: '15,400 Cr',
    severity: 'Medium',
    recommendation: 'Duties asset accounts with credit balances indicate abnormal liability status. Reconcile with portal records.'
  }
];
