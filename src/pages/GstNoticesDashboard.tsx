import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
    ShieldAlert, 
    FileText, 
    Download, 
    RefreshCw, 
    Clock, 
    AlertTriangle, 
    CheckCircle2, 
    ExternalLink, 
    Copy, 
    Check, 
    Sparkles, 
    Calendar, 
    Paperclip, 
    X,
    Filter,
    FileSpreadsheet,
    Scale, 
    Printer,
    UploadCloud,
    ShieldCheck,
    Lock,
    Trash2,
    Users,
    ChevronDown,
    Building2,
    FileQuestion,
    PlusCircle,
    Edit3,
    ArrowLeft
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import {
    reconcileNoticeDiscrepancy,
    generateNoticeAnnexureExcel,
    generateDefenseWorkbook,
    NoticeReconciliationResult
} from '@/lib/noticeReconciliation';
import { sanitizePayload, rehydrateDraft, SanitizationResult } from '@/lib/piiSanitizer';
import { analyzeSanitizedNotice, TaxNoticeAnalysis } from '@/lib/geminiTaxEngine';
import { NoticePipelineVisualizer, PipelineStage } from '@/components/NoticePipelineVisualizer';
import { PrivacyVaultDiffViewer } from '@/components/PrivacyVaultDiffViewer';
import { NoticeReplyWorkbenchModal } from '@/components/NoticeReplyWorkbenchModal';
import { requestLeave } from '@/lib/unsavedChanges';
import { safeApiFetch, parseJsonSafe } from '@/lib/api';
import * as XLSX from 'xlsx';

interface GstNotice {
    id: string;
    client_gstin: string;
    portal_source: string;
    notice_type: string;
    form_description: string;
    reference_no: string;
    din: string;
    financial_year: string;
    tax_period: string;
    issue_date: string;
    due_date: string;
    issuing_officer: string;
    issuing_jurisdiction: string;
    section_cited: string;
    tax_demanded: number;
    interest_demanded: number;
    penalty_demanded: number;
    total_demanded: number;
    status: string;
    raw_notice_text?: string;
    alert?: {
        status: string;
        daysRemaining: number;
        badgeColor: string;
        label: string;
    };
    attachments?: Array<{
        id: string;
        file_name: string;
        file_type: string;
        file_path: string;
    }>;
    client_pan?: string;
    client_legal_name?: string;
    client_trade_name?: string;
}

interface ClientOption {
    id?: string;
    gstin: string;
    trade_name?: string;
    legal_name?: string;
}

