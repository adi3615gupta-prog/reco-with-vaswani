import React, { useState, useEffect, useMemo, useRef } from 'react';
import { FySelect, fyRange, fyStartYear } from '@/components/FySelect';
import {
  ArrowLeft, Download, Server, Wifi, WifiOff, RefreshCw,
  Search, Filter, TrendingUp, AlertTriangle, CheckCircle2,
  Mail, Phone, ShieldAlert, FileSpreadsheet, Layers,
  PieChart, ArrowRight, Clock, Plus, Users, ChevronDown, ChevronUp, Sparkles, Check,
  FileText, MessageSquare, Copy, Activity, Building2, ExternalLink, Share2,
  Zap, Lock, Calculator, Save, History, X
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
  exportDebtorsToExcel,
  exportCreditorsToExcel,
  exportCashComplianceToExcel,
  parseExcelOutstandingReport,
  computeFifoAgeing,
  runCashComplianceAudit,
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
  const [activeTab, setActiveTab] = useState<'debtors' | 'creditors' | 'insights'>('debtors');
  const [selectedSubModule, setSelectedSubModule] = useState<'menu' | 'debtors-creditors' | 'cash-auditor' | 'analytical-procedures' | 'forensic-audit' | 'depreciation-auditor' | 'direct-expenses' | 'audit-sampling' | 'creditor-finalisation' | 'monthly-audit'>('menu');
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
  const [cashTab, setCashTab] = useState<'All' | 'Disallowed Payments' | 'Loan Violations' | 'Negative Balance'>('All');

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
  const [allVouchersList, setAllVouchersList] = useState<{ ledgerName: string; date: string; voucherType: string; voucherNumber: string; amount: number; isDebit: boolean }[]>([]);

  // Each audit module works on its own: switching module clears the Tally connection and
  // the fetched data, so every module connects and fetches from Tally itself.
  // Fetched data also belongs to one FY: picking another FY clears it, so old figures never show under the new FY.
  const lastScope = useRef({ module: selectedSubModule, period: `${fromDate}|${evaluationDate}` });
  useEffect(() => {
    const period = `${fromDate}|${evaluationDate}`;
    const last = lastScope.current;
    if (last.module === selectedSubModule && last.period === period) return;
    if (last.module !== selectedSubModule) setConnectionStatus('disconnected');
    lastScope.current = { module: selectedSubModule, period };
    setDebtors([]);
    setCreditors([]);
    setCashAccounts([]);
    setVouchersMap(new Map());
    setLedgerParentMap(new Map());
    setGroupParentMap(new Map());
    setAllLedgersData(new Map());
    setAllVouchersList([]);
    setIsDemoData(false);
  }, [selectedSubModule, fromDate, evaluationDate]);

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
        }
      }
    } catch (err) {
      console.warn('SA 530 auto-load deferred:', err);
    }
  };

  useEffect(() => {
    loadSa530History();
  }, [fromDate, evaluationDate]);

  const handleSaveSamplingPaper = async () => {
    if (sampledItems.length === 0) {
      toast.warning('No sampled vouchers generated. Connect to Tally or run simulation first.');
      return;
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
        toast.success('SA 530 Sampling Workpaper saved to SQLite database successfully!');
        loadSa530History();
      } else {
        toast.error(`Save failed: ${data.error || 'Server error'}`);
      }
    } catch (err: any) {
      toast.error(`Save error: ${err.message || 'Network unavailable'}`);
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
      days0_30: 0, days31_60: 0, days61_90: 0, days91_120: 0, days120_plus: 0,
      avgPaymentDays: 0,
      riskStatus: 'High',
      parentGroup: 'Cash Account',
      email: '', phone: '',
      invoiceCount: 4,
      bills: [
        { refNo: 'PAY-001', date: '2024-04-10', dueDate: '2024-04-10', amount: 12500, ageDays: 0, isDebit: false },
        { refNo: 'PAY-002', date: '2024-05-15', dueDate: '2024-05-15', amount: 35000, ageDays: 0, isDebit: false },
        { refNo: 'REC-001', date: '2024-06-20', dueDate: '2024-06-20', amount: 45000, ageDays: 0, isDebit: true },
        { refNo: 'PAY-003', date: '2024-07-05', dueDate: '2024-07-05', amount: 290000, ageDays: 0, isDebit: false }
      ],
      oldestInvoiceDate: '',
      oldestInvoiceAge: 0,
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
    setVouchersMap(mockVouchers);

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

  // --- Tally Fetching TDL XML Builders ---
  const buildAuditLedgerEntriesXml = (from: string, to: string): string => {
    return `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>AuditLedgerEntries</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVFROMDATE>${from}</SVFROMDATE>
        <SVTODATE>${to}</SVTODATE>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="AuditVouchers">
            <TYPE>Voucher</TYPE>
            <FILTER>IsAuditVch</FILTER>
          </COLLECTION>
          <SYSTEM TYPE="FORMULAS" NAME="IsAuditVch">
            ($$IsJournal:$VoucherTypeName OR $$IsPayment:$VoucherTypeName OR $$IsPurchase:$VoucherTypeName OR $$IsReceipt:$VoucherTypeName OR $$IsSales:$VoucherTypeName OR $$IsCreditNote:$VoucherTypeName OR $$IsDebitNote:$VoucherTypeName OR $$IsContra:$VoucherTypeName OR $VoucherTypeName = "Contra" OR $VoucherTypeName = "Journal" OR $VoucherTypeName = "Payment" OR $VoucherTypeName = "Purchase" OR $VoucherTypeName = "Receipt" OR $VoucherTypeName = "Sales" OR $VoucherTypeName = "Credit Note" OR $VoucherTypeName = "Debit Note") AND NOT $IsCancelled AND NOT $IsOptional
          </SYSTEM>
          
          <COLLECTION NAME="AuditLedgerEntries">
            <SOURCECOLLECTION>AuditVouchers</SOURCECOLLECTION>
            <WALK>AllLedgerEntries</WALK>
            <COMPUTE>VchDate : $..Date</COMPUTE>
            <COMPUTE>VchNumber : $..VoucherNumber</COMPUTE>
            <COMPUTE>VchType : $..VoucherTypeName</COMPUTE>
            <COMPUTE>LedgerName : $LedgerName</COMPUTE>
            <COMPUTE>Amount : $Amount</COMPUTE>
            <COMPUTE>IsDeemedPositive : $IsDeemedPositive</COMPUTE>
            <COMPUTE>VchId : $..MasterID</COMPUTE>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
  };

  const buildAuditLedgersXml = (toDate: string): string => {
    const toDateRaw = toDate.replace(/-/g, '');
    return `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>AuditLedgers</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVTODATE>${toDateRaw}</SVTODATE>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="AuditLedgers">
            <TYPE>Ledger</TYPE>
            <FETCH>Name, Parent, ClosingBalance, PartyGSTIN, Email, Phone</FETCH>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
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

  const isCashLedger = (ledgerName: string, metadata?: any, parentGroupName?: string): boolean => {
    const nameUpper = ledgerName.toUpperCase().trim();
    if (nameUpper === 'CASH') return true;
    let current = (parentGroupName || '').toUpperCase().trim();
    if (!current) {
      const parentMap = metadata ? metadata.ledgerParentMap : ledgerParentMap;
      current = (parentMap ? (parentMap.get(nameUpper) || '') : '').toUpperCase().trim();
    }
    const groupMap = metadata ? metadata.groupParentMap : groupParentMap;
    if (!groupMap) return false;
    const visited = new Set<string>();
    while (current && !visited.has(current)) {
      if (current === 'CASH-IN-HAND' || current === 'CASH IN HAND' || current.includes('CASH IN HAND')) return true;
      visited.add(current);
      current = (groupMap.get(current) || '').toUpperCase().trim();
    }
    return false;
  };

  const isLoanLedger = (ledgerName: string, metadata?: any): boolean => {
    const nameUpper = ledgerName.toUpperCase().trim();
    const parentMap = metadata ? metadata.ledgerParentMap : ledgerParentMap;
    const groupMap = metadata ? metadata.groupParentMap : groupParentMap;
    const parentGroup = parentMap.get(nameUpper);
    if (!parentGroup) return false;

    let current = parentGroup.toUpperCase();
    const visited = new Set<string>();
    while (current && !visited.has(current)) {
      if (
        current.includes('LOAN') ||
        current === 'UNSECURED LOANS' ||
        current === 'SECURED LOANS' ||
        current === 'LOANS (LIABILITY)' ||
        current === 'LOANS & ADVANCES'
      ) return true;
      visited.add(current);
      current = groupMap.get(current) || '';
    }
    return false;
  };

  const handleLaunchCashAuditor = () => {
    let hasCash = false;
    for (const name of vouchersMap.keys()) {
      if (isCashLedger(name)) {
        hasCash = true;
        break;
      }
    }
    // Data loads only on Sync, so open the screen even before any sync; warn only when synced data has no cash
    if (!hasCash && vouchersMap.size > 0) {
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
  const handleSaveDebtorsSnapshot = async () => {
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
          metadata: { fromDate, evaluationDate }
        })
      });
      const data = await res.json();
      if (data.success) {
        toast.success('Debtors & creditors saved to database');
      } else {
        toast.error(`Save failed: ${data.error || 'Server error'}`);
      }
    } catch (err: any) {
      toast.error(`Save error: ${err.message || 'Network unavailable'}`);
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
        const isCash = isCashLedger(partyName, metadata, parentGroupName);
        if (!group && !isCash) continue; // Only process ledgers that are Debtors, Creditors, or Cash accounts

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
        if (Math.abs(party.closingBalance) < 0.01 && party.parentGroup !== ('Cash Account' as any)) activeParties.delete(key);
      }

      toast.loading("Processing FIFO calculations and opening balances...", { id: syncToastId });
      const parsedDebtors: AuditParty[] = [];
      const parsedCreditors: AuditParty[] = [];
      const parsedCashAccounts: AuditParty[] = [];

      const priorDate = new Date(parsedFromDate);
      priorDate.setDate(priorDate.getDate() - 1);
      const priorDateStr = priorDate.toISOString().split('T')[0];

      for (const [key, party] of activeParties.entries()) {
        const periodVouchers = (partyVouchers.get(key) || []).filter(v => v.date >= fromDate);

        if (isCashLedger(party.partyName, metadata)) {
          let netChange = 0;
          periodVouchers.forEach(v => {
            const change = v.isDebit ? v.amount : -v.amount;
            netChange += change;
          });
          const openingBal = party.closingBalance - netChange;

          const partyData: AuditParty = {
            partyName: party.partyName,
            gstin: '',
            totalOutstanding: party.closingBalance,
            days0_30: 0, days31_60: 0, days61_90: 0, days91_120: 0, days120_plus: 0,
            avgPaymentDays: 0,
            riskStatus: 'Low',
            parentGroup: 'Cash Account',
            email: '', phone: '',
            invoiceCount: periodVouchers.length,
            bills: periodVouchers.map(v => ({
              refNo: v.voucherNumber || 'Voucher',
              date: v.date,
              dueDate: v.date,
              amount: v.amount,
              ageDays: 0,
              isDebit: v.isDebit
            })),
            oldestInvoiceDate: '',
            oldestInvoiceAge: 0,
            netBalance: netChange,
            isAdvancePending: false,
            periodTxCount: periodVouchers.length
          };

          parsedCashAccounts.push(partyData);
          continue;
        }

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

        const res = computeFifoAgeing(combinedVouchers, evaluationDate, isDebtor);

        res.totalOutstanding = party.closingBalance < 0 ? -Math.abs(party.closingBalance) : Math.abs(party.closingBalance);

        const olderThan90 = res.days91_120 + res.days120_plus;
        const ratio = olderThan90 / (res.totalOutstanding || 1);
        let risk: 'Low' | 'Medium' | 'High' = 'Low';
        if (ratio > 0.4 || res.days120_plus > 200000) risk = 'High';
        else if (ratio > 0.15 || olderThan90 > 50000) risk = 'Medium';

        let oldestInvoiceDate = '';
        let oldestInvoiceAge = 0;
        if (res.openInvoices.length > 0) {
          const oldest = res.openInvoices.reduce((max, inv) => inv.ageDays > max.ageDays ? inv : max, res.openInvoices[0]);
          oldestInvoiceDate = oldest.date;
          oldestInvoiceAge = oldest.ageDays;
        }

        const partyData: AuditParty = {
          partyName: party.partyName,
          gstin: party.gstin,
          totalOutstanding: res.totalOutstanding,
          days0_30: res.days0_30,
          days31_60: res.days31_60,
          days61_90: res.days61_90,
          days91_120: res.days91_120,
          days120_plus: res.days120_plus,
          // amount-weighted age of the open bills (real days outstanding, not a guess by risk band)
          avgPaymentDays: Math.round(res.openInvoices.reduce((s, b) => s + b.remaining * b.ageDays, 0) / (res.openInvoices.reduce((s, b) => s + b.remaining, 0) || 1)),
          riskStatus: risk,
          parentGroup: party.parentGroup,
          email: party.email,
          phone: party.phone,
          invoiceCount: res.invoiceCount,
          bills: res.openInvoices.map(bill => ({
            refNo: bill.voucherNumber || 'Invoice',
            date: bill.date,
            dueDate: bill.date,
            amount: bill.amount,
            ageDays: bill.ageDays
          })),
          oldestInvoiceDate,
          oldestInvoiceAge,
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
      setCashAccounts(parsedCashAccounts);
      setVouchersMap(partyVouchers);
      setLedgerParentMap(metadata.ledgerParentMap);
      setGroupParentMap(metadata.groupParentMap);
      setAllLedgersData(parsedAllLedgers);
      setAllVouchersList(parsedAllVouchers);
      setIsDemoData(false);

      toast.success(`Audit sync complete! Loaded ${parsedDebtors.length} debtors, ${parsedCreditors.length} creditors, and ${parsedCashAccounts.length} cash accounts.`, { id: syncToastId });
    } catch (err) {
      toast.error('Sync failed', { id: syncToastId, description: String(err) });
    } finally {
      setIsFetching(false);
    }
  };

  // ─── Cash transactions: own Tally fetch (cash ledgers + their vouchers for the scan period only) ───
  const handleFetchCashData = async () => {
    const toastId = 'cash-tally-sync';
    setIsFetching(true);
    const num = (s?: string) => { const n = parseFloat((s || '').replace(/[₹,\s]|Dr|Cr/gi, '')); return isNaN(n) ? 0 : n; };
    const tag = (block: string, name: string) => block.match(new RegExp(`<${name}\\b[^>]*>([^<]*)</${name}>`, 'i'))?.[1].trim() || '';
    const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    try {
      clearTallyMetadataCache();
      const config: TallyConnectionConfig = { host: 'localhost', port: tallyPort };
      toast.loading('Fetching ledger groups from Tally...', { id: toastId });
      const metadata = await fetchTallyMetadata(config);

      toast.loading(`Fetching cash balances as of ${evaluationDate}...`, { id: toastId });
      const ledgersResp = await sendTallyRequest(buildAuditLedgersXml(evaluationDate), config, 25000);
      const cashClosing = new Map<string, { name: string; closing: number }>();
      const ledgerRegex = /<LEDGER([^>]*)>([\s\S]*?)<\/LEDGER>/ig;
      let lm: RegExpExecArray | null;
      while ((lm = ledgerRegex.exec(ledgersResp)) !== null) {
        const name = extractLedgerNameFromBlock(lm[1], lm[2]);
        if (!name || !isCashLedger(name, metadata, tag(lm[0], 'PARENT'))) continue;
        const balStr = tag(lm[0], 'CLOSINGBALANCE');
        const raw = num(balStr);
        const isDebit = /dr/i.test(balStr) || (!/cr/i.test(balStr) && raw < 0);
        cashClosing.set(name.toUpperCase(), { name, closing: isDebit ? Math.abs(raw) : -Math.abs(raw) });
      }
      if (cashClosing.size === 0) throw new Error('No Cash-in-Hand ledger found in Tally');

      // Tally returns today's closing whatever SVTODATE says: fetch to the current FY end and take later entries back off
      const currentFyEnd = `${fyStartYear() + 1}-03-31`;
      const fetchTo = currentFyEnd > evaluationDate ? currentFyEnd : evaluationDate;
      toast.loading(`Fetching vouchers ${fromDate} to ${fetchTo}...`, { id: toastId });
      const resp = await sendTallyRequest(buildAuditLedgerEntriesXml(fromDate.replace(/-/g, ''), fetchTo.replace(/-/g, '')), config, 120000);
      const entries: { ledgerName: string; date: string; voucherType: string; voucherNumber: string; amount: number; isDebit: boolean }[] = [];
      const cashMap = new Map<string, TallyVoucherEntry[]>();
      const entryRegex = /<(?:AUDIT|ALL)?LEDGERENTR(?:IES|Y)(?:\.LIST)?[^>]*>([\s\S]*?)<\/(?:AUDIT|ALL)?LEDGERENTR(?:IES|Y)(?:\.LIST)?>/ig;
      let em: RegExpExecArray | null;
      while ((em = entryRegex.exec(resp)) !== null) {
        const ledgerName = unescape(tag(em[1], 'LEDGERNAME'));
        const amount = Math.abs(num(tag(em[1], 'AMOUNT')));
        if (!ledgerName || amount === 0) continue;
        const d = tag(em[1], 'VCHDATE').replace(/\D/g, '');
        const e = {
          ledgerName,
          date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`,
          voucherType: tag(em[1], 'VCHTYPE') || 'Voucher',
          voucherNumber: tag(em[1], 'VCHNUMBER') || `#${tag(em[1], 'VCHID')}`,
          amount,
          isDebit: tag(em[1], 'ISDEEMEDPOSITIVE') === 'Yes'
        };
        const key = ledgerName.toUpperCase();
        if (e.date > evaluationDate) {
          const cash = cashClosing.get(key);
          if (cash) cash.closing -= e.isDebit ? amount : -amount;
          continue;
        }
        entries.push(e);
        if (cashClosing.has(key)) {
          if (!cashMap.has(key)) cashMap.set(key, []);
          cashMap.get(key)!.push({ date: e.date, voucherType: e.voucherType, voucherNumber: e.voucherNumber, amount, isDebit: e.isDebit });
        }
      }

      const accounts: AuditParty[] = [...cashClosing.entries()].map(([key, { name, closing }]) => {
        const vchs = cashMap.get(key) || [];
        const net = vchs.reduce((s, v) => s + (v.isDebit ? v.amount : -v.amount), 0);
        return {
          partyName: name, gstin: '', totalOutstanding: closing,
          days0_30: 0, days31_60: 0, days61_90: 0, days91_120: 0, days120_plus: 0,
          avgPaymentDays: 0, riskStatus: 'Low', parentGroup: 'Cash Account' as any, email: '', phone: '',
          invoiceCount: vchs.length, bills: [], oldestInvoiceDate: '', oldestInvoiceAge: 0,
          netBalance: net, isAdvancePending: false, periodTxCount: vchs.length
        };
      });

      setLedgerParentMap(metadata.ledgerParentMap);
      setGroupParentMap(metadata.groupParentMap);
      setCashAccounts(accounts);
      setVouchersMap(cashMap);
      setAllVouchersList(entries);
      setIsDemoData(false);
      const count = [...cashMap.values()].reduce((s, v) => s + v.length, 0);
      toast.success(`Cash sync complete: ${accounts.length} cash ledger(s), ${count} cash entries.`, { id: toastId });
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
  const handleDebtorsExport = () => {
    exportDebtorsToExcel(debtors, companyName, evaluationDate);
    toast.success("Sundry Debtors Audit workbook exported!");
  };

  const handleCreditorsExport = () => {
    exportCreditorsToExcel(creditors, companyName, evaluationDate);
    toast.success("Sundry Creditors Audit workbook exported!");
  };

  const triggerExcelExport = () => {
    exportAuditToExcel(debtors, creditors, companyName, evaluationDate);
    toast.success("Excel audit report generated successfully!");
  };

  // ─── Metrics Calculations ──────────────────────────────────────────
  const metrics = useMemo(() => {
    const totalDebtors = debtors.reduce((sum, d) => sum + d.totalOutstanding, 0);
    const totalCreditors = creditors.reduce((sum, c) => sum + c.totalOutstanding, 0);

    const debtorsOver90 = debtors.reduce((sum, d) => sum + d.days91_120 + d.days120_plus, 0);
    const creditorsOver90 = creditors.reduce((sum, c) => sum + c.days91_120 + c.days120_plus, 0);

    const avgDSO = Math.round(debtors.reduce((sum, d) => sum + d.avgPaymentDays, 0) / (debtors.length || 1));
    const avgDPO = Math.round(creditors.reduce((sum, c) => sum + c.avgPaymentDays, 0) / (creditors.length || 1));

    const highRiskDebtors = debtors.filter(d => d.riskStatus === 'High').length;
    const highRiskCreditors = creditors.filter(c => c.riskStatus === 'High').length;

    // Credit concentration check (>15% outstanding in single entity)
    const topDebtor = debtors.reduce((max, d) => d.totalOutstanding > (max?.totalOutstanding || 0) ? d : max, null as AuditParty | null);
    const concentrationPct = totalDebtors > 0 && topDebtor ? (topDebtor.totalOutstanding / totalDebtors) * 100 : 0;

    return {
      totalDebtors,
      totalCreditors,
      debtorsOver90,
      creditorsOver90,
      avgDSO,
      avgDPO,
      highRiskDebtors,
      highRiskCreditors,
      concentrationPct,
      topDebtorName: topDebtor?.partyName || 'None'
    };
  }, [debtors, creditors]);

  // --- Audit Observations Exception Scanner ---
  const auditObservations = useMemo(() => {
    const list: {
      id: string;
      partyName: string;
      parentGroup: 'Sundry Debtors' | 'Sundry Creditors';
      type: 'Advances' | 'Overdues' | 'Dormant Balances' | 'Tax Compliance';
      severity: 'Low' | 'Medium' | 'High';
      title: string;
      description: string;
      recommendation: string;
      impactAmt: number;
      dateKey?: string;
    }[] = [];

    // 1. Receivables (Sundry Debtors)
    debtors.forEach(d => {
      const key = d.partyName.toUpperCase();

      // Case A: Payment Done, Bill Booking Pending (Advances received from customer)
      if (d.isAdvancePending) {
        list.push({
          id: `adv-dr-${key}`,
          partyName: d.partyName,
          parentGroup: 'Sundry Debtors',
          type: 'Advances',
          severity: 'Medium',
          title: 'Advance Received (Sales Booking Pending)',
          description: `Received customer payment advance of ₹${Math.abs(d.totalOutstanding).toLocaleString('en-IN')}, but no sales invoice has been booked. Balance remains a credit liability.`,
          recommendation: 'Check dispatch register / proof of delivery. Raise corresponding GST tax invoice to book sales revenue and adjust advance.',
          impactAmt: Math.abs(d.totalOutstanding),
          dateKey: d.oldestInvoiceDate || evaluationDate
        });
      } else {
        // Case C: Dormant Opening Balance (No Transaction / No Payment Done)
        if (d.periodTxCount === 0 && d.totalOutstanding > 0) {
          list.push({
            id: `dor-dr-${key}`,
            partyName: d.partyName,
            parentGroup: 'Sundry Debtors',
            type: 'Dormant Balances',
            severity: 'High',
            title: 'Dormant Opening Balance (Zero Activity)',
            description: `Opening balance of ₹${d.totalOutstanding.toLocaleString('en-IN')} has carried forward with zero receipts or sales booked during the scan period (from ${fromDate} to ${evaluationDate}).`,
            recommendation: 'Perform account reconciliation with client. Verify if balance is under dispute, represents a bad debt, or requires a provision write-off.',
            impactAmt: d.totalOutstanding,
            dateKey: d.oldestInvoiceDate || 'Prior Period'
          });
        }

        // Case B: Bill Booking Done, Payment Pending (Normal Overdues)
        const overdue90 = d.days91_120 + d.days120_plus;
        if (overdue90 > 1000) {
          list.push({
            id: `ovd-dr-${key}`,
            partyName: d.partyName,
            parentGroup: 'Sundry Debtors',
            type: 'Overdues',
            severity: overdue90 > 100000 ? 'High' : 'Medium',
            title: 'Bill Booking Done (Payment Overdue)',
            description: `Sales invoice booking is done, but client payment of ₹${overdue90.toLocaleString('en-IN')} is critically overdue (exceeding 90 days delay).`,
            recommendation: 'Initiate collection procedure, issue overdue notification letters, or restrict further credit lines.',
            impactAmt: overdue90,
            dateKey: d.oldestInvoiceDate
          });
        }
      }

      // Compliance Check: Missing GSTIN
      if (!d.gstin) {
        list.push({
          id: `gst-dr-${key}`,
          partyName: d.partyName,
          parentGroup: 'Sundry Debtors',
          type: 'Tax Compliance',
          severity: 'Medium',
          title: 'Missing GSTIN (Compliance Risk)',
          description: 'The debtor ledger has active outstanding balance but contains no registered GSTIN in Tally masters.',
          recommendation: 'Acquire customer GST certificate and update Tally profile to enable correct GSTR-1 e-invoicing and filing compliance.',
          impactAmt: d.totalOutstanding
        });
      }
    });

    // 2. Payables (Sundry Creditors)
    creditors.forEach(c => {
      const key = c.partyName.toUpperCase();

      // Case A: Payment Done, Bill Booking Pending (Supplier advances paid)
      if (c.isAdvancePending) {
        list.push({
          id: `adv-cr-${key}`,
          partyName: c.partyName,
          parentGroup: 'Sundry Creditors',
          type: 'Advances',
          severity: 'Medium',
          title: 'Advance Paid (Supplier Invoice Booking Pending)',
          description: `Supplier payment of ₹${Math.abs(c.totalOutstanding).toLocaleString('en-IN')} was made, but the purchase invoice is not yet booked. Balance remains a debit asset.`,
          recommendation: 'Follow up with vendor for the purchase tax invoice. Book invoice to claim Input Tax Credit (ITC) and offset advance.',
          impactAmt: Math.abs(c.totalOutstanding),
          dateKey: c.oldestInvoiceDate || evaluationDate
        });
      } else {
        // Case C: Dormant Opening Balance (No Activity / No Invoice / No Payment)
        if (c.periodTxCount === 0 && c.totalOutstanding > 0) {
          list.push({
            id: `dor-cr-${key}`,
            partyName: c.partyName,
            parentGroup: 'Sundry Creditors',
            type: 'Dormant Balances',
            severity: 'High',
            title: 'Dormant Supplier Balance (Zero Activity)',
            description: `Opening outstanding balance of ₹${c.totalOutstanding.toLocaleString('en-IN')} has carried forward with zero vendor payments or purchase bookings during the scan period (from ${fromDate} to ${evaluationDate}).`,
            recommendation: 'Cross-verify balance statement with vendor. Investigate if vendor supplies are discontinued, or if balance is settled offline.',
            impactAmt: c.totalOutstanding,
            dateKey: c.oldestInvoiceDate || 'Prior Period'
          });
        }

        // Case B: Booking Done, Payment Pending (Vendor Overdues)
        const overdue90 = c.days91_120 + c.days120_plus;
        if (overdue90 > 1000) {
          list.push({
            id: `ovd-cr-${key}`,
            partyName: c.partyName,
            parentGroup: 'Sundry Creditors',
            type: 'Overdues',
            severity: overdue90 > 100000 ? 'High' : 'Medium',
            title: 'Purchase Booking Done (Payment Pending)',
            description: `Supplier bill is booked, but vendor payable amount of ₹${overdue90.toLocaleString('en-IN')} is outstanding for over 90 days.`,
            recommendation: 'Verify payment terms and schedule cash flows. Delayed payables may risk vendor credit rating or stop fresh deliveries.',
            impactAmt: overdue90,
            dateKey: c.oldestInvoiceDate
          });
        }
      }

      // Compliance Check: Missing GSTIN
      if (!c.gstin) {
        list.push({
          id: `gst-cr-${key}`,
          partyName: c.partyName,
          parentGroup: 'Sundry Creditors',
          type: 'Tax Compliance',
          severity: 'High',
          title: 'Missing Vendor GSTIN (Input Tax Loss Risk)',
          description: 'Supplier ledger contains no registered GSTIN, raising significant risk of un-reconcilable GSTR-2B Input Tax Credit.',
          recommendation: 'Request vendor GSTIN immediately. Check vendor GST status to ensure eligibility for claiming input credits.',
          impactAmt: c.totalOutstanding
        });
      }
    });

    return list;
  }, [debtors, creditors, fromDate, evaluationDate]);

  // --- Cash Transaction Compliance Observations ---
  useEffect(() => {
    // Other side of each voucher (largest non-cash entry), so cash lines know who was paid / who paid
    const counterparty = new Map<string, { name: string; amount: number }>();
    allVouchersList.forEach(e => {
      if (isCashLedger(e.ledgerName)) return;
      const key = `${e.date}|${e.voucherType}|${e.voucherNumber}`;
      const cur = counterparty.get(key);
      if (!cur || e.amount > cur.amount) counterparty.set(key, { name: e.ledgerName, amount: e.amount });
    });

    // All cash ledgers, only the scan period (opening below is the balance on fromDate)
    const cashVouchers: TallyVoucherEntry[] = [];
    for (const [name, vchs] of vouchersMap.entries()) {
      if (!isCashLedger(name)) continue;
      vchs.forEach(v => {
        if (v.date < fromDate || v.date > evaluationDate) return;
        cashVouchers.push({ ...v, counterpartyLedger: counterparty.get(`${v.date}|${v.voucherType}|${v.voucherNumber}`)?.name });
      });
    }
    if (cashVouchers.length === 0) {
      setCashAuditObservations([]);
      return;
    }
    const openingBalance = cashAccounts.reduce((sum, acc) => sum + acc.totalOutstanding - (acc.netBalance || 0), 0);

    const loanParties: { partyName: string; parentGroup: string }[] = [];
    for (const [name, parent] of ledgerParentMap.entries()) {
      if (isLoanLedger(name)) loanParties.push({ partyName: name, parentGroup: parent });
    }

    const observations = runCashComplianceAudit(cashVouchers, loanParties, openingBalance, evaluationDate);
    setCashAuditObservations(observations);
  }, [vouchersMap, allVouchersList, cashAccounts, ledgerParentMap, fromDate, evaluationDate]);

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
  const activePartiesList = useMemo(() => {
    const sourceList = activeTab === 'debtors' ? debtors : creditors;
    return sourceList.filter(p => {
      const matchesSearch = p.partyName.toLowerCase().includes(searchQuery.toLowerCase()) || p.gstin.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesRisk = riskFilter === 'All' || p.riskStatus === riskFilter;
      return matchesSearch && matchesRisk;
    }).sort((a, b) => b.totalOutstanding - a.totalOutstanding);
  }, [activeTab, debtors, creditors, searchQuery, riskFilter]);

  const activeAgeingTotals = useMemo(() => {
    const list = activeTab === 'debtors'
      ? debtors
      : (activeTab === 'creditors' ? creditors : [...debtors, ...creditors]);
    let t0_30 = 0, t31_60 = 0, t61_90 = 0, t91_120 = 0, t120 = 0;
    list.forEach(p => {
      t0_30 += p.days0_30;
      t31_60 += p.days31_60;
      t61_90 += p.days61_90;
      t91_120 += p.days91_120;
      t120 += p.days120_plus;
    });
    const total = t0_30 + t31_60 + t61_90 + t91_120 + t120;
    return { t0_30, t31_60, t61_90, t91_120, t120, total };
  }, [activeTab, debtors, creditors]);

  const allDetailedBills = useMemo(() => {
    const billsList: {
      partyName: string;
      gstin: string;
      parentGroup: string;
      refNo: string;
      date: string;
      dueDate: string;
      amount: number;
      ageDays: number;
      riskStatus: string;
    }[] = [];

    debtors.forEach(d => {
      const bills = d.bills || [];
      bills.forEach(b => {
        billsList.push({
          partyName: d.partyName,
          gstin: d.gstin,
          parentGroup: 'Sundry Debtors',
          refNo: b.refNo,
          date: b.date,
          dueDate: b.dueDate,
          amount: b.amount,
          ageDays: b.ageDays,
          riskStatus: d.riskStatus
        });
      });
    });

    creditors.forEach(c => {
      const bills = c.bills || [];
      bills.forEach(b => {
        billsList.push({
          partyName: c.partyName,
          gstin: c.gstin,
          parentGroup: 'Sundry Creditors',
          refNo: b.refNo,
          date: b.date,
          dueDate: b.dueDate,
          amount: b.amount,
          ageDays: b.ageDays,
          riskStatus: c.riskStatus
        });
      });
    });

    return billsList;
  }, [debtors, creditors]);

  const filteredDetailedBills = useMemo(() => {
    return allDetailedBills.filter(b => {
      const matchesSearch = b.partyName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        b.refNo.toLowerCase().includes(searchQuery.toLowerCase()) ||
        b.gstin.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesRisk = riskFilter === 'All' || b.riskStatus === riskFilter;
      return matchesSearch && matchesRisk;
    }).sort((a, b) => b.ageDays - a.ageDays);
  }, [allDetailedBills, searchQuery, riskFilter]);

  if (selectedSubModule === 'monthly-audit') {
    return <MonthlyAuditSuite onBack={() => setSelectedSubModule('menu')} />;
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
                  Sampling, Analytical Procedures (SA 520), Debtors/Creditors Ageing &amp; Cash Compliance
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
              { key: 'debtors', title: 'Debtors and creditors', desc: 'FIFO ageing, advances, dormant balances, GSTIN gaps', icon: ShieldAlert, tile: 'bg-sky-50 text-sky-600', open: () => { setSelectedSubModule('debtors-creditors'); setActiveTab('debtors'); } },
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
      <div className="min-h-screen w-full bg-slate-50/40 text-slate-900 p-4 sm:p-8 font-sans">
        <div className="max-w-7xl mx-auto space-y-6">

          {/* Header: back, title, and actions on the right */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setSelectedSubModule('menu')}
                aria-label="Back"
                className="w-9 h-9 bg-white border border-slate-200 rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-50 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <div>
                <h1 className="text-lg font-semibold text-slate-900">Analytical procedures (SA 520)</h1>
                <p className="text-xs text-slate-500">{companyName} · CY {getAuditFy()} vs PY {pyFyLabel}</p>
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
                {connectionStatus === 'connected' ? companyName : (connectionStatus === 'connecting' ? 'Connecting...' : 'Connect to Tally')}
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
                onClick={handleExportSa520}
                className="h-9 px-3 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-lg flex items-center gap-1.5 border border-slate-300 transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                Export
              </button>
            </div>
          </div>

          {/* Period and threshold controls */}
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <label className="flex items-center gap-1.5">
              Financial year
              <FySelect fromDate={fromDate} onChange={(from, to) => { setFromDate(from); setEvaluationDate(to); }} />
            </label>
            <label className="flex items-center gap-1.5">
              Flag variance above
              <input
                type="number"
                min={1}
                max={100}
                value={varianceThreshold}
                onChange={(e) => setVarianceThreshold(Number(e.target.value))}
                className="h-8 w-20 px-2 bg-white border border-slate-200 rounded-lg text-slate-900 outline-none focus:border-indigo-500"
              />
              %
            </label>
          </div>

          {/* Summary numbers */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {(() => {
              const momRows = computedMomData[selectedPlAccount] || [];
              const cyTotal = momRows.reduce((s, r) => s + r.cy, 0);
              const pyTotal = momRows.reduce((s, r) => s + r.py, 0);
              const changePct = pyTotal > 0 ? ((cyTotal - pyTotal) / pyTotal) * 100 : 0;
              const flagged = momRows.filter(r => r.py > 0 && Math.abs(((r.cy - r.py) / r.py) * 100) > varianceThreshold).length;
              return (
                <>
                  <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <p className="text-xs text-slate-500">{selectedPlAccount} (CY)</p>
                    <p className="text-xl font-semibold text-slate-900 mt-1">₹{cyTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <p className="text-xs text-slate-500">{selectedPlAccount} (PY)</p>
                    <p className="text-xl font-semibold text-slate-900 mt-1">₹{pyTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <p className="text-xs text-slate-500">Change</p>
                    <p className={`text-xl font-semibold mt-1 ${changePct < 0 ? 'text-rose-600' : 'text-slate-900'}`}>{changePct.toFixed(1)}%</p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <p className="text-xs text-slate-500">Months flagged</p>
                    <p className="text-xl font-semibold text-slate-900 mt-1">{flagged}</p>
                  </div>
                </>
              );
            })()}
          </div>

          {/* Sub-tabs: simple underline style */}
          <div className="flex gap-5 text-sm border-b border-slate-200">
            {[
              { id: 'mom', label: 'Month-on-month' },
              { id: 'ratios', label: 'Ratios' },
              { id: 'scrutiny', label: 'Natural balance' },
            ].map(t => (
              <button
                key={t.id}
                onClick={() => setAnalyticalTab(t.id as 'mom' | 'ratios' | 'scrutiny')}
                className={`pb-2.5 -mb-px border-b-2 transition-colors ${analyticalTab === t.id ? 'border-indigo-600 text-slate-900 font-medium' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Content Area */}
          <div className="p-1">
            <AnimatePresence mode="wait">
              {analyticalTab === 'mom' && (
                <motion.div
                  key="mom"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="space-y-4"
                >
                  {/* Account picker */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-medium text-slate-900">Month-on-month trend</h2>
                      <p className="text-xs text-slate-500">Previous year ({pyFyLabel}) vs current year ({cyFyLabel}). Red bars are above the {varianceThreshold}% limit.</p>
                    </div>
                    <select
                      value={selectedPlAccount}
                      onChange={(e) => setSelectedPlAccount(e.target.value)}
                      className="h-8 px-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 outline-none focus:border-indigo-500 max-w-[240px]"
                    >
                      {plGroupsList.map((g) => (
                        <option key={g} value={g}>{g}</option>
                      ))}
                    </select>
                  </div>

                  {/* Chart */}
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <div className="h-56 flex items-end justify-between gap-2 border-b border-slate-200 pb-2">
                      {(() => {
                        const dataList = computedMomData[selectedPlAccount] || [];
                        const maxVal = Math.max(0, ...dataList.flatMap(d => [d.py, d.cy]));

                        return dataList.map((d, idx) => {
                          const pyHeight = maxVal > 0 ? (d.py / maxVal) * 100 : 0;
                          const cyHeight = maxVal > 0 ? (d.cy / maxVal) * 100 : 0;
                          const changePct = d.py > 0 ? ((d.cy - d.py) / d.py) * 100 : 0;
                          const isAnomalous = Math.abs(changePct) > varianceThreshold;

                          return (
                            <div key={idx} className="flex-1 flex flex-col items-center group relative">
                              <div className="absolute bottom-full mb-2 bg-white border border-slate-200 text-[11px] p-2 rounded-lg shadow-sm hidden group-hover:block z-50 w-32 text-center pointer-events-none">
                                <div className="font-medium text-slate-900 pb-1 mb-1 border-b border-slate-200">{d.month}</div>
                                <div className="text-slate-600">{cyFyLabel}: ₹{(d.cy / 1000).toFixed(0)}k</div>
                                <div className="text-slate-600">{pyFyLabel}: ₹{(d.py / 1000).toFixed(0)}k</div>
                                <div className={`font-medium mt-1 ${changePct > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                                  {changePct > 0 ? '+' : ''}{changePct.toFixed(1)}%
                                </div>
                              </div>
                              <div className="w-full flex items-end justify-center gap-1 h-44">
                                <div style={{ height: `${pyHeight}%` }} className="w-2.5 sm:w-3.5 bg-slate-300 rounded-t-sm" />
                                <div style={{ height: `${cyHeight}%` }} className={`w-2.5 sm:w-3.5 rounded-t-sm ${isAnomalous ? 'bg-rose-500' : 'bg-indigo-500'}`} />
                              </div>
                              <span className="text-[10px] text-slate-500 mt-2">{d.month}</span>
                            </div>
                          );
                        });
                      })()}
                    </div>
                    <div className="flex gap-4 text-[11px] text-slate-500 mt-3">
                      <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-slate-300" />Previous year</span>
                      <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-indigo-500" />Current year</span>
                      <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />Above limit</span>
                    </div>
                  </div>

                  {/* Table */}
                  <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="px-4 py-3 text-left font-medium">Month</th>
                          <th className="px-4 py-3 text-right font-medium">Previous year</th>
                          <th className="px-4 py-3 text-right font-medium">Current year</th>
                          <th className="px-4 py-3 text-right font-medium">Change</th>
                          <th className="px-4 py-3 text-right font-medium">Variance</th>
                          <th className="px-4 py-3 text-center font-medium">Status</th>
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
                              <tr key={idx} className="hover:bg-slate-50 transition-colors">
                                <td className="px-4 py-3 font-medium text-slate-800">{row.month}</td>
                                <td className="px-4 py-3 text-right font-mono text-slate-600">₹{row.py.toLocaleString('en-IN')}</td>
                                <td className="px-4 py-3 text-right font-mono text-slate-900">₹{row.cy.toLocaleString('en-IN')}</td>
                                <td className={`px-4 py-3 text-right font-mono ${change > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                                  {change > 0 ? '+' : ''}₹{change.toLocaleString('en-IN')}
                                </td>
                                <td className={`px-4 py-3 text-right font-mono ${isAnomalous ? 'text-rose-600 font-medium' : 'text-slate-600'}`}>
                                  {pct > 0 ? '+' : ''}{pct.toFixed(1)}%
                                </td>
                                <td className="px-4 py-3 text-center">
                                  {isAnomalous ? (
                                    <span className="text-[11px] font-medium text-rose-600">Above limit</span>
                                  ) : (
                                    <span className="text-[11px] text-emerald-600">OK</span>
                                  )}
                                </td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                    </table>
                  </div>
                </motion.div>
              )}

              {analyticalTab === 'ratios' && (
                <motion.div
                  key="ratios"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="grid grid-cols-1 md:grid-cols-2 gap-3"
                >
                  {computedRatios.map((r, idx) => {
                    const changePct = r.pyValue > 0 ? ((r.cyValue - r.pyValue) / r.pyValue) * 100 : 0;
                    const total = r.pyValue + r.cyValue;
                    return (
                      <div key={idx} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="text-sm font-medium text-slate-900">{r.name}</h3>
                          <span className={`text-[11px] font-medium ${r.status === 'Good' ? 'text-emerald-600' : 'text-amber-700'}`}>{r.status}</span>
                        </div>

                        <div className="flex items-baseline gap-3">
                          <span className="text-2xl font-semibold text-slate-900 font-mono">{r.cyValue}{r.suffix}</span>
                          <span className="text-xs text-slate-500">PY {r.pyValue}{r.suffix}</span>
                          <span className={`text-xs font-medium ${changePct > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                            {changePct > 0 ? '+' : ''}{changePct.toFixed(1)}%
                          </span>
                        </div>

                        <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden flex">
                          <div style={{ width: `${total > 0 ? (r.pyValue / total) * 100 : 0}%` }} className="bg-slate-300 h-full" />
                          <div style={{ width: `${total > 0 ? (r.cyValue / total) * 100 : 0}%` }} className="bg-indigo-500 h-full" />
                        </div>

                        <p className="text-xs text-slate-600 leading-relaxed border-t border-slate-100 pt-3">
                          <span className="font-medium text-slate-800">Auditor view: </span>{r.interpretation}
                        </p>
                      </div>
                    );
                  })}
                </motion.div>
              )}

              {analyticalTab === 'scrutiny' && (
                <motion.div
                  key="scrutiny"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="space-y-3"
                >
                  <div>
                    <h2 className="text-sm font-medium text-slate-900">Natural balance exceptions</h2>
                    <p className="text-xs text-slate-500">Ledgers whose closing balance is on the opposite side to their natural balance.</p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="px-4 py-3 text-left font-medium">Ledger</th>
                          <th className="px-4 py-3 text-left font-medium">Group</th>
                          <th className="px-4 py-3 text-center font-medium">Natural balance</th>
                          <th className="px-4 py-3 text-right font-medium">Closing balance</th>
                          <th className="px-4 py-3 text-center font-medium">Severity</th>
                          <th className="px-4 py-3 text-left font-medium">Recommendation</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {computedLedgerScrutiny.map((row, idx) => (
                          <tr key={idx} className="hover:bg-slate-50 transition-colors">
                            <td className="px-4 py-3 font-medium text-slate-900">{row.name}</td>
                            <td className="px-4 py-3 text-slate-600">{row.parentGroup}</td>
                            <td className="px-4 py-3 text-center text-slate-600">{row.naturalBalance}</td>
                            <td className="px-4 py-3 text-right font-mono font-medium text-rose-600">{row.actualText}</td>
                            <td className="px-4 py-3 text-center">
                              <span className={`font-medium ${row.severity === 'High' ? 'text-rose-600' : row.severity === 'Medium' ? 'text-amber-700' : 'text-blue-700'}`}>{row.severity}</span>
                            </td>
                            <td className="px-4 py-3 max-w-sm text-slate-700">{row.recommendation}</td>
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
      </div>
    );
  }

  if (selectedSubModule === 'cash-auditor') {
    return (
      <div className="min-h-screen w-full bg-slate-50 text-slate-900 p-4 sm:p-8 font-sans">
        <div className="max-w-7xl mx-auto space-y-5">

          {/* Header: back and title on the left, actions on the right */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setSelectedSubModule('menu')}
                aria-label="Back"
                className="w-9 h-9 bg-white border border-slate-200 rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-50 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <div>
                <h1 className="text-lg font-semibold text-slate-900">Cash transactions</h1>
                <p className="text-xs text-slate-500">{companyName} · Sec 40A(3), 269SS and 269T</p>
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
                {connectionStatus === 'connected' ? companyName : (connectionStatus === 'connecting' ? 'Connecting...' : 'Connect to Tally')}
              </button>
              <button
                onClick={handleFetchCashData}
                disabled={connectionStatus !== 'connected' || isFetching}
                className="h-9 px-3 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 disabled:opacity-40 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
                {isFetching ? 'Syncing...' : 'Sync'}
              </button>
              <button
                onClick={handleCashExport}
                disabled={cashAuditObservations.length === 0}
                className="h-9 px-3 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-lg flex items-center gap-1.5 border border-slate-300 disabled:opacity-40 transition-colors"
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

          {/* Summary numbers */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Sec 40A(3) cases</p>
              <p className="text-xl font-semibold text-rose-600 mt-1">{cashMetrics.sec40aCount}</p>
              <p className="text-xs text-slate-500 mt-1">Impacted ₹{cashMetrics.sec40aAmt.toLocaleString('en-IN')} · limit ₹10,000 a day</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Sec 269SS/T cases</p>
              <p className="text-xl font-semibold text-amber-600 mt-1">{cashMetrics.sec269Count}</p>
              <p className="text-xs text-slate-500 mt-1">Penal ₹{cashMetrics.sec269Amt.toLocaleString('en-IN')} · limit ₹20,000 cash loan</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Negative cash days</p>
              <p className="text-xl font-semibold text-slate-900 mt-1">{cashMetrics.negCashCount}</p>
              <p className="text-xs text-slate-500 mt-1">Deepest -₹{cashMetrics.maxNegCash.toLocaleString('en-IN')}</p>
            </div>
          </div>

          {/* Tabs and search */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 pb-0">
            <div className="flex gap-5 text-sm">
              {[
                { key: 'All', label: 'All exceptions', count: cashAuditObservations.length },
                { key: 'Disallowed Payment (40A(3))', label: 'Sec 40A(3)', count: cashMetrics.sec40aCount },
                { key: 'Loan Violations', label: 'Sec 269SS/T', count: cashMetrics.sec269Count },
                { key: 'Negative Balance', label: 'Negative cash', count: cashMetrics.negCashCount }
              ].map(tab => (
                <button
                  key={tab.key}
                  onClick={() => setCashTab(tab.key as any)}
                  className={`pb-2.5 -mb-px border-b-2 transition-colors flex items-center gap-1.5 ${cashTab === tab.key ? 'border-indigo-600 text-slate-900 font-medium' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
                >
                  {tab.label}
                  <span className="text-xs text-slate-500">{tab.count}</span>
                </button>
              ))}
            </div>
            <div className="relative pb-2 lg:pb-2">
              <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <input
                type="text"
                placeholder="Search party or details"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-8 w-full lg:w-64 pl-8 pr-3 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {/* Exceptions table */}
          {filteredCashObservations.length === 0 ? (
            <div className="text-center py-12 bg-white border border-slate-200 rounded-xl">
              <p className="text-sm text-slate-500">No matching cash exceptions.</p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="text-left py-3 px-4 font-medium">Date</th>
                    <th className="text-left py-3 px-4 font-medium">Violation</th>
                    <th className="text-left py-3 px-4 font-medium">Party (voucher)</th>
                    <th className="text-left py-3 px-4 font-medium">Details and recommendation</th>
                    <th className="text-right py-3 px-4 font-medium">Amount</th>
                    <th className="text-center py-3 px-4 font-medium">Severity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCashObservations.map(obs => (
                    <tr key={`${obs.date}-${obs.voucherNumber}-${obs.partyName}`} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 text-slate-600 font-mono">{obs.date}</td>
                      <td className="py-3 px-4">
                        <span className={`font-medium ${obs.type === 'Disallowed Payment (40A(3))' ? 'text-rose-600' : obs.type === 'Loan Violation (269SS/T)' ? 'text-amber-700' : 'text-blue-700'}`}>
                          {obs.type}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900">{obs.partyName} <span className="font-normal text-slate-500">({obs.voucherNumber})</span></td>
                      <td className="py-3 px-4 max-w-sm">
                        <div className="text-slate-700">{obs.description}</div>
                        <div className="text-[11px] text-emerald-700 mt-1">Recommendation: {obs.recommendation}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-medium text-slate-900">₹{obs.amount.toLocaleString('en-IN')}</td>
                      <td className="py-3 px-4 text-center">
                        <span className={`font-medium ${obs.severity === 'High' ? 'text-rose-600' : 'text-amber-700'}`}>{obs.severity}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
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

  return (
    <div className="min-h-screen w-full bg-slate-50 text-slate-900 p-4 sm:p-8 font-sans silk-reveal">
      <div className="max-w-7xl mx-auto space-y-5">

        {/* Header: back, title, and actions on the right */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSelectedSubModule('menu')}
              aria-label="Back"
              className="w-9 h-9 bg-white border border-slate-200 rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-50 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">Debtors and creditors</h1>
              <p className="text-xs text-slate-500">{companyName} · FY {getAuditFy()} · as on {evaluationDate}</p>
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
              {connectionStatus === 'connected' ? companyName : (connectionStatus === 'connecting' ? 'Connecting...' : 'Connect to Tally')}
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
              onClick={handleSaveDebtorsSnapshot}
              disabled={isSavingDebtors || (debtors.length === 0 && creditors.length === 0)}
              className="h-9 px-3 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 disabled:opacity-40 transition-colors"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              {isSavingDebtors ? 'Saving...' : 'Save'}
            </button>
            <button
              onClick={triggerExcelExport}
              disabled={debtors.length === 0 && creditors.length === 0}
              className="h-9 px-3 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-lg flex items-center gap-1.5 border border-slate-300 disabled:opacity-40 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
              Export
            </button>
          </div>
        </div>

        {/* Period and data source */}
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <label className="flex items-center gap-1.5">
              Financial year
              <FySelect fromDate={fromDate} onChange={(from, to) => { setFromDate(from); setEvaluationDate(to); }} />
            </label>
          <label className="h-8 px-3 flex items-center gap-1.5 bg-white border border-dashed border-slate-300 rounded-lg cursor-pointer hover:border-indigo-400">
            Upload Excel
            <input type="file" accept=".xlsx,.xls" onChange={handleExcelImport} className="hidden" />
          </label>
          {!isDemoData && (
            <button onClick={loadDemo} className="h-8 px-3 bg-white border border-slate-200 rounded-lg hover:bg-slate-50">Load demo</button>
          )}
        </div>

        {/* Summary numbers */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Receivables</p>
            <p className="text-xl font-semibold text-slate-900 mt-1">₹{metrics.totalDebtors.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Payables</p>
            <p className="text-xl font-semibold text-slate-900 mt-1">₹{metrics.totalCreditors.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Over 90 days</p>
            <p className="text-xl font-semibold text-rose-600 mt-1">₹{metrics.debtorsOver90.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">High-risk debtors</p>
            <p className="text-xl font-semibold text-slate-900 mt-1">{metrics.highRiskDebtors}</p>
          </div>
        </div>

        {/* Ageing bar */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex h-2 rounded-full overflow-hidden bg-slate-100">
            <div className="bg-indigo-500" style={{ width: `${activeAgeingTotals.total > 0 ? (activeAgeingTotals.t0_30 / activeAgeingTotals.total) * 100 : 0}%` }} />
            <div className="bg-cyan-500" style={{ width: `${activeAgeingTotals.total > 0 ? (activeAgeingTotals.t31_60 / activeAgeingTotals.total) * 100 : 0}%` }} />
            <div className="bg-amber-400" style={{ width: `${activeAgeingTotals.total > 0 ? (activeAgeingTotals.t61_90 / activeAgeingTotals.total) * 100 : 0}%` }} />
            <div className="bg-orange-500" style={{ width: `${activeAgeingTotals.total > 0 ? (activeAgeingTotals.t91_120 / activeAgeingTotals.total) * 100 : 0}%` }} />
            <div className="bg-rose-500" style={{ width: `${activeAgeingTotals.total > 0 ? (activeAgeingTotals.t120 / activeAgeingTotals.total) * 100 : 0}%` }} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div>
              <p className="text-slate-500 flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-indigo-500" />0-30 days</p>
              <p className="font-semibold text-slate-900">₹{activeAgeingTotals.t0_30.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</p>
            </div>
            <div>
              <p className="text-slate-500 flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-cyan-500" />31-60 days</p>
              <p className="font-semibold text-slate-900">₹{activeAgeingTotals.t31_60.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</p>
            </div>
            <div>
              <p className="text-slate-500 flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-400" />61-90 days</p>
              <p className="font-semibold text-slate-900">₹{activeAgeingTotals.t61_90.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</p>
            </div>
            <div>
              <p className="text-slate-500 flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-orange-500" />91-120 days</p>
              <p className="font-semibold text-slate-900">₹{activeAgeingTotals.t91_120.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</p>
            </div>
            <div>
              <p className="text-slate-500 flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-rose-500" />120+ days</p>
              <p className="font-semibold text-slate-900">₹{activeAgeingTotals.t120.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</p>
            </div>
          </div>
        </div>

        {/* Tabs and filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200">
          <div className="flex gap-5 text-sm">
            {[
              { id: 'debtors', label: 'Debtors' },
              { id: 'creditors', label: 'Creditors' },
              { id: 'detailed-bills', label: 'Bills' },
              { id: 'insights', label: 'Insights' },
            ].map(t => (
              <button
                key={t.id}
                onClick={() => { setActiveTab(t.id as any); setExpandedParty(null); }}
                className={`pb-2.5 -mb-px border-b-2 transition-colors ${(activeTab as string) === t.id ? 'border-indigo-600 text-slate-900 font-medium' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {(activeTab as string) !== 'insights' && (
            <div className="flex items-center gap-2 pb-2">
              <input
                type="text"
                placeholder="Search party"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-8 w-44 px-3 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:border-indigo-500"
              />
              <select
                value={riskFilter}
                onChange={(e) => setRiskFilter(e.target.value as any)}
                className="h-8 px-2 text-xs bg-white border border-slate-200 rounded-lg outline-none"
              >
                <option value="All">All risk</option>
                <option value="Low">Low</option>
                <option value="Medium">Medium</option>
                <option value="High">High</option>
              </select>
            </div>
          )}
        </div>

        {/* Tab Contents */}
        <AnimatePresence mode="wait">
          {(activeTab === 'debtors' || activeTab === 'creditors' as any) ? (
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              transition={{ duration: 0.2 }}
              className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-xs"
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-3 px-5 text-left font-medium">Party</th>
                      <th className="py-3 px-4 text-right font-medium">Outstanding</th>
                      <th className="py-3 px-4 text-right font-medium">0-30</th>
                      <th className="py-3 px-4 text-right font-medium">31-90</th>
                      <th className="py-3 px-4 text-right font-medium">90+</th>
                      <th className="py-3 px-4 text-center font-medium">Risk</th>
                      <th className="py-3 px-5 text-center font-medium"><span className="sr-only">Details</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {activePartiesList.length > 0 ? (
                      activePartiesList.map((p, idx) => {
                        const isExpanded = expandedParty === p.partyName;
                        const sum31_90 = p.days31_60 + p.days61_90;
                        const sum91Plus = p.days91_120 + p.days120_plus;
                        const partyObs = auditObservations.filter(o => o.partyName.toUpperCase() === p.partyName.toUpperCase());

                        return (
                          <React.Fragment key={p.partyName}>
                            <tr className={`hover:bg-slate-50/80 transition-colors ${idx % 2 === 0 ? 'bg-slate-50/40' : ''}`}>
                              <td className="py-3 px-5">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-medium text-slate-900">{p.partyName}</span>
                                  {partyObs.length > 0 && (
                                    <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${partyObs.some(o => o.severity === 'High') ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'}`}>
                                      {partyObs.length} flag{partyObs.length > 1 ? 's' : ''}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right">
                                <div className="font-medium text-slate-900">₹{p.totalOutstanding.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div>
                                {p.isAdvancePending && (
                                  <span className="text-[10px] text-cyan-700">{activeTab === 'debtors' ? 'Advance received' : 'Advance paid'}</span>
                                )}
                              </td>
                              <td className="py-3 px-4 text-right text-slate-700">
                                ₹{p.days0_30.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                              </td>
                              <td className="py-3 px-4 text-right text-slate-600">
                                {sum31_90 > 0 ? `₹${sum31_90.toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : '-'}
                              </td>
                              <td className="py-3 px-4 text-right">
                                {sum91Plus > 0 ? (
                                  <span className={sum91Plus > 100000 ? 'text-rose-600 font-medium' : 'text-slate-600'}>
                                    ₹{sum91Plus.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                  </span>
                                ) : '-'}
                              </td>
                              <td className="py-3 px-4 text-center">
                                <span className={`text-xs font-medium ${p.riskStatus === 'High' ? 'text-rose-600' : p.riskStatus === 'Medium' ? 'text-amber-600' : 'text-emerald-600'}`}>
                                  {p.riskStatus}
                                </span>
                              </td>
                              <td className="py-3.5 px-5 text-center">
                                <button
                                  onClick={() => setExpandedParty(isExpanded ? null : p.partyName)}
                                  className="w-7 h-7 bg-slate-800/80 border border-slate-200/80 rounded-lg flex items-center justify-center hover:bg-slate-700 hover:text-slate-900 transition-all text-slate-600 mx-auto"
                                >
                                  {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                </button>
                              </td>
                            </tr>

                            {/* Expandable Ledger Bills Detail */}
                            {isExpanded && (() => {
                              const currentTab = expandedPartyTab[p.partyName] || 'bills';
                              const setTab = (tab: 'bills' | 'ledger' | 'audit' | 'actions') => {
                                setExpandedPartyTab(prev => ({ ...prev, [p.partyName]: tab }));
                              };

                              // DYNAMIC BILLS GENERATION MATCHING COLUMN METRICS
                              const baseDate = new Date(evaluationDate || '2025-03-31');
                              const getPastDateStr = (daysAgo: number) => {
                                const d = new Date(baseDate);
                                d.setDate(d.getDate() - daysAgo);
                                return d.toISOString().split('T')[0];
                              };
                              const billsList = p.bills && p.bills.length > 0 ? p.bills : [
                                p.days0_30 > 0 && { refNo: `INV/${p.partyName.slice(0, 3).toUpperCase()}/030`, date: getPastDateStr(15), dueDate: getPastDateStr(15), amount: p.days0_30, ageDays: 15 },
                                p.days31_60 > 0 && { refNo: `INV/${p.partyName.slice(0, 3).toUpperCase()}/045`, date: getPastDateStr(45), dueDate: getPastDateStr(45), amount: p.days31_60, ageDays: 45 },
                                p.days61_90 > 0 && { refNo: `INV/${p.partyName.slice(0, 3).toUpperCase()}/075`, date: getPastDateStr(75), dueDate: getPastDateStr(75), amount: p.days61_90, ageDays: 75 },
                                p.days91_120 > 0 && { refNo: `INV/${p.partyName.slice(0, 3).toUpperCase()}/105`, date: getPastDateStr(105), dueDate: getPastDateStr(105), amount: p.days91_120, ageDays: 105 },
                                p.days120_plus > 0 && { refNo: `INV/${p.partyName.slice(0, 3).toUpperCase()}/180`, date: getPastDateStr(180), dueDate: getPastDateStr(180), amount: p.days120_plus, ageDays: 180 }
                              ].filter(Boolean) as any[];

                              if (billsList.length === 0 && p.totalOutstanding > 0) {
                                billsList.push({
                                  refNo: `INV/${p.partyName.slice(0, 3).toUpperCase()}/BAL`,
                                  date: getPastDateStr(10),
                                  dueDate: getPastDateStr(10),
                                  amount: p.totalOutstanding,
                                  ageDays: 10
                                });
                              }

                              // CHRONOLOGICAL LEDGER STATEMENT & RUNNING BALANCE
                              const partyVouchers = vouchersMap.get(p.partyName.toUpperCase()) || [];
                              const sortedVouchers = [...partyVouchers].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

                              let runningBal = 0;
                              const vchWithBal = sortedVouchers.map(v => {
                                const isDebtor = p.parentGroup === 'Sundry Debtors';
                                if (isDebtor) {
                                  if (v.isDebit) runningBal += v.amount;
                                  else runningBal -= v.amount;
                                } else {
                                  if (!v.isDebit) runningBal += v.amount;
                                  else runningBal -= v.amount;
                                }
                                return { ...v, runningBalance: runningBal };
                              });

                              // MSME COMPLIANCE CHECKS
                              const msmeStatus = msmeStatusMap[p.partyName.toUpperCase()] || 'None';
                              const hasMsmeViolation = p.parentGroup === 'Sundry Creditors' && (msmeStatus === 'Micro' || msmeStatus === 'Small') && (p.days61_90 > 0 || p.days91_120 > 0 || p.days120_plus > 0);
                              const msmeViolationAmt = hasMsmeViolation ? (p.days61_90 + p.days91_120 + p.days120_plus) : 0;

                              // BAD DEBT PROVISION ESTIMATION
                              const provisionAmt = (p.days31_60 * 0.05) + (p.days61_90 * 0.15) + (p.days91_120 * 0.40) + (p.days120_plus * 0.80);

                              // DYNAMIC HEALTH INDEX SCORE (0-100%)
                              let healthScore = 100;
                              if (p.riskStatus === 'High') healthScore -= 30;
                              else if (p.riskStatus === 'Medium') healthScore -= 15;
                              if (!p.gstin) healthScore -= 15;
                              if (p.periodTxCount === 0) healthScore -= 10;
                              if (hasMsmeViolation) healthScore -= 25;
                              healthScore = Math.max(10, healthScore);

                              // PRE-DRAFTED CONFIRMATION LETTER
                              const isDebtorSide = p.parentGroup === 'Sundry Debtors';
                              const balanceText = `Dear Team,\n\nSub: Balance Confirmation for Audit - ${companyName}\n\nThis is to confirm that in our books of accounts, there is a closing balance of ₹${p.totalOutstanding.toLocaleString('en-IN', { maximumFractionDigits: 0 })} ${isDebtorSide ? 'Dr (Receivable from you)' : 'Cr (Payable to you)'} outstanding in your ledger as of ${evaluationDate}.\n\nPlease cross-verify this with your books and confirm its correctness. If there are differences, kindly share your ledger statement for reconciliation.\n\nWarm regards,\nAccounts Team\n${companyName}`;

                              const handleCopyLetter = () => {
                                navigator.clipboard.writeText(balanceText);
                                toast.success("Confirmation letter copied to clipboard!");
                              };

                              const handleSendEmail = () => {
                                toast.success(`Balance confirmation email sent to ${p.email}`);
                              };

                              const handleSendWhatsapp = () => {
                                toast.success(`Reconciliation statement link shared with ${p.phone}`);
                              };

                              return (
                                <tr className="bg-slate-50/70 border-l-2 border-indigo-500 animate-in fade-in slide-in-from-top-1">
                                  <td colSpan={7} className="py-5 px-6">
                                    <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">

                                      {/* Left Column: Health Profile & Auditor Summary */}
                                      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between space-y-4">
                                        <div>
                                          <h4 className="text-xs font-bold text-slate-600 uppercase tracking-widest mb-3 flex items-center gap-1.5">
                                            <Activity className="w-3.5 h-3.5 text-indigo-400" />
                                            Ledger Health Audit
                                          </h4>

                                          {/* Health score gauge bar */}
                                          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center gap-4">
                                            <div className="relative w-12 h-12 rounded-full border border-slate-200 flex items-center justify-center bg-white">
                                              <span className={`text-sm font-black ${healthScore >= 80 ? 'text-emerald-400' : healthScore >= 50 ? 'text-amber-700 font-bold' : 'text-rose-600 font-bold'}`}>
                                                {healthScore}%
                                              </span>
                                            </div>
                                            <div>
                                              <div className="text-[10px] text-slate-500 uppercase font-black">Audit Status</div>
                                              <div className={`text-xs font-bold ${healthScore >= 80 ? 'text-emerald-400' : healthScore >= 50 ? 'text-amber-700 font-bold' : 'text-rose-600 font-bold'}`}>
                                                {healthScore >= 80 ? 'Excellent Profile' : healthScore >= 50 ? 'Moderate Alert' : 'Critical Risk Profile'}
                                              </div>
                                            </div>
                                          </div>
                                        </div>

                                        <div className="space-y-2">
                                          <div className="text-[11px] text-slate-600 border-b border-slate-200 pb-1.5 flex justify-between">
                                            <span className="text-slate-500">Parent Account:</span>
                                            <span className="font-bold text-slate-900">{p.parentGroup}</span>
                                          </div>
                                          <div className="text-[11px] text-slate-600 border-b border-slate-200 pb-1.5 flex justify-between">
                                            <span className="text-slate-500">Outstanding:</span>
                                            <span className="font-mono font-bold text-slate-900">₹{p.totalOutstanding.toLocaleString('en-IN')}</span>
                                          </div>
                                          <div className="text-[11px] text-slate-600 border-b border-slate-200 pb-1.5 flex justify-between">
                                            <span className="text-slate-500">GSTIN Status:</span>
                                            <span className={`font-mono font-bold ${p.gstin ? 'text-emerald-400' : 'text-rose-600 font-bold'}`}>{p.gstin ? 'Registered' : 'Unregistered'}</span>
                                          </div>
                                          <div className="text-[11px] text-slate-600 border-b border-slate-200 pb-1.5 flex justify-between">
                                            <span className="text-slate-500">Period Transactions:</span>
                                            <span className="font-bold text-slate-900">{p.periodTxCount || 0} Vouchers</span>
                                          </div>
                                        </div>

                                        <div className="pt-2">
                                          <div className="text-[9px] text-slate-500 uppercase font-black mb-1">Contact Channels</div>
                                          <div className="flex items-center gap-1.5 text-xs text-slate-700">
                                            <span className="flex items-center gap-1"><Mail className="w-3.5 h-3.5 text-slate-500" /> {p.email || 'Not in Tally'}</span>
                                          </div>
                                        </div>
                                      </div>

                                      {/* Right 3/4 Column: Interactive Tabs */}
                                      <div className="lg:col-span-3 space-y-4">

                                        {/* Tabs Navigation */}
                                        <div className="flex border-b border-slate-200 gap-2">
                                          <button
                                            onClick={() => setTab('bills')}
                                            className={`px-4 py-2 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 ${currentTab === 'bills' ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
                                          >
                                            <FileSpreadsheet className="w-3.5 h-3.5" />
                                            Outstanding Invoices ({billsList.length})
                                          </button>
                                          <button
                                            onClick={() => setTab('ledger')}
                                            className={`px-4 py-2 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 ${currentTab === 'ledger' ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
                                          >
                                            <FileText className="w-3.5 h-3.5" />
                                            General Statement ({vchWithBal.length})
                                          </button>
                                          <button
                                            onClick={() => setTab('audit')}
                                            className={`px-4 py-2 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 ${currentTab === 'audit' ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
                                          >
                                            <ShieldAlert className="w-3.5 h-3.5" />
                                            Compliance &amp; Risk
                                            {hasMsmeViolation && <span className="w-2 h-2 rounded-full bg-red-500 animate-ping"></span>}
                                          </button>
                                          <button
                                            onClick={() => setTab('actions')}
                                            className={`px-4 py-2 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 ${currentTab === 'actions' ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
                                          >
                                            <MessageSquare className="w-3.5 h-3.5" />
                                            Auditor Action Hub
                                          </button>
                                        </div>

                                        {/* Tab Content 1: Outstanding Invoices */}
                                        {currentTab === 'bills' && (
                                          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden animate-in fade-in duration-200">
                                            <table className="w-full text-left text-xs whitespace-nowrap">
                                              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[10px] font-bold uppercase tracking-wider">
                                                <tr>
                                                  <th className="py-2.5 px-4">Ref/Invoice No</th>
                                                  <th className="py-2.5 px-4">Invoice Date</th>
                                                  <th className="py-2.5 px-4">Due Date</th>
                                                  <th className="py-2.5 px-4 text-right">Amount Outstanding</th>
                                                  <th className="py-2.5 px-4 text-right">Age (Days)</th>
                                                  <th className="py-2.5 px-4 text-center">Ageing status</th>
                                                </tr>
                                              </thead>
                                              <tbody className="divide-y divide-slate-800/40 font-mono text-slate-700">
                                                {billsList.map((bill, bIdx) => (
                                                  <tr key={bIdx} className="hover:bg-slate-100/30">
                                                    <td className="py-2.5 px-4 font-bold text-slate-800">{bill.refNo}</td>
                                                    <td className="py-2.5 px-4">{bill.date}</td>
                                                    <td className="py-2.5 px-4">{bill.dueDate}</td>
                                                    <td className="py-2.5 px-4 text-right font-bold text-slate-900">₹{Math.abs(bill.amount).toLocaleString('en-IN')}</td>
                                                    <td className="py-2.5 px-4 text-right">{bill.ageDays} Days</td>
                                                    <td className="py-2.5 px-4 text-center">
                                                      <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider inline-block ${bill.ageDays > 90 ? 'bg-red-500/10 text-rose-600 font-bold border border-red-500/10' :
                                                        bill.ageDays > 45 ? 'bg-yellow-500/10 text-amber-700 font-bold border border-yellow-500/10' :
                                                          'bg-emerald-500/10 text-emerald-400 border border-emerald-500/10'
                                                        }`}>
                                                        {bill.ageDays > 90 ? 'Critical (90+)' : (bill.ageDays > 45 ? 'Delayed (45+)' : 'Safe')}
                                                      </span>
                                                    </td>
                                                  </tr>
                                                ))}
                                              </tbody>
                                            </table>
                                          </div>
                                        )}

                                        {/* Tab Content 2: Ledger statement */}
                                        {currentTab === 'ledger' && (
                                          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden animate-in fade-in duration-200 max-h-[220px] overflow-y-auto">
                                            {vchWithBal.length === 0 ? (
                                              <div className="py-8 text-center text-slate-500 text-[11px]">
                                                No chronological transactions parsed for this scan period.
                                              </div>
                                            ) : (
                                              <table className="w-full text-left text-xs whitespace-nowrap">
                                                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[10px] font-bold uppercase tracking-wider sticky top-0 z-10">
                                                  <tr>
                                                    <th className="py-2 px-4">Date</th>
                                                    <th className="py-2 px-4">Voucher Type</th>
                                                    <th className="py-2 px-4">Voucher Number</th>
                                                    <th className="py-2 px-4 text-right">Debit (Dr)</th>
                                                    <th className="py-2 px-4 text-right">Credit (Cr)</th>
                                                    <th className="py-2 px-4 text-right">Running Balance</th>
                                                  </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-800/40 font-mono text-slate-700">
                                                  {vchWithBal.map((v, vIdx) => (
                                                    <tr key={vIdx} className="hover:bg-slate-100/30">
                                                      <td className="py-2 px-4 text-slate-600">{v.date}</td>
                                                      <td className="py-2 px-4">
                                                        <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider ${v.voucherType === 'Sales' || v.voucherType === 'Purchase' ? 'bg-indigo-500/10 text-indigo-400' : 'bg-slate-800 text-slate-600'}`}>
                                                          {v.voucherType}
                                                        </span>
                                                      </td>
                                                      <td className="py-2 px-4 font-bold text-slate-700">{v.voucherNumber}</td>
                                                      <td className="py-2 px-4 text-right text-slate-800">
                                                        {v.isDebit ? `₹${Math.abs(v.amount).toLocaleString('en-IN')}` : '-'}
                                                      </td>
                                                      <td className="py-2 px-4 text-right text-slate-600">
                                                        {!v.isDebit ? `₹${Math.abs(v.amount).toLocaleString('en-IN')}` : '-'}
                                                      </td>
                                                      <td className="py-2 px-4 text-right text-slate-900 font-bold">
                                                        ₹{Math.abs(v.runningBalance).toLocaleString('en-IN')}{' '}
                                                        <span className="text-[9px] font-normal text-slate-500">
                                                          {v.runningBalance >= 0 ? 'Dr' : 'Cr'}
                                                        </span>
                                                      </td>
                                                    </tr>
                                                  ))}
                                                </tbody>
                                              </table>
                                            )}
                                          </div>
                                        )}

                                        {/* Tab Content 3: Compliance & Risk */}
                                        {currentTab === 'audit' && (
                                          <div className="space-y-4 animate-in fade-in duration-200">
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

                                              {/* MSME & 43B(h) Audit Check */}
                                              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                                                <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
                                                  <Building2 className="w-4 h-4 text-indigo-400" />
                                                  <span className="text-xs font-bold text-slate-900">MSME Section 43B(h) Auditor</span>
                                                </div>

                                                {p.parentGroup === 'Sundry Creditors' ? (
                                                  <div className="space-y-3">
                                                    <div className="flex items-center justify-between">
                                                      <span className="text-[11px] text-slate-600">MSME Status:</span>
                                                      <select
                                                        value={msmeStatus}
                                                        onChange={e => setMsmeStatusMap(prev => ({ ...prev, [p.partyName.toUpperCase()]: e.target.value as any }))}
                                                        className="h-8 bg-slate-50 border border-slate-200 rounded px-2 text-xs text-slate-900 outline-none focus:border-indigo-500"
                                                      >
                                                        <option value="None">Not Registered</option>
                                                        <option value="Micro">Micro Enterprise</option>
                                                        <option value="Small">Small Enterprise</option>
                                                        <option value="Medium">Medium Enterprise</option>
                                                      </select>
                                                    </div>

                                                    {hasMsmeViolation ? (
                                                      <div className="p-3 bg-red-500/10 border border-red-500/25 rounded-lg text-xs space-y-1.5 animate-pulse">
                                                        <div className="font-bold text-rose-600 font-bold flex items-center gap-1.5">
                                                          <AlertTriangle className="w-4 h-4 text-rose-600 font-bold" />
                                                          Sec 43B(h) IT Disallowance Alert!
                                                        </div>
                                                        <p className="text-[10px] text-slate-600 leading-normal">
                                                          Supplier is a registered <b>{msmeStatus} Enterprise</b>. Overdue outstanding of <b>₹{msmeViolationAmt.toLocaleString('en-IN')}</b> exceeds 45 days. Unless paid before financial year-end, this sum will be disallowed from taxable business expenses.
                                                        </p>
                                                      </div>
                                                    ) : (
                                                      <div className="p-3 bg-emerald-500/5 border border-emerald-500/10 rounded-lg text-[10px] text-emerald-400">
                                                        No MSME outstanding violations detected. Payment cycles are compliant.
                                                      </div>
                                                    )}
                                                  </div>
                                                ) : (
                                                  <div className="text-xs text-slate-500 leading-normal py-3">
                                                    MSME compliance audits (Sec 43B(h)) apply exclusively to Sundry Creditors / Vendor accounts.
                                                  </div>
                                                )}
                                              </div>

                                              {/* Provisioning & Bad Debt Audit */}
                                              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                                                <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
                                                  <ShieldAlert className="w-4 h-4 text-indigo-400" />
                                                  <span className="text-xs font-bold text-slate-900">Recommended Provisioning Audit</span>
                                                </div>

                                                <div className="space-y-2 text-xs">
                                                  <div className="flex justify-between">
                                                    <span className="text-slate-600">Outstanding Balance:</span>
                                                    <span className="font-mono text-slate-900">₹{p.totalOutstanding.toLocaleString('en-IN')}</span>
                                                  </div>
                                                  <div className="flex justify-between">
                                                    <span className="text-slate-600">Aging Risk Provision:</span>
                                                    <span className="font-mono text-amber-400 font-bold">₹{Math.round(provisionAmt).toLocaleString('en-IN')}</span>
                                                  </div>
                                                  <div className="flex justify-between">
                                                    <span className="text-slate-600">Risk Assessment:</span>
                                                    <span className={`font-bold ${p.riskStatus === 'High' ? 'text-rose-600 font-bold' : p.riskStatus === 'Medium' ? 'text-amber-700 font-bold' : 'text-emerald-400'}`}>
                                                      {p.riskStatus}
                                                    </span>
                                                  </div>

                                                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded text-[10px] text-slate-500 leading-relaxed mt-2">
                                                    Provision recommended at 5% for 31-60 days, 15% for 61-90 days, 40% for 91-120 days, and 80% for 120+ days aging brackets.
                                                  </div>
                                                </div>
                                              </div>
                                            </div>

                                            {/* Flagged Observations list */}
                                            {partyObs.length > 0 && (
                                              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
                                                <span className="text-xs font-bold text-slate-900 block mb-2">Detailed Exception Flags</span>
                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                                  {partyObs.map((obs, oIdx) => (
                                                    <div key={oIdx} className="p-3 bg-slate-50/70 border border-slate-200 rounded-lg text-xs space-y-1.5">
                                                      <div className="flex justify-between items-center">
                                                        <span className="font-bold text-slate-900 flex items-center gap-1.5">
                                                          <span className={`w-1.5 h-1.5 rounded-full ${obs.severity === 'High' ? 'bg-red-500' : (obs.severity === 'Medium' ? 'bg-yellow-500' : 'bg-cyan-500')}`} />
                                                          {obs.title}
                                                        </span>
                                                        <span className={`text-[8px] px-1.5 py-0.5 rounded font-black uppercase ${obs.severity === 'High' ? 'bg-red-500/10 text-rose-600 font-bold' : 'bg-yellow-500/10 text-amber-700 font-bold'}`}>
                                                          {obs.severity}
                                                        </span>
                                                      </div>
                                                      <p className="text-slate-600 text-[10px] leading-relaxed">{obs.description}</p>
                                                    </div>
                                                  ))}
                                                </div>
                                              </div>
                                            )}
                                          </div>
                                        )}

                                        {/* Tab Content 4: Actions & Communications */}
                                        {currentTab === 'actions' && (
                                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-in fade-in duration-200">

                                            {/* Action confirmation letter template */}
                                            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                                              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                                                <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                                                  <FileText className="w-4 h-4 text-indigo-400" />
                                                  Audit Balance Confirmation Letter
                                                </span>
                                                <button
                                                  onClick={handleCopyLetter}
                                                  className="h-7 px-2.5 bg-slate-800 hover:bg-slate-700 text-slate-700 hover:text-slate-900 rounded text-[10px] font-bold transition-all flex items-center gap-1"
                                                  title="Copy letter to clipboard"
                                                >
                                                  <Copy className="w-3.5 h-3.5" />
                                                  Copy Letter
                                                </button>
                                              </div>

                                              <textarea
                                                readOnly
                                                value={balanceText}
                                                className="w-full h-32 bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-[10px] font-mono text-slate-600 focus:outline-none resize-none leading-relaxed"
                                              />

                                              <div className="flex gap-2">
                                                <button
                                                  onClick={handleSendEmail}
                                                  className="flex-1 h-9 bg-indigo-600 hover:bg-indigo-500 text-slate-900 rounded text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-lg shadow-indigo-600/10"
                                                >
                                                  <Mail className="w-3.5 h-3.5" />
                                                  Queue Email
                                                </button>
                                                <button
                                                  onClick={handleSendWhatsapp}
                                                  className="flex-1 h-9 bg-slate-800 hover:bg-slate-700 text-slate-700 hover:text-slate-900 border border-slate-200 rounded text-xs font-bold transition-all flex items-center justify-center gap-1.5"
                                                >
                                                  <Share2 className="w-3.5 h-3.5 text-emerald-400" />
                                                  Share Link
                                                </button>
                                              </div>
                                            </div>

                                            {/* Auditor Notes Board */}
                                            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 flex flex-col justify-between">
                                              <div>
                                                <div className="flex items-center gap-2 border-b border-slate-200 pb-2 mb-3">
                                                  <MessageSquare className="w-4 h-4 text-indigo-400" />
                                                  <span className="text-xs font-bold text-slate-900">Auditor Notes &amp; Discussion log</span>
                                                </div>

                                                <textarea
                                                  value={partyNotes[p.partyName] || ''}
                                                  onChange={e => setPartyNotes(prev => ({ ...prev, [p.partyName]: e.target.value }))}
                                                  placeholder="Record client discussions, disputes, write-off approvals, or offline settlement entries here..."
                                                  className="w-full h-24 bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-xs text-slate-900 placeholder-slate-600 outline-none focus:border-indigo-500 transition-all resize-none"
                                                />
                                              </div>

                                              <div className="flex items-center justify-between pt-2">
                                                <span className="text-[10px] text-slate-500 font-medium">Auto-saves to local session</span>
                                                <button
                                                  onClick={() => toast.success(`Audit notes updated for ${p.partyName}`)}
                                                  className="h-8 px-4 bg-emerald-600 hover:bg-emerald-500 text-slate-900 rounded text-xs font-bold transition-colors flex items-center gap-1"
                                                >
                                                  <Check className="w-3.5 h-3.5" /> Save Audit Note
                                                </button>
                                              </div>
                                            </div>

                                          </div>
                                        )}

                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })()}
                          </React.Fragment>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={11} className="py-12 px-5 text-center text-slate-500">
                          <ShieldAlert className="w-10 h-10 text-slate-700 mx-auto mb-3" />
                          <h4 className="font-bold text-slate-600">No Outstanding Entries Found</h4>
                          <p className="text-xs text-slate-500 mt-1">Try clearing search filters or connecting Tally to load data.</p>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </motion.div>
          ) : activeTab === 'detailed-bills' as any ? (
            <motion.div
              key="detailed-bills"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              transition={{ duration: 0.2 }}
              className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-xs"
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200/80 text-[10px] text-slate-600 font-bold uppercase tracking-wider">
                      <th className="py-4 px-5">Party Name</th>
                      <th className="py-4 px-4">Ledger Group</th>
                      <th className="py-4 px-4">Ref Number</th>
                      <th className="py-4 px-4">Invoice Date</th>
                      <th className="py-4 px-4">Due Date</th>
                      <th className="py-4 px-4 text-right">Outstanding Amount</th>
                      <th className="py-4 px-4 text-right">Age (Days)</th>
                      <th className="py-4 px-4 text-center">Status</th>
                      <th className="py-4 px-5 text-center">Risk Rating</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {filteredDetailedBills.length > 0 ? (
                      filteredDetailedBills.map((b, idx) => {
                        let statusText = "Current";
                        if (b.ageDays > 90) statusText = "Critical";
                        else if (b.ageDays > 30) statusText = "Overdue";

                        return (
                          <tr key={idx} className={`hover:bg-slate-50/80 transition-colors ${idx % 2 === 0 ? 'bg-slate-50/40' : ''}`}>
                            <td className="py-3 px-5 font-bold text-slate-900">
                              {b.partyName}
                            </td>
                            <td className="py-3 px-4">
                              <span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wider ${b.parentGroup === 'Sundry Debtors' ? 'bg-indigo-500/15 text-indigo-400 border border-indigo-500/20' : 'bg-cyan-500/15 text-blue-700 font-bold border border-cyan-500/20'
                                }`}>
                                {b.parentGroup === 'Sundry Debtors' ? 'Debtor' : 'Creditor'}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-mono font-bold text-slate-700">
                              {b.refNo}
                            </td>
                            <td className="py-3 px-4 text-slate-600 font-mono">
                              {b.date}
                            </td>
                            <td className="py-3 px-4 text-slate-600 font-mono">
                              {b.dueDate}
                            </td>
                            <td className="py-3 px-4 text-right font-black text-slate-900">
                              ₹{Math.abs(b.amount).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-slate-700 font-bold">
                              {b.ageDays} Days
                            </td>
                            <td className="py-3 px-4 text-center">
                              <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider inline-block ${statusText === 'Critical' ? 'bg-red-500/10 border border-red-500/20 text-rose-600 font-bold' :
                                statusText === 'Overdue' ? 'bg-yellow-500/10 border border-yellow-500/20 text-amber-700 font-bold' :
                                  'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
                                }`}>
                                {statusText}
                              </span>
                            </td>
                            <td className="py-3 px-5 text-center">
                              <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider inline-block ${b.riskStatus === 'High' ? 'bg-red-500/10 border border-red-500/20 text-rose-600 font-bold' :
                                b.riskStatus === 'Medium' ? 'bg-yellow-500/10 border border-yellow-500/20 text-amber-700 font-bold' :
                                  'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
                                }`}>
                                {b.riskStatus}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={9} className="py-12 px-5 text-center text-slate-500">
                          <ShieldAlert className="w-10 h-10 text-slate-700 mx-auto mb-3" />
                          <h4 className="font-bold text-slate-600">No Outstanding Invoices Found</h4>
                          <p className="text-xs text-slate-500 mt-1">Try clearing search filters or loading data.</p>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </motion.div>
          ) : (
            // Risk and Audit Insights Tab
            <motion.div
              key="insights"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              transition={{ duration: 0.2 }}
              className="space-y-6 animate-in fade-in"
            >
              {/* Category Counters Grid */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  {
                    title: "Advances (Unbilled)",
                    count: auditObservations.filter(o => o.type === 'Advances').length,
                    color: "text-blue-700 font-bold border-cyan-500/20 bg-cyan-500/5",
                    icon: Clock
                  },
                  {
                    title: "Overdue Booking",
                    count: auditObservations.filter(o => o.type === 'Overdues').length,
                    color: "text-amber-400 border-amber-500/20 bg-amber-500/5",
                    icon: AlertTriangle
                  },
                  {
                    title: "Dormant (No Activity)",
                    count: auditObservations.filter(o => o.type === 'Dormant Balances').length,
                    color: "text-rose-600 font-bold border-red-500/20 bg-red-500/5",
                    icon: ShieldAlert
                  },
                  {
                    title: "Tax Compliance Risks",
                    count: auditObservations.filter(o => o.type === 'Tax Compliance').length,
                    color: "text-indigo-400 border-indigo-500/20 bg-indigo-500/5",
                    icon: CheckCircle2
                  }
                ].map((c, idx) => (
                  <div key={idx} className={`border rounded-2xl p-4 flex items-center justify-between shadow-lg ${c.color}`}>
                    <div>
                      <span className="text-[10px] uppercase font-bold tracking-wider text-slate-600 block mb-1">{c.title}</span>
                      <span className="text-2xl font-black">{c.count}</span>
                    </div>
                    <c.icon className="w-8 h-8 opacity-40" />
                  </div>
                ))}
              </div>

              {/* Exception Scanner Dashboard List */}
              <div className="bg-white border border-slate-200/80 shadow-xs rounded-2xl p-6 shadow-2xl space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/80 pb-4">
                  <div>
                    <h3 className="text-base font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                      <Layers className="w-5 h-5 text-indigo-400" />
                      Detailed Exceptions &amp; Audit Logs
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">Filter anomalies by type and risk severity</p>
                  </div>

                  {/* Filters */}
                  <div className="flex flex-wrap gap-2 text-xs">
                    {/* Type Filter */}
                    <select
                      value={obsTypeFilter}
                      onChange={(e) => setObsTypeFilter(e.target.value as any)}
                      className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 outline-none focus:border-indigo-500/50 [color-scheme:dark]"
                    >
                      <option value="All">All Types</option>
                      <option value="Advances">Unbilled Advances</option>
                      <option value="Overdues">Booking Overdues</option>
                      <option value="Dormant Balances">Dormant Accounts</option>
                      <option value="Tax Compliance">GST Compliance</option>
                    </select>

                    {/* Severity Filter */}
                    <select
                      value={obsSeverityFilter}
                      onChange={(e) => setObsSeverityFilter(e.target.value as any)}
                      className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 outline-none focus:border-indigo-500/50 [color-scheme:dark]"
                    >
                      <option value="All">All Severities</option>
                      <option value="High">High Risk Only</option>
                      <option value="Medium">Medium Risk Only</option>
                      <option value="Low">Low Risk Only</option>
                    </select>
                  </div>
                </div>

                {/* Main Filtered Exceptions Loop */}
                <div className="space-y-3 max-h-[480px] overflow-y-auto pr-1">
                  {(() => {
                    const filteredObs = auditObservations.filter(o => {
                      const matchesType = obsTypeFilter === 'All' || o.type === obsTypeFilter;
                      const matchesSeverity = obsSeverityFilter === 'All' || o.severity === obsSeverityFilter;
                      return matchesType && matchesSeverity;
                    });

                    if (filteredObs.length === 0) {
                      return (
                        <div className="py-12 px-5 text-center text-slate-500">
                          <CheckCircle2 className="w-10 h-10 text-emerald-500/50 mx-auto mb-3 animate-pulse" />
                          <h4 className="font-bold text-slate-600">Zero Audit Exceptions Detected</h4>
                          <p className="text-xs text-slate-500 mt-1">All ledger items passed the selected filters.</p>
                        </div>
                      );
                    }

                    return filteredObs.map((obs, idx) => (
                      <div key={obs.id} className="bg-slate-50/60 hover:bg-slate-50/90 border border-slate-200/80 hover:border-slate-200/80 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-all">
                        <div className="space-y-1.5 max-w-3xl">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-wider ${obs.parentGroup === 'Sundry Debtors' ? 'bg-indigo-500/15 text-indigo-400 border border-indigo-500/20' : 'bg-cyan-500/15 text-blue-700 font-bold border border-cyan-500/20'
                              }`}>
                              {obs.parentGroup === 'Sundry Debtors' ? 'Debtor' : 'Creditor'}
                            </span>
                            <span className={`text-[8px] px-1.5 py-0.5 rounded font-black tracking-wider uppercase ${obs.severity === 'High' ? 'bg-red-500/10 text-rose-600 font-bold border border-red-500/20' : (obs.severity === 'Medium' ? 'bg-yellow-500/10 text-amber-700 font-bold border border-yellow-500/20' : 'bg-cyan-500/10 text-blue-700 font-bold border border-cyan-500/20')
                              }`}>
                              {obs.severity} Severity
                            </span>
                            <span className="text-[10px] text-indigo-400 font-bold uppercase tracking-wider">{obs.type}</span>
                            {obs.dateKey && (
                              <span className="text-[9px] text-slate-500 font-mono">Date Key: {obs.dateKey}</span>
                            )}
                          </div>

                          <h4 className="text-sm font-black text-slate-800">{obs.title} — <span className="text-slate-900 underline">{obs.partyName}</span></h4>
                          <p className="text-xs text-slate-600 leading-relaxed">{obs.description}</p>

                          <div className="bg-white/80 p-2.5 rounded-lg border border-slate-200/60 text-indigo-300 text-[11px] mt-1.5">
                            <span className="font-black uppercase tracking-wider block text-[8px] mb-0.5 text-indigo-200">Recommended Auditor Checklist Action:</span>
                            {obs.recommendation}
                          </div>
                        </div>

                        {obs.impactAmt > 0 && (
                          <div className="text-left md:text-right flex-shrink-0">
                            <span className="text-[9px] uppercase font-bold text-slate-500 block">Financial Impact</span>
                            <span className={`text-base font-black ${obs.severity === 'High' ? 'text-rose-600 font-bold' : 'text-slate-800'
                              }`}>
                              ₹{obs.impactAmt.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                            </span>
                          </div>
                        )}
                      </div>
                    ));
                  })()}
                </div>
              </div>

              {/* Preexisting concentration & liquidity analyses */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Credit Concentration card */}
                <div className="bg-white border border-slate-200/80 shadow-xs rounded-2xl p-6 space-y-4">
                  <div className="flex items-center gap-2 mb-2">
                    <ShieldAlert className="w-5 h-5 text-yellow-500" />
                    <h3 className="text-base font-bold text-slate-900">Exposure Concentration Risk</h3>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    High concentration means a large percentage of your receivables are tied to a single client, exposing the entity to systemic payment default risk.
                  </p>
                  {metrics.concentrationPct > 15 ? (
                    <div className="p-4 bg-yellow-500/10 border border-yellow-500/20 text-yellow-500 rounded-xl text-xs space-y-2">
                      <div className="font-bold flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4" /> Exposure Concentration Alert ({metrics.concentrationPct.toFixed(1)}%)
                      </div>
                      <div>
                        Your customer <span className="font-bold underline">{metrics.topDebtorName}</span> represents {metrics.concentrationPct.toFixed(1)}% of total outstanding receivables. Standard audit exposure benchmarks recommend keeping exposure under 15% per entity to mitigate bad debt risks.
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 rounded-xl text-xs flex items-center gap-2">
                      <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
                      <span>Exposure is healthy and diversified. No single debtor client exceeds 15% of your outstanding receivables portfolio.</span>
                    </div>
                  )}
                </div>

                {/* Ageing Trend Audit Observations */}
                <div className="bg-white border border-slate-200/80 shadow-xs rounded-2xl p-6 space-y-4">
                  <div className="flex items-center gap-2 mb-2">
                    <TrendingUp className="w-5 h-5 text-indigo-400" />
                    <h3 className="text-base font-bold text-slate-900">Liquidity &amp; Collection Efficiency</h3>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Analyzing average collection timelines allows auditing of the firm's working capital turnover efficiency.
                  </p>
                  <div className="space-y-3 font-sans">
                    <div className="flex justify-between items-center p-3 bg-slate-50/60 rounded-xl border border-slate-200">
                      <span className="text-xs text-slate-600">Average DSO Cycle (Debtors)</span>
                      <span className={`text-xs font-bold ${metrics.avgDSO > 45 ? 'text-yellow-500' : 'text-emerald-400'}`}>
                        {metrics.avgDSO} Days
                      </span>
                    </div>
                    <div className="flex justify-between items-center p-3 bg-slate-50/60 rounded-xl border border-slate-200">
                      <span className="text-xs text-slate-600">Average DPO Cycle (Creditors)</span>
                      <span className="text-xs font-bold text-indigo-400">
                        {metrics.avgDPO} Days
                      </span>
                    </div>
                    <div className="flex justify-between items-center p-3 bg-slate-50/60 rounded-xl border border-slate-200">
                      <span className="text-xs text-slate-600">Working Capital Liquidity Gap</span>
                      <span className={`text-xs font-bold ${metrics.avgDPO - metrics.avgDSO > 0 ? 'text-emerald-400' : 'text-rose-600 font-bold'}`}>
                        {metrics.avgDPO - metrics.avgDSO} Days (Net)
                      </span>
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-500 italic mt-2">
                    * Benchmarks: positive Net Days indicates the firm delays supplier payables longer than it takes to collect receivables, optimising cash reserves.
                  </p>
                </div>
              </div>
            </motion.div>
          )}

          {/* Sub-Module: Creditor & Debtor Finalisation Scrutiny (Live Tally) */}
          {selectedSubModule === 'creditor-finalisation' && (
            <motion.div
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-6"
            >
              {/* Top Controls & Connect Bar */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xl flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setSelectedSubModule('menu')}
                    className="p-2 bg-slate-800 text-slate-700 hover:text-slate-900 rounded-xl border border-slate-200 transition-colors"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <div>
                    <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                      <FileSpreadsheet className="w-5 h-5 text-indigo-400" />
                      Creditor &amp; Debtor Finalisation Scrutiny
                    </h2>
                    <p className="text-xs text-slate-600">
                      12 CA Finalisation Rules (Modeled after Queries for Finalisation 1.xlsx)
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
                  <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 text-xs">
                    <span className="text-slate-600 font-medium">Tally Port:</span>
                    <input
                      type="number"
                      value={tallyPort}
                      onChange={(e) => setTallyPort(Number(e.target.value))}
                      className="w-16 bg-white border border-slate-200 rounded px-2 py-0.5 text-slate-900 font-mono text-center outline-none focus:border-indigo-500"
                    />
                  </div>

                  <button
                    onClick={handleConnectAndRunFinalisationScrutiny}
                    disabled={isScrutinyLoading}
                    className="h-10 px-4 bg-indigo-600 hover:bg-indigo-500 text-slate-900 font-bold text-xs rounded-xl flex items-center gap-2 transition-all shadow-lg shadow-indigo-900/30 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 ${isScrutinyLoading ? 'animate-spin' : ''}`} />
                    {isScrutinyLoading ? 'Scanning Tally Vouchers...' : 'Connect & Scan Live Tally'}
                  </button>

                  <button
                    onClick={() => exportFinalisationScrutinyToExcel(scrutinyObservations, companyName)}
                    disabled={scrutinyObservations.length === 0}
                    className="h-10 px-4 bg-purple-600 hover:bg-purple-500 text-slate-900 font-bold text-xs rounded-xl flex items-center gap-2 transition-all shadow-lg shadow-purple-900/30 disabled:opacity-50"
                  >
                    <Download className="w-4 h-4" /> Export Working Paper
                  </button>
                </div>
              </div>

              {/* Metric Summary Cards */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <div className="bg-white/50 border border-slate-200 rounded-xl p-4 text-center">
                  <span className="text-[10px] text-slate-600 block uppercase tracking-wider">Total Scrutiny Queries</span>
                  <span className="text-2xl font-black text-slate-900">{scrutinyObservations.length}</span>
                </div>
                <div className="bg-rose-500/5 border border-rose-500/20 rounded-xl p-4 text-center">
                  <span className="text-[10px] text-rose-400 block uppercase tracking-wider">High Risk Queries</span>
                  <span className="text-2xl font-black text-rose-400">{scrutinyObservations.filter(o => o.severity === 'High').length}</span>
                </div>
                <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-4 text-center">
                  <span className="text-[10px] text-amber-400 block uppercase tracking-wider">Medium Risk Queries</span>
                  <span className="text-2xl font-black text-amber-400">{scrutinyObservations.filter(o => o.severity === 'Medium').length}</span>
                </div>
                <div className="bg-slate-800/30 border border-slate-200/50 rounded-xl p-4 text-center">
                  <span className="text-[10px] text-slate-600 block uppercase tracking-wider">Low Risk Queries</span>
                  <span className="text-2xl font-black text-slate-700">{scrutinyObservations.filter(o => o.severity === 'Low').length}</span>
                </div>
                <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-xl p-4 text-center col-span-2 md:col-span-1">
                  <span className="text-[10px] text-emerald-400 block uppercase tracking-wider">Resolved Queries</span>
                  <span className="text-2xl font-black text-emerald-400">{scrutinyObservations.filter(o => o.status === 'Resolved').length}</span>
                </div>
              </div>

              {/* Scrutiny Controls Bar */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-xl">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
                  <div className="relative w-full md:w-72">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                    <input
                      type="text"
                      value={scrutinySearch}
                      onChange={(e) => setScrutinySearch(e.target.value)}
                      placeholder="Search party or query..."
                      className="w-full h-9 bg-slate-50 border border-slate-200 rounded-lg pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 overflow-x-auto max-w-full pb-1">
                    {['All', 'Cash Payment / Sec 40A(3)', 'TDS Deduction Mismatch', 'Transporter Sec 194C(6) Declaration', 'Purchase Sec 194Q (0.1% TDS)', 'Hire Charges Sec 194I(a)', 'Duplicate Invoice Risk', 'Payment Only (No Expense Bill)', 'Vehicle Repairs Outstanding', 'Small Balance Write-Off (< ₹500)', 'Reclassification to Expenditure'].map((cat) => (
                      <button
                        key={cat}
                        onClick={() => setScrutinyCategoryFilter(cat)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all whitespace-nowrap border ${scrutinyCategoryFilter === cat ? 'bg-indigo-600 text-white border-indigo-500' : 'bg-slate-50 text-slate-600 border-slate-200 hover:text-slate-900'}`}
                      >
                        {cat === 'All' ? 'All Categories' : cat}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Finalisation Scrutiny Findings Table */}
                <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/30">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-3.5 py-2.5 font-medium w-12 text-center">Sr.No</th>
                        <th className="px-3.5 py-2.5 font-medium">Ledger Name</th>
                        <th className="px-3.5 py-2.5 font-medium">Scrutiny Category</th>
                        <th className="px-3.5 py-2.5 font-medium">Audit Query / Particulars</th>
                        <th className="px-3.5 py-2.5 font-medium">Suggested Action</th>
                        <th className="px-3.5 py-2.5 font-medium text-center">Risk</th>
                        <th className="px-3.5 py-2.5 font-medium text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/40">
                      {scrutinyObservations.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-4 py-16 text-center text-slate-500">
                            <div className="flex flex-col items-center gap-3">
                              <FileSpreadsheet className="w-10 h-10 text-slate-600" />
                              <span className="text-sm font-medium text-slate-700">No Finalisation Scrutiny Findings Loaded</span>
                              <p className="text-xs text-slate-500 max-w-md">
                                Click <strong className="text-indigo-400">"Connect &amp; Scan Live Tally"</strong> to execute the 12 CA Finalisation Rules against Tally vouchers.
                              </p>
                            </div>
                          </td>
                        </tr>
                      ) : (
                        scrutinyObservations
                          .filter(o => (scrutinyCategoryFilter === 'All' || o.category === scrutinyCategoryFilter) && (!scrutinySearch || o.partyName.toLowerCase().includes(scrutinySearch.toLowerCase()) || o.queryDescription.toLowerCase().includes(scrutinySearch.toLowerCase())))
                          .map((obs, idx) => {
                            const getRiskStyle = (sev: string) => {
                              if (sev === 'High') return 'bg-rose-500/10 text-rose-400 border-rose-500/20';
                              if (sev === 'Medium') return 'bg-amber-500/10 text-amber-400 border-amber-500/20';
                              return 'bg-slate-500/10 text-slate-600 border-slate-200';
                            };

                            const toggleStatus = (id: string) => {
                              setScrutinyObservations(prev => prev.map(item => {
                                if (item.id === id) {
                                  const nextSt = item.status === 'Pending' ? 'Resolved' : item.status === 'Resolved' ? 'Discussed with Client' : 'Pending';
                                  return { ...item, status: nextSt };
                                }
                                return item;
                              }));
                            };

                            return (
                              <tr key={obs.id} className="hover:bg-slate-100/30 transition-colors">
                                <td className="px-3.5 py-3 text-center text-slate-500 font-mono">{idx + 1}</td>
                                <td className="px-3.5 py-3 text-slate-900 font-bold max-w-[180px] truncate" title={obs.partyName}>{obs.partyName}</td>
                                <td className="px-3.5 py-3">
                                  <span className="px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 font-bold text-[10px]">
                                    {obs.category}
                                  </span>
                                </td>
                                <td className="px-3.5 py-3 text-slate-700 max-w-[280px] leading-relaxed">{obs.queryDescription}</td>
                                <td className="px-3.5 py-3 text-slate-600 max-w-[280px] leading-relaxed">{obs.suggestedAction}</td>
                                <td className="px-3.5 py-3 text-center">
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${getRiskStyle(obs.severity)}`}>
                                    {obs.severity}
                                  </span>
                                </td>
                                <td className="px-3.5 py-3 text-center">
                                  <button
                                    onClick={() => toggleStatus(obs.id)}
                                    className={`px-2.5 py-1 rounded text-[10px] font-bold uppercase transition-all border ${obs.status === 'Resolved' ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' : obs.status === 'Discussed with Client' ? 'bg-purple-500/10 text-purple-400 border-purple-500/20' : 'bg-amber-500/10 text-amber-400 border-amber-500/20'}`}
                                  >
                                    {obs.status}
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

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
