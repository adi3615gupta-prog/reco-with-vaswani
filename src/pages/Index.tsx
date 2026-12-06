import { useState, useCallback, useEffect, lazy, Suspense } from 'react';
import { motion } from 'framer-motion';
import { cardReveal } from '@/components/ui/blur-fade';
import {
  ShieldCheck, ArrowRight, ArrowLeft, Plus, Sparkles, Building2,
  FileSpreadsheet, RotateCcw, CloudDownload, Settings, Cloud, History,
  Users, Database, FileCode2, Send, ImageIcon,
  Lock, Key, Laptop, Activity, Server, AlertCircle, LogOut,
  ChevronRight, CalendarClock, ShieldAlert, GitCompare,
  Star, MessageSquare, X, Phone, Mail, MapPin, CheckCircle2, AlertTriangle, Lightbulb, Zap, Search,
  BookOpen, Landmark, ArrowRightLeft, Calculator, Table, DownloadCloud, ArrowUpRight,
  FileText, ClipboardCheck, Receipt, Layers
} from 'lucide-react';
import { toast } from 'sonner';
import confetti from 'canvas-confetti';
import { FileUploadZone } from '@/components/FileUploadZone';
import { Progress } from '@/components/ui/progress';
import { CommandHub } from '@/components/ui/command-hub';
import { ColumnMapper, isMappingComplete } from '@/components/ColumnMapper';
import { ResultsCategoryTabs } from '@/components/ResultsCategoryTabs';
import { SummaryCards } from '@/components/SummaryCards';
import { MonthlyBreakdown } from '@/components/MonthlyBreakdown';
import { PartyWiseReport } from '@/components/PartyWiseReport';
import { ModeSelector } from '@/components/ModeSelector';
import { ModeSwitcher } from '@/components/ModeSwitcher';
import { ThemeToggle } from '@/components/ThemeToggle';
import { parseGSTR3BFile, type GSTR3BDataBlock } from '@/lib/gstr3bParser';
import { TERMS, getTerms, normalizeMode, type ReconciliationMode } from '@/lib/mode';
import { splitPortalWorkbook, GSTR2B_INPUT_SHEET_ROLES } from '@/lib/workbookSplit';
import { noteSign, applyNoteSign } from '@/lib/debitNoteSign';
import {
  parseFile, detectColumnMapping, mapToRecords,
  type ColumnMapping, type DebitNoteRecord,
  exportMonthlyComparison, exportMonthlyDiffSheets, exportPartyWise, type MonthlyComparisonRow
} from '@/lib/fileParser';
import { parseFileAsync, reconcileAsync } from '@/lib/asyncWorkerService';
import { reconcile, getSummary, detectGstinIssues, type ReconciliationResult, type ReconciliationSummary, type GstinIssue } from '@/lib/reconciliation';
import { aggregateByParty } from '@/lib/partyWise';
import { cn } from '@/lib/utils';
import { safeApiFetch, getSessionUserFromToken } from '@/lib/api';
import { GSTVerification } from '@/components/GSTVerification';
import { executeOutputReconciliation } from '@/lib/outputReconciliationService';
import { reconcileDebitNotes, exportDebitNoteReconciliation } from '@/lib/debitNoteEngine';
import { removeDebitNoteDuplicatesFromPr } from '@/lib/debitNoteDedupe';
import { buildBooksRows, type DuplicateRemoval } from '@/lib/bookDuplicates';
import { idbSet, idbGet, idbRemove } from '@/lib/idbStorage';

// Import compliance suites
import Splash from './Splash';
import { AppShell, type AppRoute } from '@/components/AppShell';
import { hasUnsavedChanges, requestLeave } from '@/lib/unsavedChanges';

// Code-split compliance suites (loaded on-demand as async chunks)
const ClientDashboard = lazy(() => import('./ClientDashboard'));
const Consolidation = lazy(() => import('./Consolidation'));
const TallyConverter = lazy(() => import('./TallyConverter'));
const TallyDirectImport = lazy(() => import('./TallyDirectImport'));
const TallyLedgerImport = lazy(() => import('./TallyLedgerImport'));
const ReturnsDashboard = lazy(() => import('./ReturnsDashboard'));
const LandingPage = lazy(() => import('./LandingPage'));
const GSTR2BTracker = lazy(() => import('./GSTR2BTracker'));
const FinancialStatements = lazy(() => import('./FinancialStatements'));
const Reconciliation = lazy(() => import('./Reconciliation'));
const TdsReconciliation = lazy(() => import('./TdsReconciliation'));
const GstinScan = lazy(() => import('./GstinScan'));
const CmaReport = lazy(() => import('./CmaReport'));
const DepreciationModule = lazy(() => import('./DepreciationModule'));
const AuditModule = lazy(() => import('./AuditModule'));
const UserGuideCenter = lazy(() => import('@/components/UserGuideCenter'));
const IncomeTaxDashboard = lazy(() => import('./IncomeTaxDashboard'));
const GstNoticesDashboard = lazy(() => import('./GstNoticesDashboard'));
import { NoticesHub, IncomeTaxNoticesComingSoon } from '@/components/NoticesHub';
const TallyXmlSuite = lazy(() => import('./TallyXmlSuite'));
const TaxAuditClause44 = lazy(() => import('./TaxAuditClause44'));
const VoucherReclassifier = lazy(() => import('./VoucherReclassifier'));
const BankCmaAppraisal = lazy(() => import('./BankCmaAppraisal'));
const MonthlyAuditSuite = lazy(() => import('./MonthlyAuditSuite'));
import { GDriveConnectModal } from '@/components/GDriveConnectModal';
import { RecoHistoryModal } from '@/components/RecoHistoryModal';

// CSS theme styles passed down for splash screen and visual presentations
const themeStyles = `
  @import url('https://fonts.googleapis.com/css2?family=Dancing+Script:wght@700&family=Inter:wght@400;600;800;900&display=swap');
  
  .particle {
    position: absolute;
    bottom: -10px;
    background: rgba(255, 255, 255, 0.4);
    border-radius: 50%;
    animation: float-up infinite linear;
  }
  @keyframes float-up {
    0% { transform: translateY(0) scale(1); opacity: 0; }
    10% { opacity: 0.4; }
    90% { opacity: 0.4; }
    100% { transform: translateY(-105vh) scale(0.4); opacity: 0; }
  }
  .global-bg {
    background: #F8FAFC;
  }
  .glass-card-np {
    background: #FFFFFF;
    border: 1px solid #E2E8F0;
    border-radius: 1.5rem;
    box-shadow: 0 1px 3px 0 rgba(0, 0, 0, 0.05), 0 1px 2px -1px rgba(0, 0, 0, 0.05);
    transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
  }
  .glass-card-np:hover {
    border-color: var(--card-hover-border);
    box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.07), 0 8px 10px -6px rgba(0, 0, 0, 0.04);
    transform: translateY(-4px);
  }
  .neon-amber { --card-hover-border: #F59E0B; --card-glow: rgba(245, 158, 11, 0.12); }
  .neon-blue { --card-hover-border: #2563EB; --card-glow: rgba(37, 99, 235, 0.12); }
  .neon-emerald { --card-hover-border: #059669; --card-glow: rgba(5, 150, 105, 0.12); }
  .neon-pink { --card-hover-border: #DB2777; --card-glow: rgba(219, 39, 119, 0.12); }
  .neon-purple { --card-hover-border: #7C3AED; --card-glow: rgba(124, 58, 237, 0.12); }
  .neon-yellow { --card-hover-border: #D97706; --card-glow: rgba(217, 119, 6, 0.12); }
  .neon-indigo { --card-hover-border: #4F46E5; --card-glow: rgba(79, 70, 229, 0.12); }
`;

// Safe storage utilities wrapped in try-catch to prevent Electron security violations
const safeGetItem = (key: string, isLocal = false) => {
  try {
    const storage = isLocal ? window.localStorage : window.sessionStorage;
    return storage.getItem(key);
  } catch (e) {
    console.warn(`Storage access denied for key "${key}":`, e);
    return null;
  }
};

const safeSetItem = (key: string, value: string, isLocal = false) => {
  try {
    const storage = isLocal ? window.localStorage : window.sessionStorage;
    storage.setItem(key, value);
  } catch (e) {
    console.warn(`Storage write failed for key "${key}":`, e);
  }
};

const safeRemoveItem = (key: string, isLocal = false) => {
  try {
    const storage = isLocal ? window.localStorage : window.sessionStorage;
    storage.removeItem(key);
  } catch (e) {
    console.warn(`Storage deletion failed for key "${key}":`, e);
  }
};

const getApiHost = () => {
  try {
    const mode = localStorage.getItem('np_app_mode');
    if (mode === 'server') return 'localhost';
  } catch (e) { }
  return safeGetItem('np_server_ip', true) || window.location.hostname || '127.0.0.1';
};

type Step = 'upload' | 'map' | 'review' | 'results';

const hubContainerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: {
      staggerChildren: 0.045,
      delayChildren: 0.03
    }
  }
};

const hubCardVariants = {
  hidden: { opacity: 0, y: 18, scale: 0.98 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      type: "spring" as const,
      stiffness: 280,
      damping: 24,
      mass: 0.8
    }
  }
};