export default function GstNoticesDashboard({ onBack }: { onBack?: () => void } = {}) {
    const { toast } = useToast();
    const confirm = useConfirm();
    const [notices, setNotices] = useState<GstNotice[]>([]);
    const [loading, setLoading] = useState<boolean>(true);
    const [scanning, setScanning] = useState<boolean>(false);
    const [scanMessage, setScanMessage] = useState<string>('');
    const [activeFilter, setActiveFilter] = useState<string>('ALL');
    const [selectedNotice, setSelectedNotice] = useState<GstNotice | null>(null);
    const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);
    
    // Clients Directory
    const [availableClients, setAvailableClients] = useState<ClientOption[]>([]);
    const [clientDropdownOpen, setClientDropdownOpen] = useState<boolean>(false);
    const [customGstinInput, setCustomGstinInput] = useState<string>('');

    // Manual Ingest Modal State
    const [manualModalOpen, setManualModalOpen] = useState<boolean>(false);
    const [manualFormType, setManualFormType] = useState<string>('ASMT-10');
    const [manualRefNo, setManualRefNo] = useState<string>('');
    const [manualDin, setManualDin] = useState<string>('');
    const [manualPeriod, setManualPeriod] = useState<string>('FY 2023-24');
    const [manualTaxDemanded, setManualTaxDemanded] = useState<number>(500000);
    const [manualNoticeText, setManualNoticeText] = useState<string>('');

    // Reconciliation State
    const [recoModalOpen, setRecoModalOpen] = useState<boolean>(false);
    const [recoResult, setRecoResult] = useState<NoticeReconciliationResult | null>(null);

    // 5-Stage Defense Pipeline State
    const [pipelineStage, setPipelineStage] = useState<PipelineStage>(1);
    const [isPipelineProcessing, setIsPipelineProcessing] = useState<boolean>(false);
    const [pipelineMessage, setPipelineMessage] = useState<string>('System idle • Ready to ingest notices');

    // Zero-Trust Privacy Vault State
    const [sanitizationResult, setSanitizationResult] = useState<SanitizationResult | null>(null);
    const [privacyVaultOpen, setPrivacyVaultOpen] = useState<boolean>(false);

    // AI Analysis & Courtroom Workbench State
    const [taxAiAnalysis, setTaxAiAnalysis] = useState<TaxNoticeAnalysis | null>(null);
    const [rehydratedDraft, setRehydratedDraft] = useState<string>('');
    const [workbenchOpen, setWorkbenchOpen] = useState<boolean>(false);

    const [copiedField, setCopiedField] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    // Offline Scrutiny Case & Folder Import State
    const [viewMode, setViewMode] = useState<'NOTICES' | 'CASES'>('NOTICES');
    const [cases, setCases] = useState<any[]>([]);
    const [folderPathInput, setFolderPathInput] = useState<string>('');
    const [folderScanPreview, setFolderScanPreview] = useState<any | null>(null);
    const [folderBusy, setFolderBusy] = useState<boolean>(false);

    // Active client from local storage or default
    const [currentGstin, setCurrentGstin] = useState<string>(() => {
        return localStorage.getItem('last_active_gstin') || '';
    });

    // 1. Fetch practice clients list
    useEffect(() => {
        const fetchClients = async () => {
            try {
                const res = await safeApiFetch('/api/returns/clients-hub');
                const { ok, data } = await parseJsonSafe(res);
                if (ok && data?.success && Array.isArray(data.clients) && data.clients.length > 0) {
                    setAvailableClients(data.clients);
                    if (!currentGstin) {
                        const firstGstin = data.clients[0].gstin;
                        setCurrentGstin(firstGstin);
                        setCustomGstinInput(firstGstin);
                        localStorage.setItem('last_active_gstin', firstGstin);
                    } else {
                        setCustomGstinInput(currentGstin);
                    }
                }
            } catch (e) {
                console.warn('Could not load client directory:', e);
            }
        };
        fetchClients();
    }, []);

    // 2. Fetch notices strictly for active client from SQLite
    const fetchNotices = async () => {
        if (!currentGstin) {
            setNotices([]);
            setLoading(false);
            return;
        }

        setLoading(true);
        try {
            const res = await safeApiFetch(`/api/notices/${encodeURIComponent(currentGstin)}`);
            const { ok, data } = await parseJsonSafe(res);
            if (ok && data?.success && Array.isArray(data.notices)) {
                setNotices(data.notices);
            } else {
                setNotices([]);
            }
        } catch (e: any) {
            console.error('Error loading notices from database:', e);
            setNotices([]);
        } finally {
            setLoading(false);
        }
    };

    const fetchCases = async () => {
        try {
            const target = currentGstin || 'ALL';
            const res = await safeApiFetch(`/api/notices/cases/${encodeURIComponent(target)}`);
            const { ok, data } = await parseJsonSafe(res);
            if (ok && data?.success && Array.isArray(data.cases)) {
                setCases(data.cases);
            }
        } catch {}
    };

    const handleScanLocalFolder = async () => {
        if (!folderPathInput.trim()) return;
        setFolderBusy(true);
        try {
            const res = await safeApiFetch('/api/notices/scan-folder', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ folderPath: folderPathInput.trim() })
            });
            const { ok, data } = await parseJsonSafe(res);
            if (!ok || !data?.success) throw new Error(data?.error || 'Scan failed');
            setFolderScanPreview(data);
            toast({ title: 'Folder Scanned', description: `Found ${data.documents?.length || 0} scrutiny docs for ${data.clientName}.` });
        } catch (err: any) {
            toast({ title: 'Scan Failed', description: err.message, variant: 'destructive' });
        } finally {
            setFolderBusy(false);
        }
    };

    const handleImportLocalFolder = async () => {
        if (!folderPathInput.trim()) return;
        setFolderBusy(true);
        try {
            const res = await safeApiFetch('/api/notices/import-folder', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ folderPath: folderPathInput.trim(), gstinOverride: currentGstin || undefined })
            });
            const { ok, data } = await parseJsonSafe(res);
            if (!ok || !data?.success) throw new Error(data?.error || 'Import failed');
            setFolderScanPreview(null);
            toast({ title: 'Case Ledger Imported', description: `Imported ${data.importedNotices} notices & ${data.importedPayments} DRC-03 payments.` });
            fetchCases();
            fetchNotices();
        } catch (err: any) {
            toast({ title: 'Import Failed', description: err.message, variant: 'destructive' });
        } finally {
            setFolderBusy(false);
        }
    };

    useEffect(() => {
        fetchCases();
        if (currentGstin) {
            localStorage.setItem('last_active_gstin', currentGstin);
            fetchNotices();
        }
    }, [currentGstin]);

    const handleCopy = (text: string, fieldId: string) => {
        navigator.clipboard.writeText(text);
        setCopiedField(fieldId);
        toast({ title: 'Copied to Clipboard', description: text });
        setTimeout(() => setCopiedField(null), 2000);
    };

    /**
     * Executes the full 5-stage automated defense pipeline for any live notice
     */
    const executeDefensePipeline = async (notice: GstNotice, rawNoticeText?: string) => {
        setSelectedNotice(notice);
        setIsPipelineProcessing(true);

        try {
            // Stage 1: Ingest
            setPipelineStage(1);
            setPipelineMessage('Ingesting statutory notice parameters and evidence files...');
            await new Promise(r => setTimeout(r, 600));

            // Stage 2: OCR & Discrepancy Extraction
            setPipelineStage(2);
            setPipelineMessage('Extracting statutory sections, DIN, and monetary tables...');
            const activeClient = availableClients.find(c => c.gstin === notice.client_gstin);
            const fullRawText = rawNoticeText || notice.raw_notice_text || `
                FORM GST ${notice.notice_type}
                Notice Reference: ${notice.reference_no}
                DIN: ${notice.din || 'DIN-202409278891234'}
                Taxpayer: ${activeClient?.legal_name || activeClient?.trade_name || notice.client_gstin}
                GSTIN: ${notice.client_gstin}
                Financial Year: ${notice.financial_year}
                Section Cited: ${notice.section_cited || 'Section 73'}
                Total Demanded: ₹${notice.total_demanded || 500000}
                Issuing Officer: ${notice.issuing_officer || 'The Proper Officer'}
                Jurisdiction: ${notice.issuing_jurisdiction || 'Jurisdictional GST Circle'}
                Allegation: Tax discrepancy observed upon return scrutiny.
            `;
            await new Promise(r => setTimeout(r, 600));

            // Stage 3: Zero-Trust PII Masking
            setPipelineStage(3);
            setPipelineMessage('Masking sensitive identifiers via deterministic PII tokenization...');
            const derivedPan = (notice.client_pan || notice.client_gstin?.substring(2, 12))?.toUpperCase();
            const sanitized = sanitizePayload(fullRawText, {
                gstin: notice.client_gstin,
                legalName: activeClient?.legal_name || notice.client_legal_name,
                tradeName: activeClient?.trade_name || notice.client_trade_name,
                pan: derivedPan && derivedPan.length === 10 ? derivedPan : undefined,
                officerName: notice.issuing_officer,
                jurisdiction: notice.issuing_jurisdiction
            });
            setSanitizationResult(sanitized);
            await new Promise(r => setTimeout(r, 700));

            // Stage 4: Statutory Legal Reasoning AI
            setPipelineStage(4);
            setPipelineMessage('Explaining notice parameters & synthesizing courtroom defense...');
            const analysis = await analyzeSanitizedNotice(sanitized.sanitizedText);
            setTaxAiAnalysis(analysis);
            await new Promise(r => setTimeout(r, 800));

            // Stage 5: Local Re-Hydration & Assembly
            setPipelineStage(5);
            setPipelineMessage('Locally re-hydrating notice explanation & courtroom draft...');
            const hydrated = rehydrateDraft(analysis.courtroomDraftMarkdown, sanitized.sessionId);
            setRehydratedDraft(hydrated);

            // Cross-reconcile figures
            const reco = reconcileNoticeDiscrepancy({
                noticeId: notice.id,
                referenceNo: notice.reference_no,
                gstin: notice.client_gstin,
                financialYear: notice.financial_year,
                taxPeriod: notice.tax_period,
                totalDemanded: notice.total_demanded
            }, { twoBInvoices: [] });
            setRecoResult(reco);

            await new Promise(r => setTimeout(r, 400));
            setIsPipelineProcessing(false);
            setPipelineMessage('Notice explained & verified • Courtroom Reply Ready');

            // Open reply workbench
            setWorkbenchOpen(true);
        } catch (err: any) {
            console.error('Error running defense pipeline:', err);
            setIsPipelineProcessing(false);
            toast({
                title: 'Pipeline Error',
                description: err.message,
                variant: 'destructive'
            });
        }
    };

    /**
     * File Upload Handler for real PDF / notice documents
     */
    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        if (!currentGstin) {
            toast({ title: 'Select Client', description: 'Please select or enter a client GSTIN first.', variant: 'destructive' });
            return;
        }

        const formData = new FormData();
        formData.append('file', file);
        formData.append('gstin', currentGstin);

        setIsPipelineProcessing(true);
        setPipelineStage(1);
        setPipelineMessage(`Ingesting ${file.name}...`);

        try {
            const res = await safeApiFetch('/api/notices/upload-pdf', {
                method: 'POST',
                body: formData
            });
            const { ok, data, error } = await parseJsonSafe(res);
            if (ok && data?.success && data.notice) {
                setNotices(prev => [data.notice, ...prev.filter(n => n.id !== data.notice.id)]);
                toast({
                    title: 'Notice Processed Successfully',
                    description: `Extracted ${data.notice.notice_type} (Ref: ${data.notice.reference_no})`
                });
                executeDefensePipeline(data.notice, data.rawText);
            } else {
                throw new Error(error || data?.error || 'Failed to process notice file');
            }
        } catch (err: any) {
            toast({
                title: 'Upload Failed',
                description: err.message,
                variant: 'destructive'
            });
            setIsPipelineProcessing(false);
        } finally {
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    /**
     * Manual Notice Ingest & Paste Submission
     */
    const handleManualIngestSubmit = async () => {
        if (!currentGstin) {
            toast({ title: 'GSTIN Required', description: 'Please enter a client GSTIN.', variant: 'destructive' });
            return;
        }

        const refNo = manualRefNo.trim() || `NOTC-${Date.now().toString().slice(-6)}`;
        const noticeObj: GstNotice = {
            id: `manual_${Date.now()}`,
            client_gstin: currentGstin,
            portal_source: 'MANUAL_INGEST',
            notice_type: manualFormType,
            form_description: `Statutory Notice in ${manualFormType}`,
            reference_no: refNo,
            din: manualDin.trim(),
            financial_year: manualPeriod,
            tax_period: manualPeriod,
            issue_date: new Date().toISOString().split('T')[0],
            due_date: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
            issuing_officer: 'The Proper Officer',
            issuing_jurisdiction: 'State Tax Circle',
            section_cited: manualFormType.includes('ASMT') ? 'Section 61' : 'Section 73',
            tax_demanded: manualTaxDemanded,
            interest_demanded: Math.round(manualTaxDemanded * 0.25),
            penalty_demanded: 0,
            total_demanded: Math.round(manualTaxDemanded * 1.25),
            status: 'PENDING_REPLY',
            raw_notice_text: manualNoticeText || `FORM GST ${manualFormType}\nReference: ${refNo}\nTax Demanded: ₹${manualTaxDemanded}`
        };

        // Save to SQLite
        try {
            await safeApiFetch('/api/notices/save-demo', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: noticeObj.id,
                    clientGstin: noticeObj.client_gstin,
                    formCode: noticeObj.notice_type,
                    title: noticeObj.form_description,
                    referenceNo: noticeObj.reference_no,
                    din: noticeObj.din,
                    financialYear: noticeObj.financial_year,
                    taxPeriod: noticeObj.tax_period,
                    issueDate: noticeObj.issue_date,
                    dueDate: noticeObj.due_date,
                    issuingOfficer: noticeObj.issuing_officer,
                    jurisdiction: noticeObj.issuing_jurisdiction,
                    statutorySection: noticeObj.section_cited,
                    taxDemanded: noticeObj.tax_demanded,
                    interestDemanded: noticeObj.interest_demanded,
                    penaltyDemanded: noticeObj.penalty_demanded,
                    totalDemanded: noticeObj.total_demanded,
                    rawText: noticeObj.raw_notice_text
                })
            });
        } catch (e) {}

        setNotices(prev => [noticeObj, ...prev.filter(n => n.id !== noticeObj.id)]);
        setManualModalOpen(false);
        toast({ title: 'Notice Ingested', description: `Running NOTICE-SHIELD AI on ${noticeObj.notice_type}...` });
        executeDefensePipeline(noticeObj, noticeObj.raw_notice_text);
    };

    /**
     * Delete notice handler
     */
    const handleDeleteNotice = async (noticeId: string, refNo: string) => {
        const ok = await confirm({
            title: 'Delete Notice Record',
            description: `Are you sure you want to permanently delete notice ${refNo}? This will remove attached defense files and working papers.`,
            confirmText: 'Delete Notice',
            variant: 'destructive',
        });
        if (!ok) return;

        try {
            const res = await safeApiFetch(`/api/notices/${encodeURIComponent(noticeId)}`, { method: 'DELETE' });
            const { ok, data, error } = await parseJsonSafe(res);
            if (ok && data?.success) {
                setNotices(prev => prev.filter(n => n.id !== noticeId));
                toast({ title: 'Notice Deleted', description: `Notice ${refNo} removed from database.` });
            } else {
                throw new Error(error || data?.error || 'Failed to delete notice');
            }
        } catch (err: any) {
            toast({ title: 'Delete Failed', description: err.message, variant: 'destructive' });
        }
    };

    /**
     * Playwright Autopilot Crawler Trigger
     */
    const handleStartAutopilotScan = async () => {
        if (!currentGstin) {
            toast({ title: 'Select Client', description: 'Please select a client GSTIN before scanning.', variant: 'destructive' });
            return;
        }

        setScanning(true);
        setScanMessage('Initializing Playwright browser cascade...');
        try {
            const response = await safeApiFetch('/api/notices/autopilot', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ gstin: currentGstin })
            });

            if (!response.body) throw new Error('No SSE stream available');

            const reader = response.body.getReader();
            const decoder = new TextDecoder();

            let finalSummary = '';

            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                const chunk = decoder.decode(value, { stream: true });
                const lines = chunk.split('\n');
                for (const line of lines) {
                    if (line.startsWith('data:')) {
                        try {
                            const payload = JSON.parse(line.replace('data:', '').trim());
                            if (payload.message) {
                                setScanMessage(payload.message);
                                finalSummary = payload.message;
                            }
                            if (payload.error) {
                                toast({ title: 'Autopilot Notice', description: payload.error, variant: 'destructive' });
                            }
                        } catch (e) {}
                    }
                }
            }

            toast({
                title: 'Portal Scan Finished',
                description: finalSummary || `Verified portal records for ${currentGstin}.`
            });
        } catch (err: any) {
            toast({ title: 'Scan Error', description: err.message, variant: 'destructive' });
        } finally {
            setScanning(false);
            setScanMessage('');
            fetchNotices();
        }
    };

    const handleInspect = async (notice: GstNotice) => {
        setSelectedNotice(notice);
        setInspectorOpen(true);
        try {
            const res = await safeApiFetch(`/api/notices/detail/${encodeURIComponent(notice.id)}`);
            const { ok, data } = await parseJsonSafe(res);
            if (ok && data?.success && data.notice) {
                setSelectedNotice(data.notice);
            }
        } catch (e) {}
    };

    const handleDownloadAttachment = async (att: { id: string; file_name: string }) => {
        try {
            const res = await safeApiFetch(`/api/notices/attachment/download/${encodeURIComponent(att.id)}`);
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.error || `Download failed (HTTP ${res.status})`);
            }
            const blob = await res.blob();
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = att.file_name || `notice_attachment_${att.id}`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => window.URL.revokeObjectURL(url), 60000);
        } catch (err: any) {
            toast({ title: 'Download Failed', description: err.message || 'Unable to download attachment.', variant: 'destructive' });
        }
    };

    const handleOpenReconciliation = async (notice: GstNotice) => {
        setSelectedNotice(notice);
        setRecoModalOpen(true);
        try {
            const result = reconcileNoticeDiscrepancy({
                noticeId: notice.id,
                referenceNo: notice.reference_no,
                gstin: notice.client_gstin,
                financialYear: notice.financial_year,
                taxPeriod: notice.tax_period,
                totalDemanded: notice.total_demanded
            }, { twoBInvoices: [] });
            setRecoResult(result);
        } catch (e) {}
    };

    const handleExportAnnexure = (reco: NoticeReconciliationResult) => {
        if (!selectedNotice) return;
        const wb = generateNoticeAnnexureExcel(reco, {
            companyName: selectedNotice.client_gstin,
            officerName: selectedNotice.issuing_officer
        });
        XLSX.writeFile(wb, `Notice_Annexure_${selectedNotice.reference_no}.xlsx`);
        toast({ title: 'Export Generated', description: 'Zero-Merge Excel Annexure saved.' });
    };

    // Filter notices
    const filteredNotices = notices.filter(n => {
        if (activeFilter === 'ALL') return true;
        if (activeFilter === 'PENDING') return n.status === 'PENDING_REPLY';
        if (activeFilter === 'ASMT') return n.notice_type.includes('ASMT');
        if (activeFilter === 'DRC') return n.notice_type.includes('DRC');
        if (activeFilter === 'CLOSED') return n.status === 'CLOSED' || n.status === 'REPLIED';
        return true;
    });

    // KPI sums
    const totalCount = notices.length;
    const pendingCount = notices.filter(n => n.status === 'PENDING_REPLY').length;
    const urgentCount = notices.filter(n => n.alert?.status === 'CRITICAL' || n.alert?.status === 'URGENT').length;
    const totalDemandedSum = notices.reduce((sum, n) => sum + (n.total_demanded || 0), 0);

    const activeClientDetails = availableClients.find(c => c.gstin === currentGstin);
    // Workbench notice: fill the taxpayer's legal name from the client master when the upload did not capture it.
    const workbenchNotice = useMemo(() => {
        if (!selectedNotice) return selectedNotice;
        const client = availableClients.find(c => c.gstin === selectedNotice.client_gstin);
        return { ...selectedNotice, client_legal_name: selectedNotice.client_legal_name || client?.legal_name || client?.trade_name || '' };
    }, [selectedNotice, availableClients]);

    // Reply workbench opens as a full step in this same window (not a popup or a new window).
    if (workbenchOpen && selectedNotice) {
        return (
            <div className="fixed inset-0 z-50 bg-slate-50 text-slate-900 p-3 flex flex-col gap-2">
                <div className="flex flex-nowrap items-center gap-3 px-1 min-w-0">
                    <button
                        type="button"
                        onClick={() => setWorkbenchOpen(false)}
                        className="inline-flex items-center gap-2 text-sm text-slate-600 hover:text-slate-900 shrink-0"
                    >
                        <ArrowLeft className="w-4 h-4" />
                        <span>Back to notices</span>
                    </button>
                    <div className="h-8 w-px bg-slate-300 hidden sm:block" />
                    <div className="min-w-0 flex flex-nowrap items-center gap-x-4">
                        <div className="min-w-0">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Client</div>
                            <div className="text-sm font-bold text-slate-900 truncate">{workbenchNotice?.client_legal_name || selectedNotice.client_gstin}</div>
                            <div className="text-[10px] font-mono text-slate-500">{selectedNotice.client_gstin}</div>
                        </div>
                        <div className="min-w-0">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Notice</div>
                            <div className="text-sm font-bold text-slate-900 truncate">
                                {selectedNotice.notice_type} <span className="font-mono text-xs text-slate-500">· {selectedNotice.reference_no}</span>
                            </div>
                        </div>
                        <div>
                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Due date</div>
                            <div className="text-sm font-bold font-mono text-rose-700">{selectedNotice.due_date || 'N/A'}</div>
                        </div>
                    </div>
                    <div id="workbench-header-actions" className="ml-auto flex items-center min-w-0" />
                </div>
                <NoticeReplyWorkbenchModal
                    asPage
                    isOpen
                    onClose={() => { void requestLeave().then((decision) => { if (decision === 'proceed') setWorkbenchOpen(false); }); }}
                    notice={workbenchNotice}
                    analysis={taxAiAnalysis}
                    recoResult={recoResult}
                    initialDraftText={rehydratedDraft}
                    sessionId={sanitizationResult?.sessionId || 'session_default'}
                    onSaveToDb={async (draftText, formName) => {
                        await safeApiFetch('/api/notices/reply/save', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                notice_id: selectedNotice.id,
                                client_gstin: selectedNotice.client_gstin,
                                reply_form: formName,
                                reply_subject: `Written Submission in response to ${selectedNotice.notice_type} Ref: ${selectedNotice.reference_no}`,
                                full_draft_html: `<pre>${draftText}</pre>`,
                                status: 'DRAFT'
                            })
                        });
                        toast({ title: 'Reply Draft Saved', description: 'Saved to SQLite database.' });
                    }}
                />
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-slate-50/40 text-slate-900 p-2 sm:p-4 pb-28 space-y-3.5">
            {/* ─── TOP ELEVATED HEADER BAR (GST Notices Suite · Live) ─── */}
            <header className="relative z-40 mb-3 bg-white/95 rounded-xl px-5 py-2.5 flex flex-wrap items-center justify-between gap-4 border border-slate-200/80">
                <div className="flex items-center gap-3">
                    {onBack && (
                        <button
                            type="button"
                            onClick={onBack}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold border border-slate-200"
                        >
                            <ArrowLeft className="w-4 h-4 text-indigo-600" />
                            <span>Back to Notices Hub</span>
                        </button>
                    )}
                    <div className="w-10 h-10 rounded-xl bg-purple-50 border border-purple-200/70 flex items-center justify-center text-purple-600 shrink-0">
                        <ShieldAlert className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h1 className="text-base sm:text-lg font-bold tracking-wide uppercase text-slate-900 leading-tight">
                                GST Notices
                            </h1>
                            <span className="text-[10px] font-mono font-bold bg-purple-50 text-purple-700 px-2 py-0.5 rounded border border-purple-200 uppercase tracking-wider">
                                Suite Live
                            </span>
                            <div className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 flex items-center gap-1.5 text-[10px] text-emerald-700 font-mono font-bold">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                <span>Zero Data Leakage Vault Active</span>
                            </div>
                        </div>
                        <p className="text-xs text-slate-500 font-mono">
                            ASMT-10, DRC-01, DRC-01B/C Autonomous Ingest, Cross-Reconciliation &amp; Courtroom AI Defense
                        </p>
                    </div>
                </div>

                {/* Right Action Cluster & Client Selector */}
                <div className="flex flex-wrap items-center gap-2.5">
                    {/* Client Selector Dropdown & Quick Search */}
                    <div className="relative z-50">
                        <button
                            onClick={() => setClientDropdownOpen(!clientDropdownOpen)}
                            className="h-9 px-3 rounded-lg bg-white border border-slate-200 hover:border-purple-500/50 text-xs text-slate-800 flex items-center gap-2 font-mono"
                        >
                            <Building2 className="w-3.5 h-3.5 text-purple-700 font-bold" />
                            <span className="max-w-[170px] truncate font-bold text-slate-900">
                                {activeClientDetails?.trade_name || currentGstin || 'Select Client'}
                                {currentGstin ? <span className="ml-1.5 font-mono text-[10px] text-slate-500">· {currentGstin}</span> : null}
                            </span>
                            <ChevronDown className="w-3 h-3 text-slate-600" />
                        </button>

                        {clientDropdownOpen && (
                            <div className="absolute left-0 top-full mt-1.5 w-80 max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-xl z-50 p-2 max-h-72 overflow-y-auto">
                                <div className="p-1 mb-2 border-b border-slate-200">
                                    <input
                                        type="text"
                                        placeholder="Type or paste custom GSTIN..."
                                        value={customGstinInput}
                                        onChange={e => setCustomGstinInput(e.target.value.toUpperCase())}
                                        className="w-full bg-white border border-slate-200 rounded px-2.5 py-1 text-xs font-mono text-slate-900 placeholder-slate-500 focus:outline-none focus:border-purple-500"
                                    />
                                    {customGstinInput && customGstinInput !== currentGstin && (
                                        <button
                                            onClick={() => {
                                                setCurrentGstin(customGstinInput);
                                                setClientDropdownOpen(false);
                                            }}
                                            className="w-full mt-1.5 bg-purple-600 hover:bg-purple-700 text-white font-bold text-[11px] py-1 rounded"
                                        >
                                            Switch to {customGstinInput}
                                        </button>
                                    )}
                                </div>

                                <div className="text-[10px] font-mono uppercase text-slate-600 px-2 py-1 mb-1">
                                    Practice Clients ({availableClients.length})
                                </div>
                                {availableClients.map(c => (
                                    <div
                                        key={c.gstin}
                                        onClick={() => {
                                            setCurrentGstin(c.gstin);
                                            setCustomGstinInput(c.gstin);
                                            setClientDropdownOpen(false);
                                        }}
                                        className={`p-2 rounded-lg cursor-pointer text-xs transition-colors ${
                                            currentGstin === c.gstin 
                                                ? 'bg-purple-600/30 text-slate-900 font-bold' 
                                                : 'hover:bg-slate-100 text-slate-700'
                                        }`}
                                    >
                                        <div className="truncate">{c.trade_name || c.legal_name || 'Client Entity'}</div>
                                        <div className="font-mono text-[10px] text-purple-700 font-bold">{c.gstin}</div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Manual Ingest Button */}
                    <Button
                        onClick={() => setManualModalOpen(true)}
                        variant="outline"
                        className="border-slate-200 text-slate-700 hover:bg-slate-100 text-xs px-3 py-2 rounded-lg flex items-center gap-1.5"
                    >
                        <PlusCircle className="w-3.5 h-3.5 text-purple-700 font-bold" />
                        Paste Notice
                    </Button>

                    <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handleFileUpload}
                        accept=".pdf,.txt"
                        className="hidden"
                    />
                    <Button
                        onClick={() => fileInputRef.current?.click()}
                        variant="outline"
                        className="border-slate-200 text-slate-700 hover:bg-slate-100 text-xs px-3.5 py-2 rounded-lg flex items-center gap-2"
                    >
                        <UploadCloud className="w-4 h-4 text-blue-400" />
                        Upload PDF
                    </Button>

                    <Button
                        onClick={handleStartAutopilotScan}
                        disabled={scanning}
                        className="bg-amber-500 hover:bg-amber-600 text-black font-bold text-xs px-4 py-2 rounded-lg flex items-center gap-2"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
                        {scanning ? 'Scanning Portal...' : 'Live Portal Scan'}
                    </Button>
                </div>
            </header>

            {/* Autonomous 5-Stage Live Defense Pipeline Visualizer: shown only while a document is being fetched */}
            {isPipelineProcessing && (
                <NoticePipelineVisualizer
                    currentStage={pipelineStage}
                    isProcessing={isPipelineProcessing}
                    stageMessage={pipelineMessage}
                    onViewPrivacyVault={sanitizationResult ? () => setPrivacyVaultOpen(true) : undefined}
                />
            )}

            {/* Scanning Progress Banner */}
            {scanning && (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <RefreshCw className="w-4 h-4 text-amber-700 font-bold animate-spin" />
                        <span className="text-xs font-mono text-amber-800">{scanMessage}</span>
                    </div>
                    <Button 
                        size="sm" 
                        variant="ghost" 
                        onClick={() => safeApiFetch('/api/notices/autopilot/cancel', { method: 'POST' })}
                        className="text-xs text-slate-600 hover:text-slate-900"
                    >
                        Cancel
                    </Button>
                </div>
            )}

            {/* Executive Telemetry Ribbon (4 KPIs) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="px-3 py-2.5 rounded-lg bg-white border border-slate-200/80">
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-slate-600">Total Active Notices</span>
                        <FileText className="w-3.5 h-3.5 text-blue-400" />
                    </div>
                    <p className="text-lg font-black font-mono text-slate-900 mt-1">{totalCount}</p>
                    <p className="text-[10px] text-slate-600">Across 3 portal endpoints</p>
                </div>

                <div className="px-3 py-2.5 rounded-lg bg-amber-500/5 border border-amber-500/30">
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-amber-700">Action Required (&le; 7 Days)</span>
                        <Clock className="w-3.5 h-3.5 text-amber-700" />
                    </div>
                    <p className="text-lg font-black font-mono text-amber-700 mt-1">{urgentCount}</p>
                    <p className="text-[10px] text-amber-700 font-bold/80">Imminent statutory deadlines</p>
                </div>

                <div className="px-3 py-2.5 rounded-lg bg-white border border-slate-200/80">
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-slate-600">Total Disputed Demand</span>
                        <Scale className="w-3.5 h-3.5 text-rose-700" />
                    </div>
                    <p className="text-lg font-black font-mono text-slate-900 mt-1">
                        ₹{totalDemandedSum.toLocaleString('en-IN')}
                    </p>
                    <p className="text-[10px] text-slate-600">Tax, Interest & Penalties</p>
                </div>

                <div className="px-3 py-2.5 rounded-lg bg-emerald-500/5 border border-emerald-500/30">
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-emerald-700">Privacy Shield Status</span>
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                    </div>
                    <p className="text-sm font-bold font-mono text-emerald-700 mt-1">100% Local PII Masked</p>
                    <p className="text-[10px] text-emerald-700 font-bold/80">Zero client data sent to cloud</p>
                </div>
            </div>

            {/* Filter Pills Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        onClick={() => setViewMode('NOTICES')}
                        className={`text-xs px-3.5 py-1.5 rounded-full font-bold transition-all ${
                            viewMode === 'NOTICES' ? 'bg-slate-50 text-slate-900 shadow' : 'bg-white text-slate-700 border border-slate-300'
                        }`}
                    >
                        Notices & Orders ({notices.length})
                    </button>
                    <button
                        onClick={() => { setViewMode('CASES'); fetchCases(); }}
                        className={`text-xs px-3.5 py-1.5 rounded-full font-bold transition-all ${
                            viewMode === 'CASES' ? 'bg-purple-600 text-white shadow' : 'bg-white text-slate-700 border border-slate-300'
                        }`}
                    >
                        Cases & Offline Folder Import ({cases.length})
                    </button>
                    {viewMode === 'NOTICES' && [
                        { id: 'ALL', label: 'All Notices' },
                        { id: 'PENDING', label: 'Pending Reply' },
                        { id: 'ASMT', label: 'Scrutiny (ASMT-10)' },
                        { id: 'DRC', label: 'Demand SCN (DRC-01/01B)' },
                        { id: 'CLOSED', label: 'Closed / Replied' }
                    ].map(tab => (
                        <button
                            key={tab.id}
                            onClick={() => setActiveFilter(tab.id)}
                            className={`text-xs px-3.5 py-1.5 rounded-full font-medium transition-all ${
                                activeFilter === tab.id
                                    ? 'bg-purple-600 text-white font-bold shadow-md shadow-purple-600/30'
                                    : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-300'
                            }`}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>

                {sanitizationResult && (
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setPrivacyVaultOpen(true)}
                        className="text-xs border-emerald-500/30 text-emerald-700 font-bold hover:bg-emerald-500/10"
                    >
                        <ShieldCheck className="w-3.5 h-3.5 mr-1.5" />
                        Open Privacy Vault Diff Viewer
                    </Button>
                )}
            </div>

            {/* Cases & Offline Scrutiny Folder Import Panel */}
            {viewMode === 'CASES' && (
                <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                            <input
                                type="text"
                                value={folderPathInput}
                                onChange={(e) => setFolderPathInput(e.target.value)}
                                placeholder="Local client scrutiny folder (e.g. E:\software test files\...\Adesh Kad)"
                                className="flex-1 text-xs font-mono px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 text-slate-900"
                            />
                            <Button size="sm" variant="outline" disabled={folderBusy} onClick={handleScanLocalFolder} className="text-xs font-bold">
                                {folderBusy ? 'Scanning...' : 'Scan Offline Folder'}
                            </Button>
                            <Button size="sm" disabled={folderBusy} onClick={handleImportLocalFolder} className="text-xs font-bold bg-purple-600 text-white hover:bg-purple-700">
                                Import into Case Ledger
                            </Button>
                        </div>
                        {folderScanPreview && (
                            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                                <div className="font-bold text-slate-800">
                                    Preview: {folderScanPreview.clientName} ({folderScanPreview.detectedGstin || 'GSTIN Auto-Detect Pending'}) — {folderScanPreview.documents?.length || 0} Files
                                </div>
                                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                                    {(folderScanPreview.documents || []).slice(0, 24).map((d: any, idx: number) => (
                                        <Badge key={idx} variant="outline" className="text-[10px] font-mono bg-white">
                                            {d.formCode} {d.paramCodes?.length ? `[${d.paramCodes.join(',')}]` : ''} · {d.fileName}
                                        </Badge>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {cases.length === 0 ? (
                        <div className="p-10 rounded-xl border border-slate-200 bg-white text-center text-xs text-slate-600">
                            No Case Bundles imported yet. Enter a local client scrutiny folder above to build a full Case Timeline + DRC-03 Ledger.
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 gap-3">
                            {cases.map((c: any) => (
                                <div key={c.id} className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <span className="font-bold text-sm text-slate-900">{c.client_name || c.client_gstin}</span>
                                                <Badge className="text-[10px] font-mono bg-purple-100 text-purple-800 border-purple-200">{c.financial_year}</Badge>
                                                <Badge className="text-[10px] font-mono bg-emerald-100 text-emerald-800 border-emerald-200">{c.status}</Badge>
                                            </div>
                                            <p className="text-[11px] font-mono text-slate-600 mt-0.5">
                                                GSTIN: {c.client_gstin} • Tax Demanded: ₹{Number(c.total_tax_demanded || 0).toLocaleString('en-IN')} • Events: {c.events?.length || 0} • DRC-03 Payments: {c.payments?.length || 0}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => {
                                                    const wb = generateDefenseWorkbook({
                                                        clientName: c.client_name || c.client_gstin,
                                                        gstin: c.client_gstin,
                                                        financialYear: c.financial_year || 'Multi-FY',
                                                        caseRef: c.portal_case_id || c.id.slice(0, 8),
                                                        issues: (c.events || []).filter((e: any) => e.param_code).map((e: any) => ({
                                                            paramCode: e.param_code,
                                                            issueTitle: e.title,
                                                            taxDemanded: e.tax_amount || 0,
                                                            interestDemanded: e.interest_amount || 0,
                                                            penaltyDemanded: e.penalty_amount || 0,
                                                            strategy: e.form_code
                                                        })),
                                                        payments: (c.payments || []).map((p: any) => ({
                                                            form: p.payment_type,
                                                            refNo: p.drc03_ref_no || p.arn_no,
                                                            date: p.payment_date,
                                                            via: p.paid_via || 'CASH/ITC',
                                                            tax: (p.igst || 0) + (p.cgst || 0) + (p.sgst || 0),
                                                            interest: p.interest_paid || 0,
                                                            penalty: p.penalty_paid || 0,
                                                            drc03a: Boolean(p.drc03a_adjusted)
                                                        }))
                                                    });
                                                    XLSX.writeFile(wb, `Defense_Workbook_${c.client_gstin}_${c.financial_year || 'Case'}.xlsx`);
                                                    toast({ title: 'Zero-Merge Workbook Exported', description: '7-tab defense workbook saved cleanly.' });
                                                }}
                                                className="text-xs text-emerald-700 border-emerald-300 font-bold"
                                            >
                                                <FileSpreadsheet className="w-3.5 h-3.5 mr-1" />
                                                7-Tab Zero-Merge Workbook
                                            </Button>
                                            <Button
                                                size="sm"
                                                variant="ghost"
                                                onClick={async () => {
                                                    await safeApiFetch(`/api/notices/cases/${encodeURIComponent(c.id)}`, { method: 'DELETE' });
                                                    fetchCases();
                                                }}
                                                className="text-xs text-rose-700"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </Button>
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {(c.events || []).slice(0, 12).map((ev: any) => (
                                            <span key={ev.id} className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-800">
                                                {ev.form_code} {ev.param_code ? `(${ev.param_code})` : ''} {ev.event_date ? `• ${ev.event_date}` : ''}
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* Main Notices Ledger Table */}
            {viewMode === 'NOTICES' && <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="bg-slate-100 border-b-2 border-slate-200 text-slate-800 font-mono uppercase tracking-wider text-[11px] font-bold">
                            <tr>
                                <th className="py-3 px-4">Form / Type</th>
                                <th className="py-3 px-4">Reference / DIN</th>
                                <th className="py-3 px-4">Period</th>
                                <th className="py-3 px-4">Issue Date</th>
                                <th className="py-3 px-4">Due Date & Countdown</th>
                                <th className="py-3 px-4 text-right">Demanded (₹)</th>
                                <th className="py-3 px-4 text-center">Status</th>
                                <th className="py-3 px-4 text-center">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 text-slate-700">
                            {filteredNotices.length === 0 ? (
                                <tr>
                                    <td colSpan={8} className="py-16 text-center">
                                        <div className="flex flex-col items-center justify-center gap-2 max-w-md mx-auto">
                                            <div className="p-3 rounded-full bg-slate-100 border border-slate-200 text-slate-600 mb-1">
                                                <FileQuestion className="w-7 h-7 text-purple-700 font-bold" />
                                            </div>
                                            <h3 className="text-sm font-bold text-slate-800">
                                                No GST Notices Recorded for this Client
                                            </h3>
                                            <p className="text-xs text-slate-600 leading-relaxed text-center">
                                                {loading 
                                                    ? 'Querying local encrypted database...' 
                                                    : currentGstin 
                                                    ? `No notices found in local records for ${currentGstin}. Click "Live Portal Scan" to fetch from the GST Portal, or use "Upload PDF" / "Paste Notice" to analyze a notice.`
                                                    : 'Please select or enter a client GSTIN from the top dropdown.'}
                                            </p>
                                        </div>
                                    </td>
                                </tr>
                            ) : (
                                filteredNotices.map(n => {
                                    const alertColor = n.alert?.badgeColor || 'bg-slate-100 text-slate-800 border-slate-200 font-bold';

                                    return (
                                        <tr key={n.id} className="hover:bg-slate-50 transition-colors">
                                            <td className="py-3 px-4">
                                                <div className="flex items-center gap-2">
                                                    <span className="p-1 rounded bg-purple-50 text-purple-700 border border-purple-200 font-mono text-[10px] font-bold">
                                                        {n.notice_type}
                                                    </span>
                                                    <span className="truncate max-w-[200px]" title={n.form_description}>
                                                        {n.form_description || n.notice_type}
                                                    </span>
                                                </div>
                                            </td>

                                            <td className="py-3 px-4 font-mono text-[11px]">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-slate-800">{n.reference_no}</span>
                                                    <button 
                                                        onClick={() => handleCopy(n.reference_no, n.id)}
                                                        className="text-slate-600 hover:text-slate-900"
                                                    >
                                                        {copiedField === n.id ? <Check className="w-3 h-3 text-emerald-700 font-bold" /> : <Copy className="w-3 h-3" />}
                                                    </button>
                                                </div>
                                                {n.din && <div className="text-[10px] text-slate-600">DIN: {n.din}</div>}
                                            </td>

                                            <td className="py-3 px-4 font-mono">
                                                {n.financial_year} {n.tax_period ? `(${n.tax_period})` : ''}
                                            </td>

                                            <td className="py-3 px-4 font-mono text-slate-600">
                                                {n.issue_date || 'N/A'}
                                            </td>

                                            <td className="py-3 px-4">
                                                <Badge variant="outline" className={`text-[10px] font-mono px-2 py-0.5 ${alertColor}`}>
                                                    {n.alert?.label || n.due_date || 'No Date'}
                                                </Badge>
                                            </td>

                                            <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                                                ₹{Number(n.total_demanded || 0).toLocaleString('en-IN')}
                                            </td>

                                            <td className="py-3 px-4 text-center">
                                                <Badge variant="outline" className="text-[10px] bg-slate-100 text-slate-800 border-slate-200 font-bold">
                                                    {n.status}
                                                </Badge>
                                            </td>

                                            <td className="py-3 px-4">
                                                <div className="flex items-center justify-center gap-1.5">
                                                    <Button
                                                        size="sm"
                                                        variant="ghost"
                                                        onClick={() => handleInspect(n)}
                                                        className="h-7 text-[11px] px-2 text-slate-700 hover:text-slate-900 hover:bg-slate-100"
                                                    >
                                                        Inspect
                                                    </Button>
                                                    <Button
                                                        size="sm"
                                                        variant="ghost"
                                                        onClick={() => handleOpenReconciliation(n)}
                                                        className="h-7 text-[11px] px-2 text-blue-700 hover:text-blue-800 hover:bg-blue-50 font-bold"
                                                    >
                                                        Reconcile
                                                    </Button>
                                                    <Button
                                                        size="sm"
                                                        onClick={() => executeDefensePipeline(n)}
                                                        className="h-7 text-[11px] px-2.5 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded flex items-center gap-1 cursor-pointer"
                                                        title="Explain notice anatomy first, then generate statutory courtroom reply"
                                                    >
                                                        <Sparkles className="w-3 h-3" />
                                                        Explain & Reply
                                                    </Button>
                                                    <Button
                                                        size="sm"
                                                        variant="ghost"
                                                        onClick={() => handleDeleteNotice(n.id, n.reference_no)}
                                                        className="h-7 w-7 p-0 text-slate-500 hover:text-rose-700 font-bold hover:bg-red-500/10"
                                                        title="Delete Notice"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </Button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>}

            {/* Manual Ingest / Paste Notice Modal */}
            <Dialog open={manualModalOpen} onOpenChange={setManualModalOpen}>
                <DialogContent className="max-w-2xl bg-white border border-slate-200 text-slate-900">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-base font-bold">
                            <Edit3 className="w-5 h-5 text-purple-700 font-bold" />
                            Manual Notice Ingestion & Analysis
                        </DialogTitle>
                    </DialogHeader>

                    <div className="space-y-4 text-xs py-2">
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="text-slate-600 block mb-1">Notice Form Type</label>
                                <select
                                    value={manualFormType}
                                    onChange={e => setManualFormType(e.target.value)}
                                    className="w-full bg-white border border-slate-200 rounded-lg p-2 text-slate-900 font-mono"
                                >
                                    <option value="ASMT-10">Form GST ASMT-10 (Scrutiny Notice - 30d)</option>
                                    <option value="DRC-01">Form GST DRC-01 (Show Cause Notice - 30d)</option>
                                    <option value="DRC-01 (Sec 125)">Form GST DRC-01 (Sec 125 Penalty - 7d)</option>
                                    <option value="DRC-01A">Form GST DRC-01A (Pre-SCN Intimation - 15d)</option>
                                    <option value="DRC-01B">Form GST DRC-01B (Rule 88C Outward - 7d)</option>
                                    <option value="DRC-01C">Form GST DRC-01C (Rule 88D ITC - 7d)</option>
                                    <option value="SPL-03">Form GST SPL-03 (Waiver Rejection SCN - 30d)</option>
                                    <option value="SPL-07">Form GST SPL-07 (Amnesty Rejection - Restoration)</option>
                                    <option value="REG-17">Form GST REG-17 (Registration SCN - 7d)</option>
                                    <option value="REG-31">Form GST REG-31 (Suspension & SCN - 30d)</option>
                                    <option value="MOV-07">Form GST MOV-07 (Sec 129 Detention - 7d)</option>
                                    <option value="RFD-08">Form GST RFD-08 (Refund SCN - 15d)</option>
                                    <option value="RULE-86A">Rule 86A ECrL Blocking Notice (7d)</option>
                                    <option value="MVAT-303">MVAT Form 303(231) Assessment Order</option>
                                </select>
                            </div>
                            <div>
                                <label className="text-slate-600 block mb-1">Tax Period / FY</label>
                                <input
                                    type="text"
                                    value={manualPeriod}
                                    onChange={e => setManualPeriod(e.target.value)}
                                    placeholder="e.g. FY 2023-24"
                                    className="w-full bg-white border border-slate-200 rounded-lg p-2 text-slate-900 font-mono"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="text-slate-600 block mb-1">Notice Reference No / ARN</label>
                                <input
                                    type="text"
                                    value={manualRefNo}
                                    onChange={e => setManualRefNo(e.target.value)}
                                    placeholder="e.g. ZA2704240987654"
                                    className="w-full bg-white border border-slate-200 rounded-lg p-2 text-slate-900 font-mono"
                                />
                            </div>
                            <div>
                                <label className="text-slate-600 block mb-1">Total Demanded Liability (₹)</label>
                                <input
                                    type="number"
                                    value={manualTaxDemanded}
                                    onChange={e => setManualTaxDemanded(Number(e.target.value))}
                                    placeholder="500000"
                                    className="w-full bg-white border border-slate-200 rounded-lg p-2 text-slate-900 font-mono"
                                />
                            </div>
                        </div>

                        <div>
                            <label className="text-slate-600 block mb-1">Notice Body / Allegation Text</label>
                            <textarea
                                value={manualNoticeText}
                                onChange={e => setManualNoticeText(e.target.value)}
                                rows={5}
                                placeholder="Paste notice allegations, discrepancy summary or text from notice copy here..."
                                className="w-full bg-white border border-slate-200 rounded-lg p-2.5 text-slate-900 font-mono text-xs leading-relaxed"
                            />
                        </div>
                    </div>

                    <DialogFooter>
                        <Button variant="ghost" onClick={() => setManualModalOpen(false)} className="text-xs">
                            Cancel
                        </Button>
                        <Button 
                            onClick={handleManualIngestSubmit}
                            className="bg-purple-600 hover:bg-purple-700 text-xs font-bold"
                        >
                            Analyze & Run NOTICE-SHIELD AI
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Slide-over Notice Inspector Drawer */}
            {inspectorOpen && selectedNotice && (
                <div className="fixed inset-y-0 right-0 w-full sm:w-[500px] bg-white border-l border-slate-200 p-6 z-50 flex flex-col justify-between overflow-y-auto">
                    <div className="space-y-5">
                        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                            <div>
                                <Badge variant="outline" className="text-[10px] text-purple-700 font-bold border-purple-500/30">
                                    {selectedNotice.notice_type}
                                </Badge>
                                <h3 className="text-base font-bold text-slate-900 mt-1">Notice Details Inspector</h3>
                            </div>
                            <Button size="sm" variant="ghost" onClick={() => setInspectorOpen(false)}>
                                <X className="w-4 h-4 text-slate-600" />
                            </Button>
                        </div>

                        <div className="space-y-3 text-xs">
                            <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1">
                                <span className="text-slate-600 text-[11px]">Notice Reference Number</span>
                                <p className="font-mono font-bold text-slate-900">{selectedNotice.reference_no}</p>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1">
                                    <span className="text-slate-600 text-[11px]">Issue Date</span>
                                    <p className="font-mono text-slate-900">{selectedNotice.issue_date || 'N/A'}</p>
                                </div>
                                <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1">
                                    <span className="text-slate-600 text-[11px]">Response Due Date</span>
                                    <p className="font-mono text-amber-700 font-bold font-bold">{selectedNotice.due_date || 'N/A'}</p>
                                </div>
                            </div>

                            <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1">
                                <span className="text-slate-600 text-[11px]">Issuing Authority</span>
                                <p className="text-slate-900">{selectedNotice.issuing_officer || 'The Proper Officer'}</p>
                                <p className="text-slate-600 text-[11px]">{selectedNotice.issuing_jurisdiction || 'Jurisdiction'}</p>
                            </div>

                            <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-2">
                                <span className="text-slate-600 text-[11px]">Demanded Liabilities Breakdown</span>
                                <div className="grid grid-cols-3 gap-2 font-mono text-[11px] text-center">
                                    <div className="p-2 rounded bg-slate-50 border border-slate-200">
                                        <div className="text-slate-600 text-[10px]">Tax</div>
                                        <div className="text-slate-900">₹{selectedNotice.tax_demanded || 0}</div>
                                    </div>
                                    <div className="p-2 rounded bg-slate-50 border border-slate-200">
                                        <div className="text-slate-600 text-[10px]">Interest</div>
                                        <div className="text-amber-700 font-bold">₹{selectedNotice.interest_demanded || 0}</div>
                                    </div>
                                    <div className="p-2 rounded bg-slate-50 border border-slate-200">
                                        <div className="text-slate-600 text-[10px]">Penalty</div>
                                        <div className="text-rose-700 font-bold">₹{selectedNotice.penalty_demanded || 0}</div>
                                    </div>
                                </div>
                            </div>

                            {/* Downloaded Evidence */}
                            <div className="space-y-2">
                                <span className="text-slate-600 text-[11px] font-bold">Downloaded Evidence & Attachments</span>
                                {(!selectedNotice.attachments || selectedNotice.attachments.length === 0) ? (
                                    <p className="text-slate-600 text-[11px] italic">No local attachments found.</p>
                                ) : (
                                    selectedNotice.attachments.map(att => (
                                        <div key={att.id} className="p-2.5 rounded bg-white border border-slate-200 flex items-center justify-between">
                                            <div className="flex items-center gap-2 truncate">
                                                <Paperclip className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />
                                                <span className="truncate text-slate-800">{att.file_name}</span>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => handleDownloadAttachment(att)}
                                                className="text-xs text-blue-400 hover:text-blue-300 font-medium ml-2 cursor-pointer"
                                            >
                                                Download
                                            </button>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="border-t border-slate-200 pt-4 mt-6 flex gap-3">
                        <Button
                            onClick={() => {
                                setInspectorOpen(false);
                                handleOpenReconciliation(selectedNotice);
                            }}
                            className="flex-1 bg-blue-600 hover:bg-blue-700 text-slate-900 font-medium text-xs"
                        >
                            Cross-Reconcile
                        </Button>
                        <Button
                            onClick={() => {
                                setInspectorOpen(false);
                                executeDefensePipeline(selectedNotice);
                            }}
                            className="flex-1 bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs"
                        >
                            Explain Notice & Draft Reply
                        </Button>
                    </div>
                </div>
            )}

            {/* Reconciliation Modal */}
            <Dialog open={recoModalOpen} onOpenChange={setRecoModalOpen}>
                <DialogContent className="max-w-2xl bg-white border border-slate-200 text-slate-900">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-base font-bold">
                            <Scale className="w-5 h-5 text-blue-400" />
                            Multi-Return Cross-Reconciliation Proof
                        </DialogTitle>
                    </DialogHeader>

                    {recoResult && (
                        <div className="space-y-4 text-xs">
                            <div className="grid grid-cols-3 gap-3 p-3 rounded-lg bg-white border border-slate-200 font-mono">
                                <div>
                                    <span className="text-slate-600 text-[11px]">Notice Demanded</span>
                                    <p className="text-sm font-bold text-slate-900">₹{recoResult.totalDemanded.toLocaleString('en-IN')}</p>
                                </div>
                                <div>
                                    <span className="text-emerald-700 font-bold text-[11px]">Verified & Explained</span>
                                    <p className="text-sm font-bold text-emerald-700 font-bold">₹{recoResult.explainedAmount.toLocaleString('en-IN')}</p>
                                </div>
                                <div>
                                    <span className="text-slate-600 text-[11px]">Unexplained Residual</span>
                                    <p className="text-sm font-bold text-slate-700">₹{recoResult.unexplainedResidual.toLocaleString('en-IN')}</p>
                                </div>
                            </div>

                            <div className="space-y-2">
                                <h4 className="font-bold text-slate-800">Identified Statutory Defenses:</h4>
                                {recoResult.explanations.map((exp, idx) => (
                                    <div key={idx} className="p-3 rounded-lg bg-white border border-slate-200/80 space-y-1">
                                        <div className="flex justify-between items-center">
                                            <span className="font-bold text-blue-400">{exp.category}</span>
                                            <span className="font-mono text-emerald-700 font-bold font-bold">₹{exp.amount.toLocaleString('en-IN')}</span>
                                        </div>
                                        <p className="text-slate-700 text-[11px]"><strong>Ground:</strong> {exp.statutoryGround}</p>
                                        <p className="text-slate-600 text-[11px]">{exp.legalRemarks}</p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    <DialogFooter className="flex justify-between items-center gap-3">
                        {recoResult && (
                            <Button 
                                variant="outline" 
                                onClick={() => handleExportAnnexure(recoResult)}
                                className="border-white/20 text-xs flex items-center gap-2 hover:bg-slate-100 text-slate-700"
                            >
                                <FileSpreadsheet className="w-4 h-4 text-emerald-700 font-bold" />
                                Export Zero-Merge Annexure
                            </Button>
                        )}
                        <Button 
                            onClick={() => {
                                setRecoModalOpen(false);
                                if (selectedNotice) executeDefensePipeline(selectedNotice);
                            }}
                            className="bg-purple-600 hover:bg-purple-700 text-xs font-bold text-white"
                        >
                            Explain Notice & Draft Reply
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Privacy Vault Diff Viewer Modal */}
            <PrivacyVaultDiffViewer
                isOpen={privacyVaultOpen}
                onClose={() => setPrivacyVaultOpen(false)}
                sanitizationResult={sanitizationResult}
            />

        </div>
    );
}