export default function Index() {
  // --- 1. ENTRY HOMEPAGE VISITATION STATE ---
  const [visitedLanding, setVisitedLanding] = useState<boolean>(() => {
    return safeGetItem('np_visited_landing') === 'true';
  });

  // --- 2. DEVICE & LICENSE ACTIVATION LAYOUT STATES ---
  const [deviceId, setDeviceId] = useState<string>(() => {
    let dId = safeGetItem('np_device_id', true);
    if (!dId) {
      dId = 'dev_' + Math.random().toString(36).substring(2, 10) + Math.random().toString(36).substring(2, 10);
      safeSetItem('np_device_id', dId, true);
    }
    return dId;
  });

  const [isActivated, setIsActivated] = useState<boolean>(() => {
    return safeGetItem('np_is_activated', true) === 'true';
  });

  const [serialKey, setSerialKey] = useState<string>(() => {
    return safeGetItem('np_serial_key', true) || '';
  });

  const [activationInput, setActivationInput] = useState('');

  // --- 3. AUTHENTICATION & LOCK LAYOUT STATES ---
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    return safeGetItem('np_auth') === 'true' || safeGetItem('np_auth', true) === 'true';
  });

  const [isAdmin, setIsAdmin] = useState<boolean>(() => {
    return String(getSessionUserFromToken()?.role || '').toLowerCase() === 'admin';
  });

  const [loginUser, setLoginUser] = useState<string>(() => {
    return safeGetItem('np_user') || safeGetItem('np_user', true) || '';
  });

  const [userName, setUserName] = useState<string>(() => {
    return safeGetItem('np_user_name') || safeGetItem('np_user_name', true) || '';
  });

  const [userDesignation, setUserDesignation] = useState<string>(() => {
    return safeGetItem('np_user_designation') || safeGetItem('np_user_designation', true) || '';
  });

  const [userDepartment, setUserDepartment] = useState<string>(() => {
    return safeGetItem('np_user_department') || safeGetItem('np_user_department', true) || '';
  });

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isServerOffline, setIsServerOffline] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  // --- ADMIN FIRST-RUN SETUP STATES (Bypassed: Managed via Firebase) ---

  // --- 4. DASHBOARD ROUTER & SPLASH SCREEN LAYOUT STATES ---
  const [showSplash, setShowSplash] = useState<boolean>(() => {
    return localStorage.getItem('np_splash_shown') !== 'true';
  });
  const [showFeedback, setShowFeedback] = useState(false);
  const [showUserGuide, setShowUserGuide] = useState(false);
  const [guideActiveModule, setGuideActiveModule] = useState<string>('intro');
  const [isGDriveConnectOpen, setIsGDriveConnectOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

  const [appRoute, setAppRouteRaw] = useState<AppRoute>(() => {
    return (safeGetItem('np_app_route') as any) || 'hub';
  });

  // Every suite/module switch goes through here, so unsaved work is checked first.
  // afterLeave runs only when the switch actually happens (not on "Stay").
  const setAppRoute = (route: AppRoute, afterLeave?: () => void) => {
    if (!hasUnsavedChanges()) {
      setAppRouteRaw(route);
      afterLeave?.();
      return;
    }
    void requestLeave().then((decision) => {
      if (decision !== 'proceed') return;
      setAppRouteRaw(route);
      afterLeave?.();
    });
  };

  const [activeCategoryCard, setActiveCategoryCard] = useState<'returns' | 'wip' | 'reco' | 'collector' | 'audit' | 'tax' | null>(null);
  // Sidebar suite clicks open the same card page as the hub, not the module directly
  const [pendingDrill, setPendingDrill] = useState<'returns' | 'wip' | 'reco' | 'collector' | 'tax' | null>(null);
  // Hub opens the overview by default, or the card page a sidebar click asked for
  useEffect(() => {
    if (appRoute === 'hub') { setActiveCategoryCard(pendingDrill); setPendingDrill(null); }
  }, [appRoute]);
  const SIDEBAR_HUB_DRILL: Record<string, 'returns' | 'wip' | 'reco' | 'collector' | 'tax'> = {
    reco: 'reco',
    'tally-direct': 'collector',
    returns: 'returns',
    'income-tax': 'tax',
    dashboard: 'wip',
  };
  const navigateFromSidebar = (route: AppRoute) => {
    // Hub button while already on the hub: the route does not change, so close any open card here
    if (route === 'hub' && appRoute === 'hub') { setActiveCategoryCard(null); return; }
    const drill = SIDEBAR_HUB_DRILL[route as string];
    if (drill) {
      // Already on the hub: the route will not change, so open the card now
      if (appRoute === 'hub') setActiveCategoryCard(drill);
      else setAppRoute('hub', () => setPendingDrill(drill));
    }
    else setAppRoute(route);
  };
  const [returnsInitialTab, setReturnsInitialTab] = useState<'working3b' | 'matrix' | 'ims2b' | 'gstr2b_downloader' | 'gstr3b_downloader' | 'gstr1_working' | 'gstr1_downloader' | 'returns_tracking'>('working3b');
  // Sidebar tab switches inside Returns go through the same unsaved-changes guard as route changes
  const setReturnsTabGuarded = (tab: typeof returnsInitialTab) => {
    if (tab === returnsInitialTab || !hasUnsavedChanges()) {
      setReturnsInitialTab(tab);
      return;
    }
    void requestLeave().then((decision) => {
      if (decision === 'proceed') setReturnsInitialTab(tab);
    });
  };
  const [returnsTargetClient, setReturnsTargetClient] = useState<{
    gstin?: string;
    clientName?: string;
    fy?: string;
    month?: string;
    action?: string;
  } | null>(null);

  const [showAdmin, setShowAdmin] = useState(false);
  const [networkDiagnostics, setNetworkDiagnostics] = useState({ latency: 0, status: 'Online' });
  const [serverIpInput, setServerIpInput] = useState(() => getApiHost());
  const [showIpConfig, setShowIpConfig] = useState(false);

  // Dynamic compliance pending stats for Hub Executive Strip
  const [complianceCounts, setComplianceCounts] = useState<{
    totalClients: number;
    r1Pending: number;
    gstr3bPending: number;
    monthlyAuditPending: number;
  }>({
    totalClients: 482,
    r1Pending: 451,
    gstr3bPending: 449,
    monthlyAuditPending: 1
  });

  useEffect(() => {
    let isMounted = true;
    const fetchCounts = async () => {
      try {
        const res = await safeApiFetch('/api/returns/compliance-summary');
        if (res.ok) {
          const data = await res.json();
          if (isMounted && data && data.success) {
            setComplianceCounts({
              totalClients: data.totalClients ?? 482,
              r1Pending: data.r1Pending ?? 451,
              gstr3bPending: data.gstr3bPending ?? 449,
              monthlyAuditPending: data.monthlyAuditPending ?? 1
            });
          }
        }
      } catch {
        // Gracefully fallback to initialized local database statistics
      }
    };
    fetchCounts();
    const interval = setInterval(fetchCounts, 30000); // 30s live poll
    return () => { isMounted = false; clearInterval(interval); };
  }, []);

  // --- FEEDBACK SYSTEM STATES ---
  const [feedbackList, setFeedbackList] = useState<{ name: string; rating: number; message: string; date: string }[]>(() => {
    try { return JSON.parse(safeGetItem('np_feedback_list', true) || '[]'); } catch { return []; }
  });

  // --- 5. RECONCILIATION ENGINE WORKSPACE STATES ---
  const [mode, setMode] = useState<ReconciliationMode | null>(() => {
    return (safeGetItem('np_reco_mode') as ReconciliationMode | null) || null;
  });

  const [step, setStep] = useState<Step>(() => {
    return (safeGetItem('np_reco_step') as Step) || 'upload';
  });

  const [processing, setProcessing] = useState(false);
  const [progressValue, setProgressValue] = useState(0);
  const [progressStage, setProgressStage] = useState('');
  const [companyName, setCompanyName] = useState<string>(() => {
    return safeGetItem('np_reco_company') || '';
  });

  const [tolerance, setTolerance] = useState<number>(() => {
    return parseFloat(safeGetItem('np_reco_tolerance') || '2');
  });

  // Re-parsed mapping/files states retrieved on reload
  const [prHeaders, setPrHeaders] = useState<string[]>(() => {
    try { return JSON.parse(safeGetItem('np_pr_headers') || '[]'); } catch { return []; }
  });
  const [twoBHeaders, setTwoBHeaders] = useState<string[]>(() => {
    try { return JSON.parse(safeGetItem('np_twob_headers') || '[]'); } catch { return []; }
  });

  const [prMapping, setPrMapping] = useState<Partial<ColumnMapping>>(() => {
    try { return JSON.parse(safeGetItem('np_pr_mapping') || '{}'); } catch { return {}; }
  });
  const [twoBMapping, setTwoBMapping] = useState<Partial<ColumnMapping>>(() => {
    try { return JSON.parse(safeGetItem('np_twob_mapping') || '{}'); } catch { return {}; }
  });

  const [results, setResults] = useState<ReconciliationResult[] | null>(() => {
    try { return JSON.parse(safeGetItem('np_reco_results') || 'null'); } catch { return null; }
  });
  const [summary, setSummary] = useState<ReconciliationSummary | null>(() => {
    try { return JSON.parse(safeGetItem('np_reco_summary') || 'null'); } catch { return null; }
  });

  const [gstIssues, setGstIssues] = useState<{ suggested: GstinIssue[]; conflicts: GstinIssue[] } | null>(() => {
    try { return JSON.parse(safeGetItem('np_reco_issues') || 'null'); } catch { return null; }
  });

  const [appliedGstins, setAppliedGstins] = useState<{ partyName: string; originalGstin: string; appliedGstin: string; status: string; }[]>(() => {
    try { return JSON.parse(safeGetItem('np_reco_applied_gstins') || '[]'); } catch { return []; }
  });

  // Supporting file objects (which can't be serialized, requiring re-upload or using state arrays)
  const [prFile, setPrFile] = useState<File | null>(null);
  const [twoBFile, setTwoBFile] = useState<File | null>(null);
  const [gstr3bFile, setGstr3bFile] = useState<File | null>(null);
  const [gstr3bData, setGstr3bData] = useState<GSTR3BDataBlock[] | null>(null);

  const [fuzzyStrictness, setFuzzyStrictness] = useState<'high' | 'medium' | 'low'>(() => {
    return (safeGetItem('np_reco_fuzzy') as 'high' | 'medium' | 'low') || 'medium';
  });
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);

  const [booksQueue, setBooksQueue] = useState<{ id: string; file: File; docType: string; }[]>([]);
  const [portalQueue, setPortalQueue] = useState<{ id: string; file: File; docType: string; }[]>([]);
  const [portalMappings, setPortalMappings] = useState<Record<string, { mapping: Partial<ColumnMapping>, headers: string[], docType: string }>>({});
  const [isPreparingPipeline, setIsPreparingPipeline] = useState(false);
  const [booksDrag, setBooksDrag] = useState(false);
  const [portalDrag, setPortalDrag] = useState(false);
  const [outputResults, setOutputResults] = useState<any | null>(null);

  const handleGSTR3BUpload = async (f: File) => {
    setGstr3bFile(f);
    try {
      const parsed = await parseGSTR3BFile(f);
      setGstr3bData(parsed);
      toast.success('GSTR-3B parsed successfully for Monthly Comparison!');
    } catch (err) {
      toast.error('Failed to parse GSTR-3B summary return.', {
        description: String(err)
      });
      setGstr3bFile(null);
    }
  };
  const [journals, setJournals] = useState<{ file: File; mapping: Partial<ColumnMapping>; headers: string[] }[]>([]);
  const [duplicatesRemoved, setDuplicatesRemoved] = useState<DuplicateRemoval[]>(() => {
    try { return JSON.parse(safeGetItem('np_reco_duplicates') || '[]'); } catch { return []; }
  });

  const [prDnFile, setPrDnFile] = useState<File | null>(null);
  const [prCnFile, setPrCnFile] = useState<File | null>(null);
  const [twoBDnFile, setTwoBDnFile] = useState<File | null>(null);
  const [prDnHeaders, setPrDnHeaders] = useState<string[]>([]);
  const [prCnHeaders, setPrCnHeaders] = useState<string[]>([]);
  const [twoBDnHeaders, setTwoBDnHeaders] = useState<string[]>([]);
  const [prDnMapping, setPrDnMapping] = useState<Partial<ColumnMapping>>({});
  const [prCnMapping, setPrCnMapping] = useState<Partial<ColumnMapping>>({});
  const [twoBDnMapping, setTwoBDnMapping] = useState<Partial<ColumnMapping>>({});
  // CDNR sign rule: ON by default (sheet Credit = Debit minus, sheet Debit = Credit plus).
  const [flipCdnrNotes, setFlipCdnrNotesState] = useState<boolean>(() => localStorage.getItem('np_flip_cdnr') !== 'false');
  const setFlipCdnrNotes = (v: boolean) => { setFlipCdnrNotesState(v); localStorage.setItem('np_flip_cdnr', String(v)); };
  const [parsedDebitNotes, setParsedDebitNotes] = useState<{ pr: DebitNoteRecord[]; twoB: DebitNoteRecord[] }>(() => {
    try { return JSON.parse(safeGetItem('np_parsed_dn') || '{"pr":[],"twoB":[]}'); } catch { return { pr: [], twoB: [] }; }
  });

  // Auto-updater states
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [updateDownloaded, setUpdateDownloaded] = useState(false);
  const [updateVersion, setUpdateVersion] = useState('');
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  const [appMode, setAppMode] = useState<'server' | 'client'>('server');
  const [appModeLoaded, setAppModeLoaded] = useState(false);
  const [serverIpInfo, setServerIpInfo] = useState<{ ip: string, port: number, pcName: string } | null>(null);
  const [isScanningNetwork, setIsScanningNetwork] = useState(false);
  const [moduleConfig, setModuleConfig] = useState<Record<string, number>>({});

  // LAYER 3.5: Splash Screen handler (MUST BE ABOVE EARLY RETURNS)
  const handleSplashComplete = useCallback(() => {
    setShowSplash(false);
  }, []);

  useEffect(() => {
    // Resolve hardware-bound device ID in Electron so localStorage cannot spoof workstation identity
    if ((window as any).electronAPI?.getDeviceId) {
      (window as any).electronAPI.getDeviceId().then((hwId: string) => {
        if (hwId && typeof hwId === 'string') {
          setDeviceId(hwId);
          safeSetItem('np_device_id', hwId, true);
        }
      }).catch(() => { });
    }

    const syncServerActivation = () => {
      safeApiFetch('/api/activation-status')
        .then(r => (r.ok ? r.json() : null))
        .then((status) => {
          if (!status) return;
          if (!status.activated || status.revoked || status.deleted) {
            safeRemoveItem('np_is_activated', true);
            setIsActivated(false);
          } else {
            safeSetItem('np_is_activated', 'true', true);
            setIsActivated(true);
          }
        })
        .catch(() => { });
    };

    if ((window as any).electronAPI && (window as any).electronAPI.getAppMode) {
      (window as any).electronAPI.getAppMode().then((mode: any) => {
        const finalMode = mode || 'server';
        setAppMode(finalMode);
        localStorage.setItem('np_app_mode', finalMode);
        setAppModeLoaded(true);
        if (finalMode === 'server') {
          safeApiFetch('/api/network-info').then(r => r.json()).then(data => setServerIpInfo(data)).catch(() => { });
          syncServerActivation();
        }
      }).catch(() => {
        setAppMode('server');
        setAppModeLoaded(true);
        syncServerActivation();
      });
    } else {
      setAppMode('server');
      setAppModeLoaded(true);
      syncServerActivation();
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      const ping = () => {
        const token = safeGetItem('np_token') || safeGetItem('np_token', true);
        if (!token || token === 'null' || token === 'undefined') return;

        const activeKey = serialKey || safeGetItem('np_serial_key', true) || '';
        safeApiFetch('/api/heartbeat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceId, serialKey: activeKey })
        }).then(async (res) => {
          setIsServerOffline(false);
          if (res.status === 410) {
            localStorage.clear();
            sessionStorage.clear();
            if ((window as any).electronAPI?.setAppMode) await (window as any).electronAPI.setAppMode(null);
            window.location.reload();
            return;
          }
          if (res.status === 403) {
            const errData = await res.json().catch(() => ({}));
            if (errData.deviceRemoved) {
              safeRemoveItem('np_is_activated', true);
              safeRemoveItem('np_serial_key', true);
              setIsActivated(false);
              setSerialKey('');
            }
            handleLogout();
            toast.error(errData.error || "Session terminated by Administrator.");
          }
        }).catch(() => {
          setIsServerOffline(true);
        });
      };

      const fetchModules = () => {
        const token = safeGetItem('np_token') || safeGetItem('np_token', true);
        if (!token || token === 'null' || token === 'undefined') return;

        safeApiFetch('/api/usage').then(r => r.json()).then(data => {
          const config: Record<string, number> = {};
          if (Array.isArray(data)) data.forEach(d => { config[d.name] = d.is_enabled; });
          sessionStorage.setItem('np_module_config', JSON.stringify(config));
          setModuleConfig(prev => JSON.stringify(prev) === JSON.stringify(config) ? prev : config);
        }).catch(() => { });
      };

      fetchModules();
      ping(); // Initial ping on auth
      const interval = setInterval(ping, 30000); // Polling every 30s instead of 2s to prevent UI/network thrashing

      return () => clearInterval(interval);
    }
  }, [isAuthenticated]);

  // --- 6. WORKSPACE PROGRESS STORAGE MIRRORING HOOKS (EFFECTS) ---
  useEffect(() => {
    safeSetItem('np_visited_landing', visitedLanding ? 'true' : 'false');
  }, [visitedLanding]);

  useEffect(() => {
    safeSetItem('np_app_route', appRoute);
  }, [appRoute]);

  useEffect(() => {
    safeSetItem('np_reco_mode', mode || '');
  }, [mode]);

  useEffect(() => {
    safeSetItem('np_reco_step', step);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step]);

  useEffect(() => {
    safeSetItem('np_reco_company', companyName);
  }, [companyName]);

  // Global listener for unified module and client navigation (e.g. from Sourav AI Assistant)
  useEffect(() => {
    const handleAppNavigate = (e: any) => {
      const { route, tabId, target, gstin, clientName, fy, month } = e.detail || {};
      if (clientName) {
        setCompanyName(clientName);
        try {
          localStorage.setItem('np_reco_company', clientName);
          localStorage.setItem('np_company_name', clientName);
        } catch { }
      }
      if (gstin || fy || month || target) {
        if (gstin) {
          try {
            localStorage.setItem('gstr3b_active_client_gstin', gstin);
          } catch { }
        }
        if (fy) {
          try {
            localStorage.setItem('gstr3b_active_fy', fy);
          } catch { }
        }
        if (month) {
          try {
            localStorage.setItem('gstr3b_active_month', month);
          } catch { }
        }
        setReturnsTargetClient({ gstin, clientName, fy, month, action: target });
      }
      if (route) {
        setAppRoute(route as any);
      }
      if (tabId && (route === 'returns' || !route)) {
        if (tabId === 'ims') setReturnsInitialTab('ims2b');
        else if (tabId === 'gstr3b') setReturnsInitialTab('working3b');
        else if (tabId === 'matrix') setReturnsInitialTab('matrix');
        else if (tabId === 'gstr1') setReturnsInitialTab('gstr1_working');
        else if (tabId === '2b' || tabId === 'gstr2b') setReturnsInitialTab('gstr2b_downloader');
        else setReturnsInitialTab(tabId as any);
      }
    };
    window.addEventListener('app-navigate', handleAppNavigate as any);
    return () => window.removeEventListener('app-navigate', handleAppNavigate as any);
  }, []);

  useEffect(() => {
    safeSetItem('np_reco_company', companyName);
  }, [companyName]);

  useEffect(() => {
    safeSetItem('np_reco_tolerance', tolerance.toString());
  }, [tolerance]);

  useEffect(() => {
    safeSetItem('np_pr_headers', JSON.stringify(prHeaders));
  }, [prHeaders]);

  useEffect(() => {
    safeSetItem('np_twob_headers', JSON.stringify(twoBHeaders));
  }, [twoBHeaders]);

  useEffect(() => {
    safeSetItem('np_pr_mapping', JSON.stringify(prMapping));
  }, [prMapping]);

  useEffect(() => {
    safeSetItem('np_twob_mapping', JSON.stringify(twoBMapping));
  }, [twoBMapping]);

  useEffect(() => {
    if (!results) {
      idbGet<ReconciliationResult[]>('np_reco_results').then((saved) => {
        if (saved && Array.isArray(saved) && saved.length > 0) {
          setResults(saved);
        }
      }).catch(() => { });
    }
  }, []);

  useEffect(() => {
    if (results) {
      idbSet('np_reco_results', results);
      safeRemoveItem('np_reco_results');
    } else {
      idbRemove('np_reco_results');
      safeRemoveItem('np_reco_results');
    }
  }, [results]);

  useEffect(() => {
    if (summary) safeSetItem('np_reco_summary', JSON.stringify(summary));
    else safeRemoveItem('np_reco_summary');
  }, [summary]);

  useEffect(() => {
    safeSetItem('np_parsed_dn', JSON.stringify(parsedDebitNotes));
  }, [parsedDebitNotes]);

  // Persist feedback list
  useEffect(() => {
    safeSetItem('np_feedback_list', JSON.stringify(feedbackList), true);
  }, [feedbackList]);

  // Network diagnostics ping to local server
  useEffect(() => {
    if (!isAuthenticated) return;
    const checkServer = () => {
      const start = Date.now();
      safeApiFetch('/api/ping')
        .then((res) => {
          if (!res.ok) throw new Error('Server returned non-200');
          setNetworkDiagnostics({
            latency: Date.now() - start,
            status: 'Connected'
          });
        })
        .catch(() => {
          setNetworkDiagnostics({
            latency: 0,
            status: 'Offline'
          });
        });
    };
    checkServer();
    const timer = setInterval(checkServer, 10000);
    return () => clearInterval(timer);
  }, [isAuthenticated]);

  // Auto-updater event listeners
  useEffect(() => {
    const electronAPI = (window as any).electronAPI;
    if (electronAPI) {
      electronAPI.onUpdateAvailable((info: any) => {
        setCheckingUpdates(false);
        setUpdateAvailable(true);
        setUpdateVersion(info?.version || '');
        toast('A new update is available!', {
          description: `Version ${info?.version || ''} will download automatically.`,
          duration: 10000,
        });
      });

      electronAPI.onUpdateDownloaded((info: any) => {
        setUpdateDownloaded(true);
        setUpdateVersion(info?.version || '');
        toast.success('Update Ready', {
          description: `Version ${info?.version || ''} is ready to install.`,
          action: {
            label: 'Install',
            onClick: () => electronAPI.restartApp(),
          },
          duration: 100000,
        });
      });

      electronAPI.onDownloadProgress(() => {
        setCheckingUpdates(true);
      });
    }
  }, []);

  const handleCheckForUpdates = () => {
    const electronAPI = (window as any).electronAPI;
    if (!electronAPI) return;
    setCheckingUpdates(true);
    electronAPI.checkForUpdates();
    toast('Checking for updates...', {
      description: 'Looking for the latest app version from GitHub.',
      duration: 5000,
    });
  };

  const handleInstallUpdate = () => {
    const electronAPI = (window as any).electronAPI;
    if (!electronAPI) return;
    electronAPI.restartApp();
  };

  // --- 7. ACTION & COMPLIANCE TRANSACTION METHODS ---
  const handleReset = (full = false) => {
    if (full) setMode(null);
    setStep('upload');
    setPrFile(null);
    setTwoBFile(null);
    setGstr3bFile(null);
    setGstr3bData(null);
    setJournals([]);
    setDuplicatesRemoved([]);
    setResults(null);
    setSummary(null);
    setOutputResults(null);
    setBooksQueue([]);
    setPortalQueue([]);
    setPortalMappings({});
    setPrMapping({});
    setTwoBMapping({});
    setPrDnFile(null);
    setPrCnFile(null);
    setTwoBDnFile(null);
    setPrDnMapping({});
    setPrCnMapping({});
    setTwoBDnMapping({});
    setParsedDebitNotes({ pr: [], twoB: [] });

    // Clear storage references
    safeRemoveItem('np_reco_mode');
    safeRemoveItem('np_reco_step');
    safeRemoveItem('np_pr_headers');
    safeRemoveItem('np_twob_headers');
    safeRemoveItem('np_pr_mapping');
    safeRemoveItem('np_twob_mapping');
    safeRemoveItem('np_reco_results');
    safeRemoveItem('np_reco_summary');
    safeRemoveItem('np_parsed_dn');
  };

  const handlePrUpload = async (f: File, headersOnly = false) => {
    setPrFile(f);
    const { headers } = await parseFileAsync(f, { headersOnly }, (stage, pct) => { setProgressStage(stage); setProgressValue(pct); });
    setPrHeaders(headers);
    setPrMapping(detectColumnMapping(headers));
  };

  const handleTwoBUpload = async (f: File, headersOnly = false) => {
    setTwoBFile(f);
    const { headers } = await parseFileAsync(f, { headersOnly, docType: mode === 'input' ? '2b' : 'b2b' }, (stage, pct) => { setProgressStage(stage); setProgressValue(pct); });
    setTwoBHeaders(headers);
    setTwoBMapping(detectColumnMapping(headers));
  };

  const handleJournalUpload = async (files: File[], headersOnly = false) => {
    const newJournals = await Promise.all(
      files.map(async (f) => {
        const { headers } = await parseFileAsync(f, { headersOnly }, (stage, pct) => { setProgressStage(stage); setProgressValue(pct); });
        return { file: f, headers, mapping: detectColumnMapping(headers) };
      })
    );
    setJournals((prev) => [...prev, ...newJournals]);
  };

  const handlePrDnUpload = async (f: File, headersOnly = false) => {
    setPrDnFile(f);
    const { headers } = await parseFileAsync(f, { headersOnly, findHeader: true }, (stage, pct) => { setProgressStage(stage); setProgressValue(pct); });
    setPrDnHeaders(headers);
    setPrDnMapping(detectColumnMapping(headers));
  };

  const handlePrCnUpload = async (f: File, headersOnly = false) => {
    setPrCnFile(f);
    const { headers } = await parseFileAsync(f, { headersOnly, findHeader: true }, (stage, pct) => { setProgressStage(stage); setProgressValue(pct); });
    setPrCnHeaders(headers);
    setPrCnMapping(detectColumnMapping(headers));
  };

  const handleTwoBDnUpload = async (f: File, headersOnly = false) => {
    setTwoBDnFile(f);
    const { headers } = await parseFileAsync(f, { headersOnly, findHeader: true, docType: 'cn' }, (stage, pct) => { setProgressStage(stage); setProgressValue(pct); });
    setTwoBDnHeaders(headers);
    setTwoBDnMapping(detectColumnMapping(headers));
  };

  const removeJournal = (idx: number) => {
    setJournals((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleProceedToMap = () => {
    if (prFile && twoBFile) setStep('map');
  };

  // True after a reconciliation run until the user saves it from the Reconciliation page
  const [recoRunUnsaved, setRecoRunUnsaved] = useState(false);

  const handleReconcile = async () => {
    try {
      const res = await safeApiFetch('/api/usage/increment', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ module_name: 'RecoEngine' })
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (res.status === 403) {
          toast.error('Module Locked', { description: data.error || 'Usage limit reached' });
          return;
        }
      }
    } catch (err) {
      console.warn('Usage limit server unavailable, continuing offline match engine execution.');
    }
    setProcessing(true);
    setProgressValue(5);
    try {
      await new Promise((r) => setTimeout(r, 100)); // Yield to UI

      const primaryBookFile = prFile || booksQueue.find(q => q.docType === 'primary')?.file || booksQueue[0]?.file;
      const primaryPortalFile = twoBFile || portalQueue.find(q => q.docType === 'primary' || q.docType === 'b2b')?.file || portalQueue[0]?.file;

      if (!primaryBookFile) {
        toast.error('Primary Books File Missing', { description: 'Please assign a Primary role to your Books file in Step 1.' });
        setProcessing(false);
        return;
      }

      const prParsed = await parseFileAsync(primaryBookFile, undefined, (stage, pct) => { setProgressStage(stage); setProgressValue(Math.round(pct * 0.25)); });
      let prRecs = mapToRecords(prParsed.rows, prMapping as ColumnMapping, 'PR', mode === 'input' ? 'Purchase Register' : 'Sales Register');
      setProgressValue(25);
      await new Promise((r) => setTimeout(r, 50));

      let twoBParsed: any = { rows: [], headers: [] };
      let twoBRecs: any[] = [];
      if (primaryPortalFile) {
        twoBParsed = await parseFileAsync(primaryPortalFile, { findHeader: true, docType: mode === 'input' ? '2b' : 'b2b' }, (stage, pct) => { setProgressStage(stage); setProgressValue(25 + Math.round(pct * 0.2)); });
        twoBRecs = mapToRecords(twoBParsed.rows, twoBMapping as ColumnMapping, '2B', mode === 'input' ? 'GSTR-2B' : 'GSTR-1');
      }
      setProgressValue(45);
      await new Promise((r) => setTimeout(r, 50));

      const journalRecs: typeof prRecs = [];
      for (const j of journals) {
        const jParsed = await parseFileAsync(j.file);
        const jRecs = mapToRecords(jParsed.rows, j.mapping as ColumnMapping, 'PR', mode === 'input' ? 'Journal' : 'Sales Book');
        // Journal rows with no GST (e.g. expense-only entries) are not ITC and are ignored by the Input engine.
        journalRecs.push(...jRecs.filter(r => Math.abs(r.igst ?? 0) + Math.abs(r.cgst ?? 0) + Math.abs(r.sgst ?? 0) > 0));
      }
      // Same bill in the register and a journal (or repeated in the register) is counted once.
      // Input (purchase) mode only; the sales side is left as it was.
      const booksRows = mode === 'input'
        ? buildBooksRows(prRecs, journalRecs)
        : { rows: [...prRecs, ...journalRecs], removed: [] as DuplicateRemoval[] };
      prRecs = booksRows.rows;
      setDuplicatesRemoved(booksRows.removed);
      setProgressValue(60);
      await new Promise((r) => setTimeout(r, 50));

      if (mode === 'output' && portalMappings) {
        for (const [id, pMap] of Object.entries(portalMappings as Record<string, any>)) {
          const q = portalQueue.find(x => x.id === id);
          if (q && q.file === primaryPortalFile && (q.docType === 'b2b' || q.docType === 'primary')) continue;
          if (q && q.docType !== 'primary' && q.docType !== 'b2b' && q.docType !== 'debit_note' && q.docType !== 'gstr3b') {
            const pParsed = await parseFileAsync(q.file, { findHeader: true, docType: q.docType });
            const pRecs = mapToRecords(pParsed.rows, pMap.mapping as ColumnMapping, '2B', q.docType);
            twoBRecs.push(...pRecs);
          }
        }
      }

      const parsedPrDn: DebitNoteRecord[] = [];
      const parsedTwoBDn: DebitNoteRecord[] = [];
      if (prDnFile) {
        try {
          const parsed = await parseFileAsync(prDnFile, { findHeader: true });
          const effectivePrDnMapping = { ...detectColumnMapping(parsed.headers), ...(prDnMapping && Object.keys(prDnMapping).length > 0 ? prDnMapping : {}) } as ColumnMapping;
          const recs = mapToRecords(parsed.rows, effectivePrDnMapping, 'PR', 'Purchase Return');
          parsedPrDn.push(...recs.map((r, idx) => ({
            invoiceDate: r.invoiceDate,
            cgst: r.cgst,
            sgst: r.sgst,
            igst: r.igst,
            gstin: r.gstin || '',
            supplierName: r.supplierName || '',
            invoiceNo: r.invoiceNo || '',
            taxableValue: r.taxableValue,
            invoiceValue: r.invoiceValue,
            raw: parsed.rows[idx] || (r as any).raw || r
          })));
        } catch (e) {
          console.warn('Failed to parse Books Debit Note file:', e);
        }
      }
      if (twoBDnFile) {
        try {
          const parsed = await parseFileAsync(twoBDnFile, { findHeader: true, docType: 'cn' });
          const effectiveTwoBDnMapping = { ...detectColumnMapping(parsed.headers), ...(twoBDnMapping && Object.keys(twoBDnMapping).length > 0 ? twoBDnMapping : {}) } as ColumnMapping;
          const recs = mapToRecords(parsed.rows, effectiveTwoBDnMapping, '2B', 'cn');
          const noteCol = effectiveTwoBDnMapping.noteType;
          parsedTwoBDn.push(...recs.map((r, idx) => {
            // Each CDNR row gets its own sign from the sheet's Credit/Debit column.
            const sheetNote = noteCol ? (parsed.rows[idx] as Record<string, unknown>)?.[noteCol] : '';
            const sign = noteSign(String(sheetNote ?? ''), flipCdnrNotes);
            const signed = applyNoteSign({ taxableValue: r.taxableValue, invoiceValue: r.invoiceValue, igst: r.igst, cgst: r.cgst, sgst: r.sgst }, sign);
            return {
              invoiceDate: r.invoiceDate,
              cgst: signed.cgst,
              sgst: signed.sgst,
              igst: signed.igst,
              gstin: r.gstin || '',
              supplierName: r.supplierName || '',
              invoiceNo: r.invoiceNo || '',
              taxableValue: signed.taxableValue,
              invoiceValue: signed.invoiceValue,
              raw: parsed.rows[idx] || (r as any).raw || r
            };
          }));
        } catch (e) {
          console.warn('Failed to parse Portal Debit Note file:', e);
        }
      }
      // Debit notes present in both the main purchase register and the debit-note sheet
      // would be reconciled twice. Keep the debit-note engine copy only.
      if (parsedPrDn.length > 0 && mode === 'input') {
        const { kept, removed } = removeDebitNoteDuplicatesFromPr(prRecs, parsedPrDn);
        if (removed.length > 0) {
          console.info(`[Reco] Removed ${removed.length} debit-note row(s) duplicated in main purchase register`);
        }
        prRecs = kept;
      }
      setParsedDebitNotes({ pr: parsedPrDn, twoB: parsedTwoBDn });
      setProgressValue(75);
      await new Promise((r) => setTimeout(r, 150));

      if (mode === 'output') {
        const getVal = (r: any, keys: string[]) => {
          if (!r) return undefined;
          for (const k of keys) {
            if (k && r[k] !== undefined && r[k] !== '') return r[k];
          }
          const normKeys: Record<string, any> = {};
          for (const origKey of Object.keys(r)) {
            normKeys[origKey.trim().toLowerCase()] = r[origKey];
          }
          for (const k of keys) {
            if (!k) continue;
            const normK = k.trim().toLowerCase();
            if (normKeys[normK] !== undefined && normKeys[normK] !== '') return normKeys[normK];
          }
          return undefined;
        };

        const applyMap = (rows: any[], mapping: any) => (rows || []).map(r => {
          const m = mapping || {};
          return {
            'Invoice No.': getVal(r, [m.invoiceNo, 'Invoice No.', 'Note No.', 'Invoice No', 'Note No', 'Invoice Number']) || '',
            'Invoice Date': getVal(r, [m.invoiceDate, 'Invoice Date', 'Note Date', 'Date']) || '',
            'Month': getVal(r, [m.filingStatus, m.returnPeriod, 'Month', 'Return Period', 'Filing Period']) || '',
            'Party': getVal(r, [m.supplierName, 'Party', 'Receiver Name', 'Party Name', 'Customer Name', 'Particulars']) || '',
            'GST No.': getVal(r, [m.gstin, 'GST No.', 'GSTIN', 'GST No']) || '',
            'Taxable Value': getVal(r, [m.taxableValue, 'Taxable', 'Taxable Value', 'Taxable Amount']) || 0,
            'CGST': getVal(r, [m.cgst, 'CGST']) || 0,
            'SGST': getVal(r, [m.sgst, 'SGST']) || 0,
            'IGST': getVal(r, [m.igst, 'IGST']) || 0,
            'POS': getVal(r, [m.pos, 'POS', 'Place of Supply']) || '',
            'Nil Rated': getVal(r, [m.nilRated, 'Nil Rated', 'Nil Rated Supplies']) || 0,
            'Non Taxable': getVal(r, [m.nonTaxable, 'Non Taxable', 'Non-GST', 'Non-GST Supplies', 'Exempted', 'Exempted Supplies', 'Exempt']) || 0,
            'Voucher Type': getVal(r, ['Voucher Type', 'Voucher Type Name', 'Vch Type', 'Note Type']) || ''
          };
        });

        const booksSales = applyMap(prParsed.rows, prMapping);
        for (const j of journals) {
          const jp = await parseFileAsync(j.file);
          booksSales.push(...applyMap(jp.rows, j.mapping));
        }

        const prDnParsed = prDnFile ? await parseFileAsync(prDnFile, { findHeader: true }) : null;
        const prCnParsed = prCnFile ? await parseFileAsync(prCnFile) : null;

        const booksReturns = prDnParsed ? applyMap(prDnParsed.rows, prDnMapping) : [];
        const booksCreditNotes = prCnParsed ? applyMap(prCnParsed.rows, prCnMapping) : [];
        const booksDebitNotes = prDnParsed ? applyMap(prDnParsed.rows, prDnMapping) : [];
        const portalB2B: any[] = [];
        const portalCN: any[] = [];
        const portalB2C: any[] = [];
        const portalB2CL: any[] = [];
        const portalNil: any[] = [];
        const portalExport: any[] = [];

        const processedPortalFileKeys = new Set<string>();

        if (portalMappings && Object.keys(portalMappings).length > 0) {
          for (const [id, pMap] of Object.entries(portalMappings as Record<string, any>)) {
            const q = portalQueue.find(x => x.id === id);
            if (q) {
              const docCategory = (q.docType === 'b2b' || q.docType === 'primary') ? 'b2b' : q.docType;
              const fileKey = `${q.file.name}_${q.file.size}_${docCategory}`;
              if (processedPortalFileKeys.has(fileKey)) continue;
              processedPortalFileKeys.add(fileKey);

              const p = (q.file === primaryPortalFile && (q.docType === 'b2b' || q.docType === 'primary') && twoBParsed && twoBParsed.rows && twoBParsed.rows.length > 0)
                ? twoBParsed
                : await parseFileAsync(q.file, { findHeader: true, docType: q.docType });
              const mapped = applyMap(p.rows, pMap.mapping);
              if (q.docType === 'b2b' || q.docType === 'primary') portalB2B.push(...mapped);
              else if (q.docType === 'exp') portalExport.push(...mapped);
              else if (q.docType === 'b2c') portalB2C.push(...mapped);
              else if (q.docType === 'b2cl') portalB2CL.push(...mapped);
              else if (q.docType === 'cn') portalCN.push(...mapped);
              else if (q.docType === 'nil') portalNil.push(...mapped);
            }
          }
        }
        if (primaryPortalFile) {
          const fileKey = `${primaryPortalFile.name}_${primaryPortalFile.size}_b2b`;
          if (!processedPortalFileKeys.has(fileKey)) {
            processedPortalFileKeys.add(fileKey);
            const p = (twoBParsed && twoBParsed.rows && twoBParsed.rows.length > 0)
              ? twoBParsed
              : await parseFileAsync(primaryPortalFile, { findHeader: true, docType: 'b2b' });
            portalB2B.push(...applyMap(p.rows, twoBMapping));
          }
        }
        if (twoBDnFile) {
          const fileKey = `${twoBDnFile.name}_${twoBDnFile.size}_cn`;
          if (!processedPortalFileKeys.has(fileKey)) {
            processedPortalFileKeys.add(fileKey);
            const p = await parseFileAsync(twoBDnFile, { findHeader: true, docType: 'cn' });
            portalCN.push(...applyMap(p.rows, twoBDnMapping));
          }
        }

        const raw3bData = localStorage.getItem('np_gstr3b_data');
        const resolved3bData = raw3bData ? JSON.parse(raw3bData) : null;

        // DEBUG: Trace data being passed to output reconciliation


        setOutputResults(executeOutputReconciliation({
          booksSales,
          booksReturns,
          booksCreditNotes,
          portalB2B,
          portalExport,
          portalB2C,
          portalB2CL,
          portalCN,
          portalNil,
          gstr3bData: resolved3bData
        }));
      }

      const filteredPrRecs = mode === 'output' ? prRecs.filter(r => r.gstin && r.gstin.trim().length >= 10) : prRecs;
      const filteredTwoBRecs = mode === 'output' ? twoBRecs.filter(r => r.gstin && r.gstin.trim().length >= 10) : twoBRecs;

      // Strictness picks which matching tiers run (see reconciliation.ts tiers).
      const strictnessOptions = fuzzyStrictness === 'high'
        ? { documentNoMatchType: 'exact' as const, valueDateFallback: false }
        : fuzzyStrictness === 'medium'
          ? { documentNoMatchType: 'coreSerial' as const, valueDateFallback: false }
          : { documentNoMatchType: 'coreSerial' as const, valueDateFallback: true };
      const res = await reconcileAsync(filteredPrRecs, filteredTwoBRecs, { mode: mode as 'input' | 'output', dateTolerance: tolerance, toleranceDays: 5, ...strictnessOptions }, (stage, pct) => {
        setProgressStage(stage);
        setProgressValue(pct);
      });
      setProgressValue(95);
      await new Promise((r) => setTimeout(r, 150));

      setResults(res);
      setSummary(getSummary(res));
      const issues = detectGstinIssues(res);
      setGstIssues(issues);

      // Fresh run is unsaved until the user clicks Save Run (no automatic save)
      setRecoRunUnsaved(true);

      try {
        safeSetItem('np_reco_issues', JSON.stringify(issues));
        safeSetItem('np_reco_duplicates', JSON.stringify(booksRows.removed));
        safeSetItem('np_reco_applied_gstins', '[]');
        safeSetItem('np_reco_results', JSON.stringify(res));
      } catch (e) {
        console.warn('Storage save skipped for large result payload:', e);
      }

      setProgressValue(100);
      await new Promise((r) => setTimeout(r, 150));

      // Advance to review step (GST verification) if issues exist, or directly to results dashboard if 0 issues
      const hasGstIssues = issues.suggested.length > 0 || issues.conflicts.length > 0;
      const targetStep = hasGstIssues ? 'review' : 'results';
      setStep(targetStep);
      safeSetItem('np_reco_step', targetStep);
      confetti({ particleCount: 150, spread: 80, origin: { y: 0.6 } });

      try {
        const newCount = parseInt(localStorage.getItem('np_usage_count') || '0') + 1;
        localStorage.setItem('np_usage_count', newCount.toString());
        if (newCount % 5 === 0) setShowFeedback(true);
      } catch (e) { }

      // Audit log registration on successful reconciliation
      if (isAuthenticated) {
        safeApiFetch('/audit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: loginUser,
            companyName: companyName || 'Unnamed Firm',
            mode,
            records: res.length,
            issues: res.filter(x => x.status !== 'Perfect Match').length
          })
        }).catch(() => { });
      }

    } catch (err: any) {
      console.error('Reconciliation error:', err);
      toast.error('Reconciliation failed', { description: err?.message || 'An error occurred while processing the files.' });
    } finally {
      setProcessing(false);
      setProgressValue(0);
    }
  };

  const handleExportMonthly = useCallback(() => {
    if (!results) return;
    try {
      const exportRows: MonthlyComparisonRow[] = results.map((r) => {
        const pr = r.prRecord;
        const tb = r.twoBRecord;
        return {
          partyTally: pr?.supplierName || '',
          gstinTally: pr?.gstin || '',
          invoiceTally: pr?.invoiceNo || '',
          cgstTally: pr?.cgst || 0,
          sgstTally: pr?.sgst || 0,
          igstTally: pr?.igst || 0,
          taxableTally: pr?.taxableValue || 0,
          dateTally: pr?.invoiceDate || '',
          partyCmp: tb?.supplierName || '',
          gstinCmp: tb?.gstin || '',
          invoiceCmp: tb?.invoiceNo || '',
          cgstCmp: tb?.cgst || 0,
          sgstCmp: tb?.sgst || 0,
          igstCmp: tb?.igst || 0,
          taxableCmp: tb?.taxableValue || 0,
          dateCmp: tb?.invoiceDate || '',
          status: r.status,
          totalDiff: (r.cgstDiff ?? 0) + (r.sgstDiff ?? 0) + (r.igstDiff ?? 0),
        };
      });
      exportMonthlyComparison(exportRows, 'Monthly_Comparison.xlsx', parsedDebitNotes, companyName);
      toast.success('Monthly comparison exported successfully!');
    } catch (err) {
      console.error('Monthly export error:', err);
      toast.error(`Export failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  }, [results, parsedDebitNotes, companyName]);

  const handleExportMonthlyDiff = useCallback(() => {
    if (!results) return;
    try {
      const exportRows: MonthlyComparisonRow[] = results.map((r) => {
        const pr = r.prRecord;
        const tb = r.twoBRecord;
        return {
          partyTally: pr?.supplierName || '',
          gstinTally: pr?.gstin || '',
          invoiceTally: pr?.invoiceNo || '',
          cgstTally: pr?.cgst || 0,
          sgstTally: pr?.sgst || 0,
          igstTally: pr?.igst || 0,
          taxableTally: pr?.taxableValue || 0,
          dateTally: pr?.invoiceDate || '',
          partyCmp: tb?.supplierName || '',
          gstinCmp: tb?.gstin || '',
          invoiceCmp: tb?.invoiceNo || '',
          cgstCmp: tb?.cgst || 0,
          sgstCmp: tb?.sgst || 0,
          igstCmp: tb?.igst || 0,
          taxableCmp: tb?.taxableValue || 0,
          dateCmp: tb?.invoiceDate || '',
          status: r.status,
          totalDiff: (r.cgstDiff ?? 0) + (r.sgstDiff ?? 0) + (r.igstDiff ?? 0),
        };
      });
      exportMonthlyDiffSheets(exportRows, 'Monthly_Difference_Sheets.xlsx', parsedDebitNotes, companyName);
      toast.success('Monthly difference sheets exported successfully!');
    } catch (err) {
      console.error('Monthly diff export error:', err);
      toast.error(`Export failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  }, [results, parsedDebitNotes, companyName]);

  const handleExportParty = useCallback(() => {
    if (!results) return;
    try {
      exportPartyWise(aggregateByParty(results, parsedDebitNotes), 'Party_Wise_Report.xlsx', companyName);
      toast.success('Party-wise report exported successfully!');
    } catch (err) {
      console.error('Party export error:', err);
      toast.error(`Export failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  }, [results, parsedDebitNotes, companyName]);

  const handleExportDebitNotes = useCallback(() => {
    try {
      if (!parsedDebitNotes || (!parsedDebitNotes.pr?.length && !parsedDebitNotes.twoB?.length)) {
        toast.error('No Debit Notes data found to export.');
        return;
      }
      const dnResult = reconcileDebitNotes(parsedDebitNotes.pr || [], parsedDebitNotes.twoB || []);
      const fileName = companyName?.toUpperCase().includes('GOYAL') || companyName?.toUpperCase().includes('GTC') || !companyName
        ? 'GTC_Reconciled_Purchase_Return_vs_GSTR2B_25-26.xlsx'
        : `${companyName.replace(/[^a-zA-Z0-9_-]/g, '_')}_Reconciled_Purchase_Return_vs_GSTR2B_25-26.xlsx`;
      exportDebitNoteReconciliation(dnResult, fileName, companyName || 'M/S GOYAL TRADING COMPANY');
      toast.success(`Reconciled Debit Notes report (${fileName}) downloaded successfully!`);
    } catch (err) {
      console.error('Debit notes export error:', err);
      toast.error(`Export failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  }, [parsedDebitNotes, companyName]);

  // --- CHECK IF ADMIN ACCOUNT EXISTS (Bypassed: Managed via Firebase) ---

  // --- 8. AUTHENTICATION LIFECYCLE HANDLERS ---
  const getPcIdentity = async () => {
    try {
      const sysInfo = (window as any).electronAPI?.getSystemInfo
        ? await (window as any).electronAPI.getSystemInfo()
        : null;
      if (sysInfo) {
        return { pcName: sysInfo.hostname || '', osUser: sysInfo.username || '' };
      }
    } catch { }
    return { pcName: '', osUser: '' };
  };

  const handleActivateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activationInput.trim()) return toast.error("Please enter a valid serial key.");

    const loadingId = toast.loading("Connecting to licensing server...");
    const { pcName, osUser } = await getPcIdentity();

    try {
      const res = await safeApiFetch('/api/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serialKey: activationInput.trim().toUpperCase(),
          deviceId,
          pcName,
          osUser
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        safeSetItem('np_is_activated', 'true', true);
        safeSetItem('np_serial_key', activationInput.trim().toUpperCase(), true);
        setIsActivated(true);
        setSerialKey(activationInput.trim().toUpperCase());

        // Write activation/dissolve script locally
        if ((window as any).electronAPI?.saveActivationInfo) {
          (window as any).electronAPI.saveActivationInfo({
            serial_key: activationInput.trim().toUpperCase(),
            device_id: deviceId
          }).catch(() => { });
        }

        toast.success("Software Activated Successfully!", { id: loadingId });
      } else {
        toast.error(data.error || "Activation failed. Check server connection.", { id: loadingId });
      }
    } catch (e) {
      toast.error("License server not responding. Verify local network.", { id: loadingId });
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) return toast.error("All credentials required.");

    const loadingId = toast.loading("Authenticating secure session...");
    const { pcName, osUser } = await getPcIdentity();
    const activeKey = serialKey || safeGetItem('np_serial_key', true) || '';
    try {
      const res = await safeApiFetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, deviceId, pcName, osUser, serialKey: activeKey })
      });
      const data = await res.json();
      if (res.ok && data.token) {
        sessionStorage.setItem('np_token', data.token);
        if (rememberMe) {
          safeSetItem('np_token', data.token, true);
        } else {
          safeRemoveItem('np_token', true);
        }

        safeSetItem('np_auth', 'true');
        safeSetItem('np_user', data.username);
        safeSetItem('np_user_name', data.name || data.username);
        safeSetItem('np_user_designation', data.designation || 'Article Assistant');
        safeSetItem('np_user_department', data.department || 'Audit & Assurance');
        safeSetItem('np_user_role', data.role || '');
        if (data.role === 'admin') safeSetItem('np_admin', 'true');

        if (rememberMe) {
          safeSetItem('np_auth', 'true', true);
          safeSetItem('np_user', data.username, true);
          safeSetItem('np_user_name', data.name || data.username, true);
          safeSetItem('np_user_designation', data.designation || 'Article Assistant', true);
          safeSetItem('np_user_department', data.department || 'Audit & Assurance', true);
          safeSetItem('np_user_role', data.role || '', true);
          if (data.role === 'admin') safeSetItem('np_admin', 'true', true);
        }

        setUserName(data.name || data.username);
        setUserDesignation(data.designation || 'Article Assistant');
        setUserDepartment(data.department || 'Audit & Assurance');

        // Write activation/dissolve script locally including user information
        if ((window as any).electronAPI?.saveActivationInfo) {
          const currentSerial = localStorage.getItem('np_serial_key') || '';
          (window as any).electronAPI.saveActivationInfo({
            serial_key: currentSerial,
            device_id: deviceId,
            username: data.username,
            user_doc_id: data.userDocId
          }).catch(() => { });
        }

        setIsAuthenticated(true);
        setIsAdmin(data.role === 'admin');
        setLoginUser(data.username);
        setShowSplash(true);
        setAppRoute('hub');
        toast.success("Filing session authenticated successfully!", { id: loadingId });
      } else {
        if (data.deviceRemoved) {
          safeRemoveItem('np_is_activated', true);
          safeRemoveItem('np_serial_key', true);
          setIsActivated(false);
          setSerialKey('');
        }
        toast.error(data.error || "Login rejected.", { id: loadingId });
      }
    } catch (e) {
      toast.error("Offline security endpoint unavailable.", { id: loadingId });
    }
  };

  // Logout asks about unsaved work first; "Stay" keeps the user signed in.
  const handleLogout = () => {
    void requestLeave().then((decision) => {
      if (decision === 'proceed') performLogout();
    });
  };

  const performLogout = () => {
    const token = safeGetItem('np_token') || safeGetItem('np_token', true);
    if (token && token !== 'null' && token !== 'undefined') {
      const activeKey = serialKey || safeGetItem('np_serial_key', true) || '';
      safeApiFetch('/api/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: loginUser, deviceId, serialKey: activeKey })
      }).catch(() => { });
    }

    sessionStorage.removeItem('np_token');
    safeRemoveItem('np_token', true);

    safeRemoveItem('np_auth');
    safeRemoveItem('np_admin');
    safeRemoveItem('np_user');
    safeRemoveItem('np_user_name');
    safeRemoveItem('np_user_designation');
    safeRemoveItem('np_user_department');
    safeRemoveItem('np_app_route');
    safeRemoveItem('np_visited_landing');

    safeRemoveItem('np_auth', true);
    safeRemoveItem('np_admin', true);
    safeRemoveItem('np_user', true);
    safeRemoveItem('np_user_name', true);
    safeRemoveItem('np_user_designation', true);
    safeRemoveItem('np_user_department', true);

    setIsAuthenticated(false);
    setIsAdmin(false);
    setLoginUser('');
    setUserName('');
    setUserDesignation('');
    setUserDepartment('');
    setAppRouteRaw('hub');
    setVisitedLanding(false);
    setShowAdmin(false);

    // Reset splash screen so it runs on the next login
    setShowSplash(true);
    safeRemoveItem('np_splash_shown');

    toast.info("Session securely ended.");
  };

  const handlePreparePipeline = async () => {
    if (!mode) return;
    if (!companyName || !companyName.trim()) {
      toast.error('Organisation name is required', { description: 'Enter the organisation name in Audit Parameters before continuing.' });
      return;
    }
    const primaryBook = booksQueue.find(q => q.docType === 'primary');
    const primaryPortal = portalQueue.find(q => q.docType === 'primary' || (mode === 'output' && q.docType === 'b2b'));

    const modeTerms = getTerms(mode);
    if (!primaryBook) return toast.error(`Please assign a ${modeTerms.primaryBookLabel} in Books.`);
    if (mode === 'input' && !primaryPortal) return toast.error(`Please assign a ${modeTerms.govtLabel} in Portal.`);
    if (mode === 'output' && portalQueue.every(q => !q.docType)) return toast.error(`Please assign at least one Portal Data type.`);

    setIsPreparingPipeline(true);
    const loadingId = toast.loading("Parsing source files and initializing pipeline...");
    await new Promise((r) => setTimeout(r, 40)); // Yield to allow DOM toast paint

    try {
      // Fast header-only parsing for instant pipeline initialization
      await handlePrUpload(primaryBook.file, true);
      if (primaryPortal) {
        await handleTwoBUpload(primaryPortal.file, true);
      } else {
        setTwoBFile(null);
        setTwoBHeaders([]);
        setTwoBMapping({});
      }

      if (mode === 'output') {
        const pMaps: any = {};
        const portalEntries = portalQueue.filter(q => q.docType && q.docType !== 'primary' && q.docType !== 'debit_note' && q.docType !== 'gstr3b');
        await Promise.all(portalEntries.map(async (q) => {
          const parsed = await parseFileAsync(q.file, { headersOnly: true, docType: q.docType });
          pMaps[q.id] = { mapping: detectColumnMapping(parsed.headers), headers: parsed.headers, docType: q.docType };
        }));
        setPortalMappings(pMaps);
      }

      const bDn = booksQueue.find(q => q.docType === 'debit_note');
      if (bDn) {
        await handlePrDnUpload(bDn.file, true);
      } else setPrDnFile(null);

      const bCn = booksQueue.find(q => q.docType === 'credit_note');
      if (bCn) {
        await handlePrCnUpload(bCn.file, true);
      } else setPrCnFile(null);

      const jFiles = booksQueue.filter(q => q.docType === 'journal').map(q => q.file);
      setJournals([]);
      if (jFiles.length > 0) {
        await handleJournalUpload(jFiles, true);
      }

      const pDn = portalQueue.find(q => q.docType === 'debit_note');
      if (pDn) {
        await handleTwoBDnUpload(pDn.file, true);
      } else setTwoBDnFile(null);

      const g3b = portalQueue.find(q => q.docType === 'gstr3b');
      if (g3b) await handleGSTR3BUpload(g3b.file);
      else { setGstr3bFile(null); setGstr3bData(null); }

      toast.success("Pipeline Ready", { id: loadingId });
      setStep('map');
    } catch (err: any) {
      console.error("Pipeline preparation error:", err);
      toast.error("Failed to parse files.", { id: loadingId, description: err?.message || 'Check file format' });
    } finally {
      setIsPreparingPipeline(false);
    }
  };

  const handleBooksDragOver = (e: any) => { e.preventDefault(); setBooksDrag(true); };
  const handleBooksDragLeave = () => setBooksDrag(false);
  const handleBooksDrop = (e: any) => {
    e.preventDefault(); setBooksDrag(false);
    if (e.dataTransfer.files) {
      const newFiles = Array.from(e.dataTransfer.files).map((f: any, i: number) => ({
        id: Math.random().toString(36).substring(2),
        file: f as File,
        docType: (i === 0 && booksQueue.length === 0) ? 'primary' : ''
      }));
      setBooksQueue(prev => [...prev, ...newFiles]);
    }
  };
  const handlePortalDragOver = (e: any) => { e.preventDefault(); setPortalDrag(true); };
  const handlePortalDragLeave = () => setPortalDrag(false);
  // Adds portal files. In Input mode a GSTR-2B workbook is split into its B2B and CDNR sheets.
  const addPortalFiles = async (files: File[]) => {
    const newId = () => Math.random().toString(36).substring(2);
    const items: { id: string; file: File; docType: string; sheet?: string }[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (normalizeMode(mode) === 'input') {
        const split = await splitPortalWorkbook(f, GSTR2B_INPUT_SHEET_ROLES, newId);
        if (split) {
          items.push(...split.items);
          toast.success(`Split ${f.name} into ${split.items.map(s => s.sheet).join(' + ')}`, {
            description: split.skipped.length ? `Not used in Input reco: ${split.skipped.join(', ')}` : undefined,
          });
          continue;
        }
      }
      items.push({
        id: newId(),
        file: f,
        docType: (i === 0 && portalQueue.length === 0) ? (mode === 'output' ? 'b2b' : 'primary') : '',
      });
    }
    setPortalQueue(prev => [...prev, ...items]);
  };

  const handlePortalDrop = (e: any) => {
    e.preventDefault(); setPortalDrag(false);
    if (e.dataTransfer.files) addPortalFiles(Array.from(e.dataTransfer.files) as File[]);
  };

  // --- 9. CENTRAL RENDER MATCH ROTATION INTERFACE ---


  if (!appModeLoaded) {
    return (
      <div className="dark min-h-screen flex items-center justify-center bg-[#090d16]">
        <div className="w-8 h-8 border-4 border-purple-500 border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }



  // LAYER 0.2: Client Server Connection
  const isDefaultIp = getApiHost() === '127.0.0.1' || getApiHost() === 'localhost';
  if (appMode === 'client' && isDefaultIp && !isAuthenticated) {
    return (
      <>
        <style dangerouslySetInnerHTML={{ __html: themeStyles }} />
        <div className="dark min-h-screen flex items-center justify-center p-6 bg-[#090d16]">
          <div className="relative z-10 w-full max-w-md bg-slate-900/60 border border-slate-800 rounded-3xl p-8 backdrop-blur-xl shadow-2xl animate-pop-in">
            <button
              onClick={async () => {
                if ((window as any).electronAPI?.setAppMode) await (window as any).electronAPI.setAppMode(null);
                localStorage.removeItem('np_app_mode');
                setAppMode(null);
              }}
              className="text-slate-400 hover:text-white flex items-center gap-1.5 font-bold uppercase tracking-wider text-[9px] mb-6 transition-colors"
            >
              <ArrowRight className="w-3 h-3 transform rotate-180" /> Change Mode
            </button>
            <div className="text-center mb-8">
              <h1 className="text-2xl font-black text-white tracking-tight">Connect to Server</h1>
              <p className="text-xs text-slate-400 mt-2">Enter the IP address of the main server or scan the local network.</p>
            </div>

            <div className="space-y-4">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={serverIpInput === '127.0.0.1' ? '' : serverIpInput}
                  onChange={(e) => setServerIpInput(e.target.value)}
                  placeholder="e.g. 192.168.1.100"
                  className="flex-1 h-12 bg-slate-950/80 border border-slate-700 rounded-xl px-4 text-sm text-white focus:border-blue-500 outline-none transition-colors"
                />
                <button
                  onClick={() => {
                    localStorage.setItem('np_server_ip', serverIpInput);
                    toast.success("Server IP saved. Proceeding to login.");
                    setTimeout(() => window.location.reload(), 500);
                  }}
                  className="h-12 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs uppercase tracking-wider transition-colors"
                >
                  Connect
                </button>
              </div>

              <div className="relative flex items-center justify-center py-2">
                <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-slate-800"></div></div>
                <div className="relative px-4 bg-slate-900 text-[10px] font-bold text-slate-500 uppercase tracking-widest">OR</div>
              </div>

              <button
                onClick={async () => {
                  setIsScanningNetwork(true);
                  if ((window as any).electronAPI?.scanNetwork) {
                    const server = await (window as any).electronAPI.scanNetwork();
                    if (server) {
                      setServerIpInput(server.ip);
                      localStorage.setItem('np_server_ip', server.ip);
                      toast.success(`Found Server: ${server.pcName} at ${server.ip}!`);
                      setTimeout(() => window.location.reload(), 1500);
                    } else {
                      toast.error("No active servers found on the local network.");
                    }
                  }
                  setIsScanningNetwork(false);
                }}
                disabled={isScanningNetwork}
                className={`w-full h-12 rounded-xl border-2 ${isScanningNetwork ? 'border-purple-500 bg-purple-500/10 text-purple-400' : 'border-slate-700 bg-slate-950 hover:bg-slate-800 text-slate-300'} font-bold text-sm transition-all flex items-center justify-center gap-2`}
              >
                {isScanningNetwork ? (
                  <><div className="w-4 h-4 border-2 border-purple-400 border-t-transparent rounded-full animate-spin"></div> Scanning LAN...</>
                ) : (
                  <><Search className="w-4 h-4" /> Scan Network Automatically</>
                )}
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  // LAYER 1: Cinematic Landing Page
  if (!visitedLanding) {
    return (
      <Suspense fallback={
        <div className="flex h-screen w-screen items-center justify-center bg-slate-900 text-white">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
        </div>
      }>
        <LandingPage
          onNext={() => setVisitedLanding(true)}
          feedbackList={feedbackList}
          setFeedbackList={setFeedbackList}
        />
      </Suspense>
    );
  }

  // LAYER 2: License Activation Security Card (SERVER ONLY)
  if (appMode === 'server' && !isActivated) {
    return (
      <>
        <style dangerouslySetInnerHTML={{ __html: themeStyles }} />
        <div className="min-h-screen flex items-center justify-center p-6 relative overflow-hidden bg-slate-50 dark:bg-[#090d16]">
          {/* Animated Glow backdrops */}
          <div className="absolute inset-0 z-0">
            <div className="absolute top-[10%] left-[20%] w-96 h-96 bg-indigo-500/10 dark:bg-purple-500/10 rounded-full blur-[100px] animate-pulse"></div>
            <div className="absolute bottom-[10%] right-[20%] w-96 h-96 bg-blue-500/10 rounded-full blur-[100px] animate-pulse" style={{ animationDelay: '2s' }}></div>
          </div>

          <div className="relative z-10 w-full max-w-md bg-white/95 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 backdrop-blur-xl shadow-xl dark:shadow-2xl animate-pop-in">

            {/* Back to product tour link */}
            <button
              onClick={() => setVisitedLanding(false)}
              className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white flex items-center gap-1.5 font-bold uppercase tracking-wider text-[10px] mb-6 transition-colors cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5 transform rotate-180" /> Back to Overview
            </button>

            <div className="flex flex-col items-center text-center mb-8">
              <div className="w-16 h-16 bg-gradient-to-tr from-indigo-600 to-blue-500 rounded-2xl flex items-center justify-center shadow-lg shadow-indigo-500/20 mb-4">
                <Key className="w-8 h-8 text-white" />
              </div>
              <h1 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">License Verification</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-2">Enter your active AUDIT WITH VASWANI serial key to authorize this machine.</p>

              {appMode === 'server' && serverIpInfo && (
                <div className="mt-4 px-4 py-2 bg-emerald-500/10 border border-emerald-500/20 rounded-lg flex flex-col items-center gap-1 animate-fade-in">
                  <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-widest flex items-center gap-1.5"><Server className="w-3 h-3" /> Server Running on this PC</div>
                  <div className="text-sm font-mono text-slate-800 dark:text-white">IP: {serverIpInfo.ip} | Port: {serverIpInfo.port}</div>
                </div>
              )}
            </div>

            <form onSubmit={handleActivateSubmit} className="space-y-6">
              <div>
                <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-2.5 block">Software Serial Key</label>
                <div className="relative">
                  <Key className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={activationInput}
                    onChange={(e) => setActivationInput(e.target.value)}
                    placeholder="XXXX-XXXX-XXXX"
                    className="w-full h-12 bg-slate-50 dark:bg-slate-950/80 border border-slate-300 dark:border-slate-700 rounded-xl pl-11 pr-4 text-sm text-slate-900 dark:text-white font-mono uppercase focus:border-indigo-500 outline-none transition-colors"
                    required
                  />
                </div>
                <div className="text-[10px] text-slate-400 mt-2 flex items-center gap-1.5 justify-center">
                  <Laptop className="w-3.5 h-3.5" /> ID: {deviceId}
                </div>
              </div>

              <button type="submit" className="w-full h-12 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm transition-all shadow-md shadow-indigo-600/20 hover:scale-[1.01] flex items-center justify-center gap-2 uppercase tracking-wider cursor-pointer">
                Activate Device <Sparkles className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </>
    );
  }

  // LAYER 3: Secure Login Gateway Card
  if (!isAuthenticated) {
    return (
      <>
        <style dangerouslySetInnerHTML={{ __html: themeStyles }} />
        <div className="min-h-screen flex items-center justify-center p-6 relative overflow-hidden bg-slate-50 dark:bg-[#090d16]">
          {/* Ambient Mesh Spots */}
          <div className="absolute inset-0 z-0">
            <div className="absolute top-[20%] right-[10%] w-[450px] h-[450px] bg-blue-600/5 rounded-full blur-[120px] animate-pulse"></div>
            <div className="absolute bottom-[20%] left-[10%] w-[450px] h-[450px] bg-emerald-600/5 rounded-full blur-[120px] animate-pulse" style={{ animationDelay: '3s' }}></div>
          </div>

          <div className="relative z-10 w-full max-w-md bg-white/95 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 backdrop-blur-xl shadow-xl dark:shadow-2xl animate-pop-in">
            <div className="flex justify-end w-full mb-6">
              <button
                type="button"
                onClick={async () => {
                  toast.warning('Reset installation and clear activation?', {
                    action: {
                      label: 'Confirm Reset',
                      onClick: async () => {
                        try {
                          const res = await safeApiFetch('/api/reset-license', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ deviceId })
                          });
                          const data = await res.json().catch(() => ({}));
                          if (!res.ok || !data.success) {
                            toast.error(data.error || 'License reset failed.');
                            return;
                          }
                          if (!data.cloudReleased) alert(data.message);
                        } catch {
                          toast.error('Could not reach the local server. License was not reset.');
                          return;
                        }
                        localStorage.clear();
                        sessionStorage.clear();
                        if ((window as any).electronAPI?.setAppMode) await (window as any).electronAPI.setAppMode('server');
                        window.location.reload();
                      }
                    }
                  });
                }}
                className="text-red-500 hover:text-red-600 dark:text-red-400 dark:hover:text-red-300 flex items-center gap-1.5 font-bold uppercase tracking-wider text-[9px] transition-colors cursor-pointer"
              >
                <Key className="w-3 h-3" /> Reset License
              </button>
            </div>
            <div className="flex flex-col items-center text-center mb-8">
              <div className="w-16 h-16 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl flex items-center justify-center overflow-hidden mb-4 shadow-xs">
                <img src="./logo.png" alt="Logo" className="w-10 h-10 object-contain dark:invert-0" />
              </div>
              <h1 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">AUDIT WITH VASWANI</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-1">Enterprise-grade offline reporting deck.</p>

              {appMode === 'server' && serverIpInfo && (
                <div className="mt-4 px-4 py-2 bg-emerald-500/10 border border-emerald-500/20 rounded-lg flex flex-col items-center gap-1 animate-fade-in">
                  <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-widest flex items-center gap-1.5"><Server className="w-3 h-3" /> Server Running on this PC</div>
                  <div className="text-sm font-mono text-slate-800 dark:text-white">IP: {serverIpInfo.ip} | Port: {serverIpInfo.port}</div>
                </div>
              )}
              {appMode === 'client' && (
                <div className={`mt-4 px-4 py-2 border rounded-lg flex flex-col items-center gap-1 animate-fade-in ${isServerOffline ? 'bg-rose-500/10 border-rose-500/20' : 'bg-emerald-500/10 border-emerald-500/20'}`}>
                  <div className={`text-[10px] font-bold uppercase tracking-widest flex items-center gap-1.5 ${isServerOffline ? 'text-rose-500' : 'text-emerald-600'}`}>
                    {isServerOffline ? <AlertCircle className="w-3 h-3" /> : <Server className="w-3 h-3" />}
                    {isServerOffline ? 'Server Offline (Check Connection)' : 'Server Online & Reachable'}
                  </div>
                  <div className="text-sm font-mono text-slate-800 dark:text-white">Target IP: {getApiHost()}</div>
                </div>
              )}
            </div>

            <form onSubmit={handleLoginSubmit} className="space-y-6">
              <div>
                <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-2.5 block">Username</label>
                <div className="relative">
                  <Users className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Enter username"
                    className="w-full h-12 bg-slate-50 dark:bg-slate-950/80 border border-slate-300 dark:border-slate-700 rounded-xl pl-11 pr-4 text-sm text-slate-900 dark:text-white focus:border-indigo-500 outline-none transition-colors"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-2.5 block">Security Password</label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full h-12 bg-slate-50 dark:bg-slate-950/80 border border-slate-300 dark:border-slate-700 rounded-xl pl-11 pr-4 text-sm text-slate-900 dark:text-white focus:border-indigo-500 outline-none transition-colors"
                    required
                  />
                </div>
              </div>

              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                  />
                  Remember login key
                </label>
                <button
                  type="button"
                  onClick={() => setShowIpConfig(!showIpConfig)}
                  className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline font-bold uppercase tracking-wider"
                >
                  Configure Server
                </button>
              </div>

              {showIpConfig && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 animate-in fade-in slide-in-from-top-2 duration-300">
                  <label className="text-[9px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest block">Offline Database Server IP</label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Server className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                      <input
                        type="text"
                        value={serverIpInput}
                        onChange={(e) => setServerIpInput(e.target.value)}
                        className="w-full h-9 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg pl-9 pr-3 text-xs text-slate-900 dark:text-white outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => { safeSetItem('np_server_ip', serverIpInput.trim(), true); toast.success("Database IP updated!"); }}
                      className="px-3 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-lg uppercase tracking-wider"
                    >
                      Save
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                className="w-full h-12 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm transition-all shadow-md shadow-indigo-600/20 hover:scale-[1.01] flex items-center justify-center gap-2 uppercase tracking-wider cursor-pointer"
              >
                Authenticate Session <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </>
    );
  }

  // LAYER 3.5: Splash Screen (Displays AFTER successful login)
  if (showSplash) {
    return <Splash themeStyles={themeStyles} onComplete={handleSplashComplete} />;
  }

  // Audit workbench and GST Notices run full screen: no side menu bar
  if (appRoute === 'depreciation' || appRoute === 'clause44' || appRoute === 'gst-notices') {
    return (
      <>
        <style dangerouslySetInnerHTML={{ __html: themeStyles }} />
        <Suspense fallback={null}>
          {appRoute === 'depreciation' && <DepreciationModule onBack={() => setAppRoute('audit')} />}
          {appRoute === 'clause44' && <TaxAuditClause44 onBack={() => setAppRoute('audit')} />}
          {appRoute === 'gst-notices' && <GstNoticesDashboard onBack={() => setAppRoute('notices')} />}
        </Suspense>
      </>
    );
  }

  // LAYER 4 & 5: Bridges decoupled to standalone Excel workflows
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: themeStyles }} />
      <AppShell
        appRoute={appRoute}
        setAppRoute={navigateFromSidebar}
        returnsTab={returnsInitialTab}
        setReturnsTab={setReturnsTabGuarded}
        companyName={companyName}
        setCompanyName={setCompanyName}
        financialYear="2026-27"
        loginUser={loginUser}
        userName={userName}
        userDesignation={userDesignation}
        userDepartment={userDepartment}
        networkDiagnostics={networkDiagnostics}
        serverIpInfo={serverIpInfo}
        appMode={appMode}
        isAdmin={isAdmin}
        onOpenAdmin={() => setShowAdmin(!showAdmin)}
        onOpenHistory={() => setIsHistoryOpen(true)}
        onOpenGDrive={() => setIsGDriveConnectOpen(true)}
        onOpenUserGuide={() => {
          let targetModule = 'intro';
          if (appRoute === 'dashboard') targetModule = 'dashboard';
          else if (appRoute === 'consolidation') targetModule = 'consolidation';
          else if (appRoute === 'reco') targetModule = 'reco';
          else if (appRoute === 'tally') targetModule = 'tally';
          else if (appRoute === 'tally-direct') targetModule = 'tally-direct';
          else if (appRoute === 'tracker') targetModule = 'tracker';
          else if (appRoute === 'returns') targetModule = 'returns';
          else if (appRoute === 'fin-statements') targetModule = 'fin-statements';
          else if (appRoute === 'gstin-scan') targetModule = 'gstin-scan';
          else if (appRoute === 'tds-reco') targetModule = 'tds-reco';
          else if (appRoute === 'cma') targetModule = 'cma';
          else if (appRoute === 'voucher-reclass') targetModule = 'voucher-reclass';

          setGuideActiveModule(targetModule);
          setShowUserGuide(true);
        }}
        onLogout={handleLogout}
      >
        <div className="relative">
          {/* ROTATING AMBIENT GLOW BACKDROPS */}
          <div className="absolute inset-0 z-0 pointer-events-none">
            <div className="absolute top-[10%] left-[15%] w-[450px] h-[450px] bg-blue-600/10 rounded-full blur-[140px] animate-pulse"></div>
            <div className="absolute bottom-[15%] right-[15%] w-[450px] h-[450px] bg-emerald-600/10 rounded-full blur-[140px] animate-pulse" style={{ animationDelay: '3s' }}></div>
          </div>

          {appRoute === 'hub' && (
            <div className="w-full animate-slow-reveal relative">

              {/* Ambient Luminous Gradient Mesh */}
              <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[920px] h-[280px] bg-gradient-to-b from-blue-100/40 via-slate-100/30 to-transparent blur-3xl pointer-events-none -z-10 rounded-full opacity-70" />

              {activeCategoryCard === null ? (
                <CommandHub
                  userName={userName || loginUser || undefined}
                  designation={userDesignation || undefined}
                  department={userDepartment || undefined}
                  counts={complianceCounts}
                  onNavigate={(route) => {
                    if (route === 'reco') setMode('input');
                    setAppRoute(route as AppRoute);
                  }}
                  onOpenDrill={(drill) => (drill === 'audit' ? setAppRoute('audit') : setActiveCategoryCard(drill))}
                />
              ) : (
                /* SELECTED CATEGORY CARD DRILL-DOWN VIEW */
                <div className="space-y-6 animate-fadeIn">

                  {/* BACK NAVIGATION BAR (Hidden on Suite 01 which has its own Executive Floating Capsule) */}
                  {activeCategoryCard !== 'reco' && (
                    <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                      <button
                        onClick={() => setActiveCategoryCard(null)}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-all border border-slate-200 shadow-xs hover:scale-[1.02]"
                      >
                        <ArrowLeft className="w-4 h-4 text-indigo-600" />
                        <span>← Back to All Suites</span>
                      </button>

                      <div className="text-xs text-slate-500 font-mono">
                        Active Suite: <span className="text-indigo-700 font-bold uppercase">{activeCategoryCard}</span>
                      </div>
                    </div>
                  )}

                  {/* RETURNS PREPARATION & FILING SUITE DRILL-DOWN (5 DEDICATED CARDS) */}
                  {activeCategoryCard === 'returns' && (
                    <div className="space-y-4">
                      {/* Header: back and title on the left, badge on the right (same as the Statutory workbench) */}
                      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-xs px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div>
                            <h3 className="text-lg font-semibold text-slate-900">Returns preparation &amp; filing</h3>
                            <p className="text-xs text-slate-500">GSTR-3B, GSTR-1, IMS, 2B download, FY matrix and tracking</p>
                          </div>
                        </div>
                        <span className="text-[11px] font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-full">Suite 03 · 8 modules</span>
                      </div>

                      {/* Module cards: flat, one icon, one title, one line */}
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {[
                          { key: 'working3b', title: 'GSTR-3B working sheet', desc: 'Monthly tax computation, Table 3.1 and Table 4 set-off, and GSTN portal JSON.', icon: Calculator, tile: 'bg-indigo-50 text-indigo-600', tab: 'working3b' },
                          { key: 'gstr1_working', title: 'GSTR-1 working sheet', desc: 'Outward supplies computation, HSN and document summary, and 3B auto-fill.', icon: ArrowUpRight, tile: 'bg-sky-50 text-sky-700', tab: 'gstr1_working' },
                          { key: 'ims2b', title: 'GST IMS and 2B manager', desc: 'Accept, reject or mark pending inward invoices across many clients.', icon: Sparkles, tile: 'bg-violet-50 text-violet-700', tab: 'ims2b' },
                          { key: 'gstr2b', title: 'GSTR-2B downloader', desc: '12-month autonomous download loop with local SQLite persistence.', icon: DownloadCloud, tile: 'bg-emerald-50 text-emerald-700', tab: 'gstr2b_downloader' },
                          { key: 'gstr1dl', title: 'GSTR-1 12-month downloader', desc: 'Single-login outward sales download and a 12-sheet summary Excel.', icon: DownloadCloud, tile: 'bg-cyan-50 text-cyan-700', tab: 'gstr1_downloader' },
                          { key: 'gstr3bdl', title: 'GSTR-3B downloader', desc: 'Portal download of monthly GSTR-3B returns for the selected client and financial year.', icon: DownloadCloud, tile: 'bg-blue-50 text-blue-700', tab: 'gstr3b_downloader' },
                          { key: 'matrix', title: '12-month FY matrix', desc: 'April to March comparative tax matrix, ITC claims and cash outflow trend.', icon: Table, tile: 'bg-amber-50 text-amber-700', tab: 'matrix' },
                          { key: 'tracker', title: 'Returns tracker', desc: 'Filing calendar, deadline alerts and late fees, with a jump into working.', icon: CalendarClock, tile: 'bg-rose-50 text-rose-600', tab: 'returns_tracking' },
                        ].map((m, idx) => {
                          const Icon = m.icon;
                          return (
                            <motion.button {...cardReveal(idx)}
                              key={m.key}
                              type="button"
                              onClick={() => {
                                setAppRoute('returns', () => setReturnsInitialTab(m.tab as any));
                              }}
                              className="relative text-left bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm rounded-xl p-4 flex flex-col gap-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                            >
                              <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${m.tile}`}>
                                <Icon className="w-4 h-4" aria-hidden="true" />
                              </div>
                              <div>
                                <p className="text-sm font-medium text-slate-900 leading-snug">{m.title}</p>
                                <p className="text-xs text-slate-500 leading-relaxed mt-0.5">{m.desc}</p>
                              </div>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* CARD 8 DRILL-DOWN: WIP SUITE (WITH BANK CMA CREDIT & RATIOS) */}
                  {activeCategoryCard === 'wip' && (
                    <div className="space-y-4">
                      {/* Header: back and title on the left, badge on the right (same as the Statutory workbench) */}
                      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-xs px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div>
                            <h3 className="text-lg font-semibold text-slate-900">Work in progress</h3>
                            <p className="text-xs text-slate-500">Practice control, GSTIN audit, returns tracking, financial reports and bank CMA</p>
                          </div>
                        </div>
                        <span className="text-[11px] font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-full">Suite 08 · 9 modules</span>
                      </div>

                      {/* Module cards: flat, one icon, one title, one line */}
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {[
                          { key: 'dashboard', title: 'Practice dashboard', desc: 'Manage client lists, track filing due dates and back up database tables.', icon: Users, tile: 'bg-indigo-50 text-indigo-600', locked: moduleConfig['Dashboard'] === 0, open: () => setAppRoute('dashboard') },
                          { key: 'gstin', title: 'GSTIN smart scanner', desc: 'Run duplicate and wrong-GSTIN checks and review matching rules.', icon: Search, tile: 'bg-sky-50 text-sky-700', locked: false, open: () => setAppRoute('gstin-scan') },
                          { key: 'tracker', title: 'GSTR-2B and 3B tracker', desc: 'Invoice-wise 2B matching and monthly GSTR-3B summary analysis.', icon: Search, tile: 'bg-violet-50 text-violet-700', locked: moduleConfig['Tracker'] === 0, open: () => setAppRoute('tracker') },
                          { key: 'finstatements', title: 'Financial statements engine', desc: 'Balance sheet, P&L and cash flow, compliant with the Companies Act.', icon: FileSpreadsheet, tile: 'bg-emerald-50 text-emerald-700', locked: moduleConfig['FinStatements'] === 0, open: () => setAppRoute('fin-statements') },
                          { key: 'cma', title: 'CMA data and project report', desc: 'Credit monitoring arrangement reports and amortisation schedules.', icon: FileSpreadsheet, tile: 'bg-amber-50 text-amber-700', locked: false, open: () => setAppRoute('cma') },
                          { key: 'reclass', title: 'Voucher re-classifier', desc: 'Batch reclassify Tally voucher entries from one ledger to another in one click.', icon: ArrowRightLeft, tile: 'bg-rose-50 text-rose-600', locked: false, open: () => setAppRoute('voucher-reclass') },
                          { key: 'bankcma', title: 'Bank CMA credit and ratios', desc: 'Extract Tally TB, normalise to CMA standards, 10 ratios and Tandon Method II MPBF.', icon: Calculator, tile: 'bg-teal-50 text-teal-700', locked: false, open: () => setAppRoute('bank-cma') },
                        ].map((m, idx) => {
                          const Icon = m.icon;
                          return (
                            <motion.button {...cardReveal(idx)}
                              key={m.key}
                              type="button"
                              onClick={() => !m.locked && m.open()}
                              aria-disabled={m.locked || undefined}
                              className="relative text-left bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm rounded-xl p-4 flex flex-col gap-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 aria-disabled:opacity-60 aria-disabled:cursor-not-allowed"
                            >
                              <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${m.tile}`}>
                                <Icon className="w-4 h-4" aria-hidden="true" />
                              </div>
                              <div>
                                <p className="text-sm font-medium text-slate-900 leading-snug">{m.title}</p>
                                <p className="text-xs text-slate-500 leading-relaxed mt-0.5">{m.desc}</p>
                              </div>
                              {m.locked && <Lock className="absolute top-3 right-3 w-3.5 h-3.5 text-rose-500" aria-label="Disabled" />}
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* CARD 1 DRILL-DOWN: EXECUTIVE FROSTED GLASS DECK (SUITE 01) */}
                  {activeCategoryCard === 'reco' && (
                    <div className="relative w-full rounded-3xl overflow-hidden border border-slate-200/80 dark:border-slate-800/80 bg-white/75 dark:bg-slate-900/80 backdrop-blur-xl shadow-xl p-4 md:p-5 space-y-4 transition-all">
                      
                      {/* Top Gradient Accent Scrim */}
                      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald-500 via-indigo-600 to-violet-500 z-10" />

                      {/* 🌐 Subtle Financial Blueprint Grid (Matching Command Hub) */}
                      <div
                        className="pointer-events-none absolute inset-0 z-0 [mask-image:radial-gradient(ellipse_at_center,black_45%,transparent_92%)]"
                        style={{
                          backgroundImage: `
                            linear-gradient(to right, rgba(148, 163, 184, 0.08) 1px, transparent 1px),
                            linear-gradient(to bottom, rgba(148, 163, 184, 0.08) 1px, transparent 1px),
                            radial-gradient(circle, rgba(100, 116, 139, 0.22) 1px, transparent 1px)
                          `,
                          backgroundSize: "36px 36px, 36px 36px, 18px 18px",
                        }}
                        aria-hidden="true"
                      />

                      {/* 🔮 Soft Breathing Ambient Glow Backdrops */}
                      <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden" aria-hidden="true">
                        <div className="absolute -top-[10%] left-[15%] w-[520px] h-[340px] rounded-full bg-emerald-500/10 dark:bg-emerald-500/15 blur-[130px] animate-pulse" />
                        <div className="absolute -bottom-[10%] right-[10%] w-[480px] h-[320px] rounded-full bg-indigo-500/10 dark:bg-indigo-500/15 blur-[130px]" />
                      </div>

                      {/* 1. TOP FLOATING EXECUTIVE CAPSULE */}
                      <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-slate-800/70">
                        {/* Left: Back Pill + Suite Title */}
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setActiveCategoryCard(null)}
                            className="group/back inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-white/90 dark:bg-slate-800/90 hover:bg-white dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all border border-slate-200/80 dark:border-slate-700/80 shadow-2xs hover:shadow-xs hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
                          >
                            <ArrowLeft className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 group-hover/back:-translate-x-0.5 transition-transform" />
                            <span>Central Hub</span>
                          </button>

                          <span className="text-slate-300 dark:text-slate-700 select-none">·</span>

                          <div className="flex items-center gap-2.5">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25 shadow-2xs">
                              <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              Suite 01
                            </span>
                            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
                              Reconciliation Engine Hub
                            </h2>
                          </div>
                        </div>

                        {/* Right: Real-time Badges */}
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50/90 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-semibold shadow-2xs">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            <span>±₹2.00 Tol Active</span>
                          </div>
                          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-violet-50/90 dark:bg-violet-950/60 border border-violet-200/80 dark:border-violet-800/60 text-violet-800 dark:text-violet-300 text-[11px] font-semibold shadow-2xs">
                            <span className="w-1.5 h-1.5 rounded-full bg-violet-500 animate-pulse" />
                            <span>TDS Rules IT Act 2025</span>
                          </div>
                          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50/90 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/60 text-indigo-800 dark:text-indigo-300 text-[11px] font-semibold shadow-2xs">
                            <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                            <span>Audit Trail: Enabled</span>
                          </div>
                        </div>
                      </div>

                      {/* 2. SUBTITLE / 1-LINER EXECUTIVE CONTEXT */}
<div className="relative z-10 flex flex-col gap-2">
                      <p className="relative z-10 text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-snug font-medium max-w-3xl">
                        Enterprise matching matrix for multi-branch sales/purchase registers, automated GSTR-2B tolerance cascade, Form 26Q TRACES cross-examination, and direct supplier dispute resolution.
                      </p>

                      <motion.div
                        initial={{ opacity: 0, y: 24 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true }}
                        transition={{ duration: 0.6, delay: 0 }}
                        className="relative z-10 flex flex-col lg:flex-row gap-2 items-center"
                      >
                        <motion.div
                          initial={{ opacity: 0, x: -20 }}
                          whileInView={{ opacity: 1, x: 0 }}
                          viewport={{ once: true }}
                          transition={{ duration: 0.6, delay: 0.2 }}
                          className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                        >
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/40">Module 1.1 • Flagship</span>
                          <p className="text-xs text-slate-800 dark:text-slate-100 mt-1 leading-snug line-clamp-1">High-performance matching engine for GSTR-2B vs Purchase Register with automated rounding tolerance, fuzzy matching &amp; CDNR debit note parsing.</p>
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100">PR vs 2B Auto</span>
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100">CDNR / Debit Notes</span>
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100">Rule 88D Ready</span>
                          </div>
                        </motion.div>
                        <motion.div
                          onClick={() => { if (moduleConfig['RecoEngine'] !== 0) { setAppRoute('reco', () => { setMode(null); setStep('upload'); }); } }}
                          initial={{ opacity: 0, scale: 0.9 }}
                          whileInView={{ opacity: 1, scale: 1 }}
                          viewport={{ once: true }}
                          transition={{ duration: 0.5, delay: 0.3, y: { duration: 3.5, repeat: Infinity, ease: 'easeInOut', delay: 0 } }}
                          animate={{ y: [0, -6, 0] }}
                          whileHover={{ y: -10, scale: 1.05 }}
                          whileTap={{ scale: 0.97 }}
                          style={{ animationDelay: '0s' }}
                          className="group lg:w-[250px] shrink-0 cursor-pointer rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md shadow-xl hover:shadow-2xl transition-shadow duration-300 p-3 flex items-center justify-between gap-3 hover:border-emerald-500/70"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <motion.div whileHover={{ rotate: 360 }} transition={{ duration: 0.7 }} className="w-9 h-9 rounded-lg shrink-0 flex items-center justify-center bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200/80 dark:border-emerald-800/60 text-emerald-600 dark:text-emerald-400">
                              <ShieldCheck className="w-4 h-4" />
                            </motion.div>
                            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50 leading-tight">01. GST Reconciliation Engine</h3>
                          </div>
                          <span className="shrink-0 flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                            Launch
                            <ArrowRight className="w-3 h-3 group-hover:translate-x-1 transition-transform" />
                          </span>
                        </motion.div>
                      </motion.div>

                      <motion.div
                        initial={{ opacity: 0, y: 24 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true }}
                        transition={{ duration: 0.6, delay: 0.15 }}
                        className="relative z-10 flex flex-col lg:flex-row gap-2 items-center"
                      >
                        <motion.div
                          initial={{ opacity: 0, x: -20 }}
                          whileInView={{ opacity: 1, x: 0 }}
                          viewport={{ once: true }}
                          transition={{ duration: 0.6, delay: 0.35 }}
                          className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                        >
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/40">Module 1.2 • Synthesis</span>
                          <p className="text-xs text-slate-800 dark:text-slate-100 mt-1 leading-snug line-clamp-1">Merge decentralized multi-branch sales &amp; purchase registers into a single standardized master compliance sheet with automated header detection.</p>
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100">12-Month Consolidation</span>
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100">Clean Excel</span>
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100">Head-Office Ready</span>
                          </div>
                        </motion.div>
                        <motion.div
                          onClick={() => { moduleConfig['Consolidator'] !== 0 && setAppRoute('consolidation') }}
                          initial={{ opacity: 0, scale: 0.9 }}
                          whileInView={{ opacity: 1, scale: 1 }}
                          viewport={{ once: true }}
                          transition={{ duration: 0.5, delay: 0.44999999999999996, y: { duration: 3.5, repeat: Infinity, ease: 'easeInOut', delay: 0.4 } }}
                          animate={{ y: [0, -6, 0] }}
                          whileHover={{ y: -10, scale: 1.05 }}
                          whileTap={{ scale: 0.97 }}
                          style={{ animationDelay: '0.4s' }}
                          className="group lg:w-[250px] shrink-0 cursor-pointer rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md shadow-xl hover:shadow-2xl transition-shadow duration-300 p-3 flex items-center justify-between gap-3 hover:border-indigo-500/70"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <motion.div whileHover={{ rotate: 360 }} transition={{ duration: 0.7 }} className="w-9 h-9 rounded-lg shrink-0 flex items-center justify-center bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200/80 dark:border-indigo-800/60 text-indigo-600 dark:text-indigo-400">
                              <Database className="w-4 h-4" />
                            </motion.div>
                            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50 leading-tight">02. GST Data Consolidator</h3>
                          </div>
                          <span className="shrink-0 flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                            Start
                            <ArrowRight className="w-3 h-3 group-hover:translate-x-1 transition-transform" />
                          </span>
                        </motion.div>
                      </motion.div>

                      <motion.div
                        initial={{ opacity: 0, y: 24 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true }}
                        transition={{ duration: 0.6, delay: 0.3 }}
                        className="relative z-10 flex flex-col lg:flex-row gap-2 items-center"
                      >
                        <motion.div
                          initial={{ opacity: 0, x: -20 }}
                          whileInView={{ opacity: 1, x: 0 }}
                          viewport={{ once: true }}
                          transition={{ duration: 0.6, delay: 0.5 }}
                          className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                        >
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 border border-violet-200/60 dark:border-violet-800/40">Module 1.3 • Direct Tax</span>
                          <p className="text-xs text-slate-800 dark:text-slate-100 mt-1 leading-snug line-clamp-1">Cross-verify Tally books expense ledgers against Form 26Q, detect short-deductions, non-deductions, and reconcile TRACES 26AS data automatically.</p>
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100">Short Deduction Scanner</span>
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100">IT Act 2025 Rules V2</span>
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100">TRACES Bridge</span>
                          </div>
                        </motion.div>
                        <motion.div
                          onClick={() => { setAppRoute('tds-reco') }}
                          initial={{ opacity: 0, scale: 0.9 }}
                          whileInView={{ opacity: 1, scale: 1 }}
                          viewport={{ once: true }}
                          transition={{ duration: 0.5, delay: 0.6, y: { duration: 3.5, repeat: Infinity, ease: 'easeInOut', delay: 0.8 } }}
                          animate={{ y: [0, -6, 0] }}
                          whileHover={{ y: -10, scale: 1.05 }}
                          whileTap={{ scale: 0.97 }}
                          style={{ animationDelay: '0.8s' }}
                          className="group lg:w-[250px] shrink-0 cursor-pointer rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md shadow-xl hover:shadow-2xl transition-shadow duration-300 p-3 flex items-center justify-between gap-3 hover:border-violet-500/70"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <motion.div whileHover={{ rotate: 360 }} transition={{ duration: 0.7 }} className="w-9 h-9 rounded-lg shrink-0 flex items-center justify-center bg-violet-50 dark:bg-violet-950/70 border border-violet-200/80 dark:border-violet-800/60 text-violet-600 dark:text-violet-400">
                              <FileSpreadsheet className="w-4 h-4" />
                            </motion.div>
                            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50 leading-tight">03. TDS Form 26Q Reconciliation</h3>
                          </div>
                          <span className="shrink-0 flex items-center gap-1 text-[11px] font-bold text-violet-600 dark:text-violet-400">
                            Open
                            <ArrowRight className="w-3 h-3 group-hover:translate-x-1 transition-transform" />
                          </span>
                        </motion.div>
                      </motion.div>
                    </div>

                  {/* 4. BOTTOM QUICK BREADCRUMB BAR (SUITE SWITCHER) */}
                      <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-3 pt-5 border-t border-slate-200/70 dark:border-slate-800/70 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 uppercase tracking-wider font-semibold">Jump to Suite:</span>
                          <button
                            type="button"
                            onClick={() => setActiveCategoryCard('collector')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/80 dark:bg-slate-800/80 hover:bg-white dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold border border-slate-200/80 dark:border-slate-700/80 shadow-2xs hover:shadow-xs transition-all hover:scale-[1.02] cursor-pointer"
                          >
                            <span>Suite 02 · Tally Connectors</span>
                            <ArrowRight className="w-3 h-3 text-slate-400" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveCategoryCard('returns')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/80 dark:bg-slate-800/80 hover:bg-white dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold border border-slate-200/80 dark:border-slate-700/80 shadow-2xs hover:shadow-xs transition-all hover:scale-[1.02] cursor-pointer"
                          >
                            <span>Suite 03 · Returns Prep &amp; 12M</span>
                            <ArrowRight className="w-3 h-3 text-slate-400" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setAppRoute('audit')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/80 dark:bg-slate-800/80 hover:bg-white dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold border border-slate-200/80 dark:border-slate-700/80 shadow-2xs hover:shadow-xs transition-all hover:scale-[1.02] cursor-pointer"
                          >
                            <span>Suite 04 · Statutory Audit</span>
                            <ArrowRight className="w-3 h-3 text-slate-400" />
                          </button>
                        </div>

                        <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                          VCAN &amp; Associates LLP • Central Reco Deck
                        </div>
                      </div>

                    </div>
                  )}

                  {/* CARD 2 DRILL-DOWN: DATA COLLECTOR */}
                  {activeCategoryCard === 'collector' && (
                    <div className="space-y-4">
                      {/* Header: back and title on the left, badge on the right (same as the Statutory workbench) */}
                      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-xs px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div>
                            <h3 className="text-lg font-semibold text-slate-900">Data collector &amp; connectors</h3>
                            <p className="text-xs text-slate-500">Fast XML parsing and direct TallyPrime data extraction</p>
                          </div>
                        </div>
                        <span className="text-[11px] font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-full">Suite 02 · 3 modules</span>
                      </div>

                      {/* Module cards: flat, one icon, one title, one line */}
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {[
                          {
                            key: 'converter',
                            title: 'Tally dual-engine Excel converter',
                            desc: 'Decode raw Tally XML files into styled Excel workbooks in 500 ms.',
                            icon: FileCode2,
                            tile: 'bg-indigo-50 text-indigo-600',
                            locked: moduleConfig['TallyConverter'] === 0,
                            open: () => setAppRoute('tally'),
                          },
                          {
                            key: 'direct',
                            title: 'Tally direct Excel import',
                            desc: 'Connect to TallyPrime and fetch ledgers and vouchers automatically.',
                            icon: Server,
                            tile: 'bg-emerald-50 text-emerald-700',
                            locked: moduleConfig['TallyDirect'] === 0,
                            open: () => setAppRoute('tally-direct'),
                          },
                          {
                            key: 'ledger',
                            title: 'Tally ledger voucher import',
                            desc: 'Pick specific ledgers and import their complete transaction details.',
                            icon: BookOpen,
                            tile: 'bg-cyan-50 text-cyan-700',
                            locked: false,
                            open: () => setAppRoute('ledger-import'),
                          },
                        ].map((m, idx) => {
                          const Icon = m.icon;
                          return (
                            <motion.button {...cardReveal(idx)}
                              key={m.key}
                              type="button"
                              onClick={() => !m.locked && m.open()}
                              aria-disabled={m.locked || undefined}
                              className="relative text-left bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm rounded-xl p-4 flex flex-col gap-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 aria-disabled:opacity-60 aria-disabled:cursor-not-allowed"
                            >
                              <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${m.tile}`}>
                                <Icon className="w-4 h-4" aria-hidden="true" />
                              </div>
                              <div>
                                <p className="text-sm font-medium text-slate-900 leading-snug">{m.title}</p>
                                <p className="text-xs text-slate-500 leading-relaxed mt-0.5">{m.desc}</p>
                              </div>
                              {m.locked && <Lock className="absolute top-3 right-3 w-3.5 h-3.5 text-rose-500" aria-label="Disabled" />}
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {/* CARD 4 DRILL-DOWN: STATUTORY AUDIT */}
                  {/* CARD 5 DRILL-DOWN: TAXATION */}
                  {activeCategoryCard === 'tax' && (
                    <div className="space-y-4">
                      {/* Header: back and title on the left, badge on the right (same as the Statutory workbench) */}
                      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-xs px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div>
                            <h3 className="text-lg font-semibold text-slate-900">Taxation &amp; calculator</h3>
                            <p className="text-xs text-slate-500">Tax liability for FY 2025-26 and FY 2026-27</p>
                          </div>
                        </div>
                        <span className="text-[11px] font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-full">Suite 05 · 1 module</span>
                      </div>

                      {/* Module cards: flat, one icon, one title, one line */}
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {[
                          { key: 'income-tax', title: 'Income tax calculator', desc: 'Compare old and new regimes, optimise deductions, and compute surcharge with marginal relief.', icon: Landmark, tile: 'bg-indigo-50 text-indigo-600', route: 'income-tax' },
                        ].map((m, idx) => {
                          const Icon = m.icon;
                          return (
                            <motion.button {...cardReveal(idx)}
                              key={m.key}
                              type="button"
                              onClick={() => setAppRoute(m.route as any)}
                              className="relative text-left bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm rounded-xl p-4 flex flex-col gap-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                            >
                              <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${m.tile}`}>
                                <Icon className="w-4 h-4" aria-hidden="true" />
                              </div>
                              <div>
                                <p className="text-sm font-medium text-slate-900 leading-snug">{m.title}</p>
                                <p className="text-xs text-slate-500 leading-relaxed mt-0.5">{m.desc}</p>
                              </div>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                </div>
              )}

            </div>
          )}

          {appRoute === 'audit' && <AuditModule onBack={() => setAppRoute('hub')} onOpenRoute={(r) => setAppRoute(r)} />}
          {appRoute === 'dashboard' && <ClientDashboard onBack={() => setAppRoute('hub')} />}

          {appRoute === 'consolidation' && <Consolidation onBack={() => setAppRoute('hub')} />}

          {appRoute === 'tally' && <TallyConverter onBack={() => setAppRoute('hub')} />}

          {appRoute === 'tally-direct' && <TallyDirectImport onBack={() => setAppRoute('hub')} />}

          {appRoute === 'ledger-import' && <TallyLedgerImport onBack={() => setAppRoute('hub')} />}

          {appRoute === 'returns' && (
            <ReturnsDashboard
              onBack={() => setAppRoute('hub')}
              initialTab={returnsInitialTab}
              targetClientGstin={returnsTargetClient?.gstin}
              targetClientName={returnsTargetClient?.clientName}
              targetFy={returnsTargetClient?.fy}
              targetMonth={returnsTargetClient?.month}
              initialAction={returnsTargetClient?.action}
            />
          )}



          {appRoute === 'tracker' && <GSTR2BTracker onBack={() => setAppRoute('hub')} companyName={companyName} />}

          {appRoute === 'fin-statements' && <FinancialStatements onBack={() => setAppRoute('hub')} />}

          {appRoute === 'gstin-scan' && <GstinScan onBack={() => setAppRoute('hub')} />}

          {appRoute === 'tds-reco' && <TdsReconciliation onBack={() => setAppRoute('hub')} />}

          {appRoute === 'cma' && <CmaReport onBack={() => setAppRoute('hub')} />}

          {appRoute === 'bank-cma' && <BankCmaAppraisal onBack={() => setAppRoute('hub')} />}

          {appRoute === 'voucher-reclass' && <VoucherReclassifier onBack={() => setAppRoute('hub')} />}



          {appRoute === 'monthly-audit' && <MonthlyAuditSuite onBack={() => setAppRoute('hub')} />}

          {appRoute === 'tally-xml' && (
            <Suspense fallback={
              <div className="min-h-[480px] w-full flex flex-col items-center justify-center p-12">
                <div className="flex flex-col items-center gap-3.5 max-w-sm w-full p-8 rounded-2xl bg-white border border-slate-200 shadow-sm text-center">
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-rose-600 border-t-transparent" />
                  <div className="text-xs font-bold tracking-wider text-slate-700 uppercase">Loading Suite 09...</div>
                </div>
              </div>
            }>
              <TallyXmlSuite onBack={() => setAppRoute('hub')} />
            </Suspense>
          )}

          {appRoute === 'income-tax' && (
            <Suspense fallback={
              <div className="min-h-[480px] w-full flex flex-col items-center justify-center p-12">
                <div className="flex flex-col items-center gap-3.5 max-w-sm w-full p-8 rounded-2xl bg-white/90 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 shadow-sm text-center">
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">Loading Income Tax Sandbox</div>
                    <p className="text-[11px] text-slate-500 mt-1">Initializing computation engine and tax slabs...</p>
                  </div>
                </div>
              </div>
            }>
              <IncomeTaxDashboard onBack={() => setAppRoute('hub')} />
            </Suspense>
          )}


          {appRoute === 'notices' && (
            <NoticesHub
              onBack={() => setAppRoute('hub')}
              onOpenGst={() => setAppRoute('gst-notices')}
              onOpenIncomeTax={() => setAppRoute('income-tax-notices')}
            />
          )}

          {appRoute === 'income-tax-notices' && (
            <IncomeTaxNoticesComingSoon onBack={() => setAppRoute('notices')} />
          )}

          {appRoute === 'reco' && <Reconciliation
            setAppRoute={setAppRoute} mode={mode} setMode={setMode} step={step} setStep={setStep}
            companyName={companyName} setCompanyName={setCompanyName} tolerance={tolerance} setTolerance={setTolerance}
            fuzzyStrictness={fuzzyStrictness} setFuzzyStrictness={setFuzzyStrictness} processing={processing}
            progressValue={progressValue} results={results} setResults={setResults} summary={summary} setSummary={setSummary} parsedDebitNotes={parsedDebitNotes}
            recoRunUnsaved={recoRunUnsaved} setRecoRunUnsaved={setRecoRunUnsaved}
            gstr3bData={gstr3bData}
            handleProcess={handleReconcile} handleExport={null} handleBack={() => setAppRoute('hub', () => setMode(null))}
            prMapping={prMapping}
            setPrMapping={setPrMapping}
            prFile={prFile} prDnFile={prDnFile} prCnFile={prCnFile}
            isMappingComplete={isMappingComplete}
            twoBHeaders={twoBHeaders} setTwoBHeaders={setTwoBHeaders}
            twoBMapping={twoBMapping} setTwoBMapping={setTwoBMapping}
            prDnHeaders={prDnHeaders} setPrDnHeaders={setPrDnHeaders}
            prCnHeaders={prCnHeaders} setPrCnHeaders={setPrCnHeaders}
            prDnMapping={prDnMapping} setPrDnMapping={setPrDnMapping}
            prCnMapping={prCnMapping} setPrCnMapping={setPrCnMapping}
            twoBDnFile={twoBDnFile} setTwoBDnFile={setTwoBDnFile}
            twoBDnHeaders={twoBDnHeaders} setTwoBDnHeaders={setTwoBDnHeaders}
            twoBDnMapping={twoBDnMapping} setTwoBDnMapping={setTwoBDnMapping}
            flipCdnrNotes={flipCdnrNotes} setFlipCdnrNotes={setFlipCdnrNotes}
            portalMappings={portalMappings} setPortalMappings={setPortalMappings}
            portalQueue={portalQueue} setPortalQueue={setPortalQueue}
            booksQueue={booksQueue} setBooksQueue={setBooksQueue}
            journals={journals} setJournals={setJournals}
            duplicatesRemoved={duplicatesRemoved} setDuplicatesRemoved={setDuplicatesRemoved}
            gstIssues={gstIssues} setGstIssues={setGstIssues}
            appliedGstins={appliedGstins} setAppliedGstins={setAppliedGstins}
            outputResults={outputResults} setOutputResults={setOutputResults}
            prHeaders={prHeaders} setPrHeaders={setPrHeaders}
            gstr3bFile={gstr3bFile} setGstr3bFile={setGstr3bFile}
            isPreparingPipeline={isPreparingPipeline} setIsPreparingPipeline={setIsPreparingPipeline}
            booksDrag={booksDrag} setBooksDrag={setBooksDrag}
            portalDrag={portalDrag} setPortalDrag={setPortalDrag}
            showAdvancedOptions={showAdvancedOptions} setShowAdvancedOptions={setShowAdvancedOptions}
            handleReconcile={handleReconcile}
            handleExportMonthly={handleExportMonthly}
            handleExportMonthlyDiff={handleExportMonthlyDiff}
            handleExportParty={handleExportParty}
            handleExportDebitNotes={handleExportDebitNotes}
            handleReset={handleReset}
            handlePreparePipeline={handlePreparePipeline}
            handleBooksDragOver={handleBooksDragOver}
            handleBooksDragLeave={handleBooksDragLeave}
            handleBooksDrop={handleBooksDrop}
            handlePortalDragOver={handlePortalDragOver}
            handlePortalDragLeave={handlePortalDragLeave}
            handlePortalDrop={handlePortalDrop}
            addPortalFiles={addPortalFiles}
            twoBFile={twoBFile}
          />}

        </div>
      </AppShell>

      {/* FEEDBACK MODAL */}
      {showFeedback && (
        <div className="fixed inset-0 z-[99999] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 animate-pop-in">
          <div className="bg-slate-900 border border-blue-500/30 rounded-2xl p-8 max-w-md w-full shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-blue-500 to-purple-500"></div>
            <button onClick={() => setShowFeedback(false)} className="absolute top-4 right-4 text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
            <div className="w-16 h-16 bg-blue-500/10 rounded-2xl flex items-center justify-center mb-6 border border-blue-500/20"><Star className="w-8 h-8 text-yellow-400 fill-yellow-400" /></div>
            <h2 className="text-2xl font-bold text-white mb-2">How's it going?</h2>
            <p className="text-slate-400 text-sm mb-6">You've successfully used our modules multiple times! We'd love to hear your feedback to help us improve.</p>
            <textarea className="w-full h-24 bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-blue-500 transition-colors resize-none" placeholder="Share your thoughts..."></textarea>
            <div className="flex items-center gap-3 mt-6">
              <button onClick={() => setShowFeedback(false)} className="flex-1 py-3 rounded-xl font-bold text-slate-400 hover:bg-slate-800 transition-colors">Skip</button>
              <button onClick={() => { setShowFeedback(false); toast.success('Thank you for your feedback!'); }} className="flex-1 py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-bold transition-colors">Submit CA Feedback</button>
            </div>
          </div>
        </div>
      )}



      <Suspense fallback={null}>
        <UserGuideCenter
          isOpen={showUserGuide}
          onClose={() => setShowUserGuide(false)}
          initialModule={guideActiveModule}
        />
      </Suspense>

      <GDriveConnectModal
        isOpen={isGDriveConnectOpen}
        onClose={() => setIsGDriveConnectOpen(false)}
      />

      <RecoHistoryModal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        onRestoreSession={(payload) => {
          if (payload.results) {
            setResults(payload.results);
            safeSetItem('np_reco_results', JSON.stringify(payload.results));
          }
          if (payload.summary) {
            setSummary(payload.summary);
            safeSetItem('np_reco_summary', JSON.stringify(payload.summary));
          }
          if (payload.companyName) {
            setCompanyName(payload.companyName);
            safeSetItem('np_reco_company', payload.companyName);
          }
          setStep('results');
          safeSetItem('np_reco_step', 'results');

          const modName = payload.moduleName || (payload.moduleType === 'tds-reco' ? 'TDS Audit & Reco' : 'GST 2B Reco');
          toast.success(`Restored ${modName}: ${payload.companyName || 'Company'} (${payload.financialYear || '2026-27'})`);

          if (payload.moduleType === 'tds-reco') {
            setAppRoute('tds-reco');
          } else if (payload.moduleType === 'consolidation') {
            setAppRoute('consolidation');
          } else if (payload.moduleType === 'cma') {
            setAppRoute('cma');
          } else if (payload.moduleType === 'returns') {
            setAppRoute('returns');
          } else {
            setAppRoute('reco');
          }
        }}
        onOpenConnectModal={() => setIsGDriveConnectOpen(true)}
      />

      {/* SERVER OFFLINE BLOCKER */}
      {isAuthenticated && isServerOffline && (
        <div className="fixed inset-0 z-[999999] bg-slate-950/95 backdrop-blur-md flex flex-col items-center justify-center p-4">
          <div className="w-24 h-24 bg-red-500/10 rounded-full flex items-center justify-center mb-6 animate-pulse">
            <ShieldCheck className="w-12 h-12 text-red-500" />
          </div>
          <h2 className="text-3xl font-black text-white tracking-tight mb-3 text-center">Host Server Offline</h2>
          <p className="text-slate-400 text-center max-w-md mb-8 leading-relaxed">
            Connection to the background engine has been lost. The software is temporarily locked to protect your data. It will automatically unlock as soon as the server comes back online.
          </p>
          <div className="flex items-center gap-3 bg-slate-900 px-6 py-3 rounded-full border border-slate-800">
            <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse"></div>
            <span className="text-sm font-semibold text-slate-300">Attempting to reconnect...</span>
          </div>
        </div>
      )}
    </>
  );
}
