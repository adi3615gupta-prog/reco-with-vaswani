import React, { useState, useReducer, useMemo } from 'react';
import { Zap, AlertTriangle, Search, FileText, BarChart2, ArrowLeft, Loader2, Download, ShieldCheck, Lock, Wifi, WifiOff, RefreshCw, Server } from 'lucide-react';
import {
    fetchVouchersForForensics,
    fetchLedgerClassifications,
    pingTally,
    fetchCompanyInfo,
    type TallyVoucherType
} from '@/lib/tallyApi';
import {
    detectVoucherNumberGaps,
    applyBenfordsLaw,
    analyzeJournalEntries,
    exportForensicAuditToExcel,
    type ForensicObservation,
    type BenfordAnalysisResult
} from '@/lib/auditEngine';
import { getApiBase, getAuthToken } from '@/lib/api';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

const VOUCHER_TYPES: TallyVoucherType[] = ['Sales', 'Purchase', 'Journal', 'Credit Note', 'Debit Note'];

interface ForensicState {
    voucherType: TallyVoucherType;
    fromDate: string;
    toDate: string;
    minAmount: number;
    maxAmountCap: number;
}

type ForensicAction =
    | { type: 'SET_VOUCHER_TYPE'; payload: TallyVoucherType }
    | { type: 'SET_FROM_DATE'; payload: string }
    | { type: 'SET_TO_DATE'; payload: string }
    | { type: 'SET_MIN_AMOUNT'; payload: number }
    | { type: 'SET_MAX_AMOUNT_CAP'; payload: number };

const initialState: ForensicState = {
    voucherType: 'Sales',
    fromDate: '2024-04-01',
    toDate: '2025-03-31',
    minAmount: 0,
    maxAmountCap: 0
};

function reducer(state: ForensicState, action: ForensicAction): ForensicState {
    switch (action.type) {
        case 'SET_VOUCHER_TYPE':
            return { ...state, voucherType: action.payload };
        case 'SET_FROM_DATE':
            return { ...state, fromDate: action.payload };
        case 'SET_TO_DATE':
            return { ...state, toDate: action.payload };
        case 'SET_MIN_AMOUNT':
            return { ...state, minAmount: action.payload };
        case 'SET_MAX_AMOUNT_CAP':
            return { ...state, maxAmountCap: action.payload };
        default:
            return state;
    }
}

export default function ForensicAudit({ 
    onBack, 
    tallyPort = 9000, 
    companyName = '', 
    connectionStatus = 'disconnected',
    setTallyPort,
    setCompanyName,
    setConnectionStatus
}: { 
    onBack: () => void;
    tallyPort?: number;
    companyName?: string;
    connectionStatus?: 'disconnected' | 'connecting' | 'connected' | 'error';
    setTallyPort: (port: number) => void;
    setCompanyName: (name: string) => void;
    setConnectionStatus: (status: 'disconnected' | 'connecting' | 'connected' | 'error') => void;
}) {
    const [state, dispatch] = useReducer(reducer, initialState);
    const [isLoading, setIsLoading] = useState(false);

    const connectToTally = async () => {
        setConnectionStatus('connecting');
        try {
            const config = { host: 'localhost', port: tallyPort };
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

    // Raw datasets stored in state
    const [rawVouchers, setRawVouchers] = useState<any[]>([]);
    const [rawDetailedAmounts, setRawDetailedAmounts] = useState<number[]>([]);

    // Ledger Classifications cached in state
    const [revenueLedgers, setRevenueLedgers] = useState<string[]>([]);
    const [expenseLedgers, setExpenseLedgers] = useState<string[]>([]);

    // Table sorting configs
    const [gapSort, setGapSort] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(null);
    const [journalSort, setJournalSort] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(null);

    const handleRunAnalysis = async () => {
        setIsLoading(true);
        setRawVouchers([]);
        setRawDetailedAmounts([]);
        toast.info(`Fetching data for '${state.voucherType}' vouchers...`);

        const config = { host: 'localhost', port: tallyPort, company: companyName };

        try {
            // Log audit trail
            try {
                const username = localStorage.getItem('np_username') || 'Unknown';
                await fetch(`${getApiBase()}/audit`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${getAuthToken()}`
                    },
                    body: JSON.stringify({
                        action: `Forensic audit analysis triggered`,
                        details: `User ${username} ran forensic analysis on ${state.voucherType} vouchers for period ${state.fromDate} to ${state.toDate}.`
                    })
                });
            } catch (err) {
                console.error("Failed to log forensic audit trail:", err);
            }

            // 1. Check & Fetch Ledger Classifications if Journal
            if (state.voucherType === 'Journal' && revenueLedgers.length === 0) {
                toast.info('Fetching ledger group structures...');
                const classifications = await fetchLedgerClassifications(config);
                setRevenueLedgers(classifications.revenueLedgers);
                setExpenseLedgers(classifications.expenseLedgers);
            }

            // 2. Fetch data for Gap Detection & Journal Analysis
            const forensicVouchers = await fetchVouchersForForensics(state.voucherType, state.fromDate, state.toDate, config);
            setRawVouchers(forensicVouchers);

            // 3. Extract amounts for Benford's Law (already fetched in forensicVouchers!)
            if (forensicVouchers.length > 0) {
                const amounts = forensicVouchers.map(v => v.amount);
                setRawDetailedAmounts(amounts);
            }

            toast.success('Forensic analysis complete!');
        } catch (error: any) {
            toast.error('Analysis Failed', { description: error.message });
        } finally {
            setIsLoading(false);
        }
    };

    // Advanced memoized observations
    const gapResults = useMemo(() => {
        // Apply minimum amount filter if applicable
        const filtered = state.minAmount > 0
            ? rawVouchers.filter(v => v.amount === 0 || v.amount >= state.minAmount)
            : rawVouchers;
        return detectVoucherNumberGaps(filtered);
    }, [rawVouchers, state.minAmount]);

    const benfordAnalysis = useMemo(() => {
        return applyBenfordsLaw(rawDetailedAmounts, state.maxAmountCap);
    }, [rawDetailedAmounts, state.maxAmountCap]);
    const benfordResults = benfordAnalysis.results;

    const journalResults = useMemo(() => {
        if (state.voucherType !== 'Journal') return [];
        const filtered = state.minAmount > 0
            ? rawVouchers.filter(v => v.amount === undefined || v.amount >= state.minAmount)
            : rawVouchers;
        return analyzeJournalEntries(filtered, revenueLedgers, expenseLedgers);
    }, [rawVouchers, state.voucherType, revenueLedgers, expenseLedgers, state.minAmount]);

    // Sorting Helper
    const getSortedData = (data: any[], config: { key: string; direction: 'asc' | 'desc' } | null) => {
        if (!config || !config.key) return data;
        const sorted = [...data];
        sorted.sort((a, b) => {
            let aVal = a[config.key];
            let bVal = b[config.key];
            
            if (config.key === 'severity') {
                const map: Record<string, number> = { High: 3, Medium: 2, Low: 1 };
                aVal = map[aVal] || 0;
                bVal = map[bVal] || 0;
            }

            if (aVal === undefined) return 1;
            if (bVal === undefined) return -1;
            if (aVal < bVal) return config.direction === 'asc' ? -1 : 1;
            if (aVal > bVal) return config.direction === 'asc' ? 1 : -1;
            return 0;
        });
        return sorted;
    };

    const sortedGapResults = useMemo(() => getSortedData(gapResults, gapSort), [gapResults, gapSort]);
    const sortedJournalResults = useMemo(() => getSortedData(journalResults, journalSort), [journalResults, journalSort]);

    const requestSort = (type: 'gap' | 'journal', key: string) => {
        const setSort = type === 'gap' ? setGapSort : setJournalSort;
        const currentSort = type === 'gap' ? gapSort : journalSort;
        let direction: 'asc' | 'desc' = 'asc';
        if (currentSort && currentSort.key === key && currentSort.direction === 'asc') {
            direction = 'desc';
        }
        setSort({ key, direction });
    };

    // CSV Exporter
    const exportToCSV = (data: any[], headers: string[], filename: string) => {
        if (data.length === 0) {
            toast.warning('No data available to export');
            return;
        }
        const csvRows = [headers.join(',')];
        for (const row of data) {
            const values = headers.map(header => {
                const val = row[header] !== undefined ? row[header] : '';
                // Escape commas and double quotes
                const escaped = ('' + val).replace(/"/g, '""');
                return `"${escaped}"`;
            });
            csvRows.push(values.join(','));
        }
        const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', `${filename}.csv`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        toast.success(`Exported ${filename}.csv successfully!`);
    };

    const getSeverityClass = (severity: 'High' | 'Medium' | 'Low') => {
        switch (severity) {
            case 'High': return 'text-rose-500 font-bold bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/20';
            case 'Medium': return 'text-amber-500 font-bold bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20';
            case 'Low': return 'text-blue-600 font-bold bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20';
            default: return '';
        }
    };

    const getConformityClass = (conformity: string) => {
        if (conformity.includes('Close') || conformity.includes('Acceptable')) {
            return 'bg-emerald-500/15 text-emerald-600 border border-emerald-500/20';
        }
        if (conformity.includes('Marginally')) {
            return 'bg-amber-500/15 text-amber-700 border border-amber-500/20';
        }
        if (conformity.includes('Nonconformity')) {
            return 'bg-rose-500/15 text-rose-600 border border-rose-500/20';
        }
        return 'bg-slate-800 text-slate-500 border border-slate-200';
    };

    const handleExportForensicExcel = () => {
        if (benfordResults.length === 0 && gapResults.length === 0 && journalResults.length === 0) {
            toast.warning('No forensic analysis results available to export. Run analysis first.');
            return;
        }
        exportForensicAuditToExcel(benfordResults, gapResults, journalResults, companyName || 'Company', state.toDate);
        toast.success("Forensic Fraud Audit Excel report generated!");
    };

    return (
        <div className="p-4 sm:p-6 space-y-5 text-slate-800 bg-slate-50 min-h-screen font-sans">
            {/* Header: back and title on the left, actions on the right */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <Button variant="outline" size="icon" onClick={onBack} aria-label="Back" className="bg-white border-slate-200 hover:bg-slate-100">
                        <ArrowLeft className="h-4 w-4" />
                    </Button>
                    <div>
                        <h1 className="text-lg font-semibold text-slate-900">Forensic toolkit</h1>
                        <p className="text-xs text-slate-500">
                            {connectionStatus === 'connected' ? companyName : 'Not connected to Tally'} · Port {tallyPort}
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        onClick={connectToTally}
                        disabled={connectionStatus === 'connecting'}
                        className="h-9 bg-slate-800 hover:bg-slate-100 border border-slate-200 text-white text-xs font-medium"
                    >
                        {connectionStatus === 'connecting' ? (
                            <RefreshCw className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                        ) : connectionStatus === 'connected' ? (
                            <Wifi className="w-3.5 h-3.5 mr-1.5 text-emerald-600" />
                        ) : (
                            <WifiOff className="w-3.5 h-3.5 mr-1.5 text-rose-600" />
                        )}
                        {connectionStatus === 'connected' ? 'Connected' : 'Connect to Tally'}
                    </Button>
                    <Button onClick={handleExportForensicExcel} className="h-9 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium">
                        <Download className="w-3.5 h-3.5 mr-1.5" /> Export
                    </Button>
                </div>
            </div>

            {/* Filters: one row, Run on the right */}
            <div className="flex flex-wrap items-end gap-3 bg-white border border-slate-200 rounded-xl p-4">
                <div className="min-w-[160px]">
                    <label className="text-[11px] text-slate-500">Voucher type</label>
                    <Select value={state.voucherType} onValueChange={(v) => dispatch({ type: 'SET_VOUCHER_TYPE', payload: v as TallyVoucherType })}>
                        <SelectTrigger className="bg-slate-50 border-slate-200 text-slate-900 mt-1 h-9">
                            <SelectValue placeholder="Select voucher type" />
                        </SelectTrigger>
                        <SelectContent className="bg-white border-slate-200 text-slate-800">
                            {VOUCHER_TYPES.map(vt => <SelectItem key={vt} value={vt}>{vt}</SelectItem>)}
                        </SelectContent>
                    </Select>
                </div>
                <div>
                    <label className="text-[11px] text-slate-500">From</label>
                    <Input type="date" value={state.fromDate} onChange={e => dispatch({ type: 'SET_FROM_DATE', payload: e.target.value })} className="bg-slate-50 border-slate-200 text-slate-900 mt-1 h-9" />
                </div>
                <div>
                    <label className="text-[11px] text-slate-500">To</label>
                    <Input type="date" value={state.toDate} onChange={e => dispatch({ type: 'SET_TO_DATE', payload: e.target.value })} className="bg-slate-50 border-slate-200 text-slate-900 mt-1 h-9" />
                </div>
                <div>
                    <label className="text-[11px] text-slate-500">Minimum amount (₹)</label>
                    <Input type="number" placeholder="e.g. 5000" value={state.minAmount || ''} onChange={e => dispatch({ type: 'SET_MIN_AMOUNT', payload: parseFloat(e.target.value) || 0 })} className="bg-slate-50 border-slate-200 text-slate-900 mt-1 h-9 w-36" />
                </div>
                <div>
                    <label className="text-[11px] text-slate-500">Tally port</label>
                    <Input type="number" value={tallyPort} onChange={(e) => setTallyPort(Number(e.target.value))} className="bg-slate-50 border-slate-200 text-slate-900 mt-1 h-9 w-24 font-mono" />
                </div>
                <Button onClick={handleRunAnalysis} disabled={isLoading} className="h-9 ml-auto bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium">
                    {isLoading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Zap className="mr-1.5 h-4 w-4" />}
                    Run analysis
                </Button>
            </div>

            {/* Results: one clean section per check */}
            <div className="space-y-5">
                {/* Voucher numbering gaps */}
                <section className="bg-white border border-slate-200 rounded-xl p-4">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                        <h2 className="text-sm font-medium text-slate-900">Voucher numbering gaps <span className="text-slate-500 font-normal">({sortedGapResults.length})</span></h2>
                        {gapResults.length > 0 && (
                            <Button size="sm" variant="outline" onClick={() => exportToCSV(gapResults, ['voucherNumber', 'date', 'type', 'severity', 'description', 'recommendation'], 'voucher_numbering_gaps')} className="h-8 text-xs bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200">
                                <Download className="w-3.5 h-3.5 mr-1" /> Export CSV
                            </Button>
                        )}
                    </div>
                    {sortedGapResults.length > 0 ? (
                        <div className="overflow-x-auto mt-2">
                            <Table className="w-full text-left text-xs">
                                <TableHeader className="text-slate-500">
                                    <TableRow className="hover:bg-transparent border-slate-200">
                                        <TableHead onClick={() => requestSort('gap', 'voucherNumber')} className="cursor-pointer hover:text-slate-900">Voucher no.</TableHead>
                                        <TableHead onClick={() => requestSort('gap', 'severity')} className="cursor-pointer hover:text-slate-900">Severity</TableHead>
                                        <TableHead onClick={() => requestSort('gap', 'description')} className="cursor-pointer hover:text-slate-900">Description</TableHead>
                                        <TableHead onClick={() => requestSort('gap', 'recommendation')} className="cursor-pointer hover:text-slate-900">Recommendation</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody className="divide-y divide-slate-200">
                                    {sortedGapResults.map((obs, i) => (
                                        <TableRow key={i} className="hover:bg-white border-slate-200">
                                            <TableCell className="font-medium text-slate-800">{obs.voucherNumber || 'N/A'}</TableCell>
                                            <TableCell><span className={getSeverityClass(obs.severity)}>{obs.severity}</span></TableCell>
                                            <TableCell className="max-w-md text-slate-500">{obs.description}</TableCell>
                                            <TableCell className="max-w-md text-slate-500">{obs.recommendation}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                    ) : <p className="text-xs text-slate-500 py-6 text-center">No voucher gaps found, or analysis not run yet.</p>}
                </section>

                {/* Benford's Law */}
                <section className="bg-white border border-slate-200 rounded-xl p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                        <h2 className="text-sm font-medium text-slate-900">Benford&apos;s Law check</h2>
                        <div className="flex items-center gap-2">
                            {benfordAnalysis.results.length > 0 && (
                                <span className={`text-[11px] font-medium px-2.5 py-1 rounded-full ${getConformityClass(benfordAnalysis.conformity)}`}>
                                    {benfordAnalysis.conformity}
                                </span>
                            )}
                            {benfordAnalysis.results.length > 0 && (
                                <Button size="sm" variant="outline" onClick={() => exportToCSV(benfordAnalysis.results, ['digit', 'actualCount', 'actualPercentage', 'benfordPercentage', 'difference', 'isAnomaly'], 'benfords_law_statistics')} className="h-8 text-xs bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200">
                                    <Download className="w-3.5 h-3.5 mr-1" /> Export CSV
                                </Button>
                            )}
                        </div>
                    </div>
                    {benfordAnalysis.results.length > 0 ? (
                        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 mt-4">
                            <div className="lg:col-span-3 h-72">
                                <ResponsiveContainer width="100%" height="100%">
                                    <ComposedChart data={benfordAnalysis.results} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                                        <XAxis dataKey="digit" stroke="#64748b" tick={{ fontSize: 10 }} label={{ value: 'First digit', position: 'insideBottom', offset: -5, fill: '#64748b', fontSize: 10 }} />
                                        <YAxis unit="%" stroke="#64748b" tick={{ fontSize: 10 }} />
                                        <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#f8fafc', fontSize: 11 }} formatter={(value: any) => typeof value === 'number' ? `${value.toFixed(2)}%` : value} />
                                        <Legend wrapperStyle={{ fontSize: 11 }} />
                                        <Bar dataKey="actualPercentage" fill="#3b82f6" name="Actual" barSize={22} radius={[2, 2, 0, 0]} />
                                        <Line type="monotone" dataKey="benfordPercentage" stroke="#f43f5e" strokeWidth={2} strokeDasharray="5 5" name="Expected" dot={{ r: 3 }} />
                                    </ComposedChart>
                                </ResponsiveContainer>
                            </div>
                            <div className="lg:col-span-2 overflow-x-auto">
                                <p className="text-xs text-slate-500 mb-2">MAD: <span className="font-mono text-slate-800">{benfordAnalysis.mad}</span></p>
                                <Table className="w-full text-left text-xs">
                                    <TableHeader className="text-slate-500">
                                        <TableRow className="hover:bg-transparent border-slate-200">
                                            <TableHead>Digit</TableHead>
                                            <TableHead>Actual</TableHead>
                                            <TableHead>Expected</TableHead>
                                            <TableHead>Difference</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody className="divide-y divide-slate-200">
                                        {benfordAnalysis.results.map((res) => (
                                            <TableRow key={res.digit} className={`border-slate-200 ${res.isAnomaly ? 'bg-rose-500/5' : ''}`}>
                                                <TableCell className="font-medium text-slate-800">{res.digit}</TableCell>
                                                <TableCell className="font-mono text-slate-700">{res.actualPercentage.toFixed(2)}%</TableCell>
                                                <TableCell className="font-mono text-slate-500">{res.benfordPercentage.toFixed(2)}%</TableCell>
                                                <TableCell className={`font-mono ${res.isAnomaly ? 'text-rose-600' : 'text-slate-700'}`}>
                                                    {res.difference > 0 ? '+' : ''}{res.difference.toFixed(2)}%
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        </div>
                    ) : <p className="text-xs text-slate-500 py-6 text-center">No data for Benford&apos;s Law, or analysis not run yet.</p>}
                </section>

                {/* Journal entry anomalies */}
                {state.voucherType === 'Journal' && (
                    <section className="bg-white border border-slate-200 rounded-xl p-4">
                        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                            <h2 className="text-sm font-medium text-slate-900">Journal entry anomalies <span className="text-slate-500 font-normal">({sortedJournalResults.length})</span></h2>
                            {journalResults.length > 0 && (
                                <Button size="sm" variant="outline" onClick={() => exportToCSV(journalResults, ['voucherNumber', 'date', 'partyName', 'amount', 'type', 'severity', 'description', 'recommendation'], 'journal_entry_anomalies')} className="h-8 text-xs bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200">
                                    <Download className="w-3.5 h-3.5 mr-1" /> Export CSV
                                </Button>
                            )}
                        </div>
                        {sortedJournalResults.length > 0 ? (
                            <div className="overflow-x-auto mt-2">
                                <Table className="w-full text-left text-xs">
                                    <TableHeader className="text-slate-500">
                                        <TableRow className="hover:bg-transparent border-slate-200">
                                            <TableHead onClick={() => requestSort('journal', 'date')} className="cursor-pointer hover:text-slate-900">Date</TableHead>
                                            <TableHead onClick={() => requestSort('journal', 'voucherNumber')} className="cursor-pointer hover:text-slate-900">Voucher no.</TableHead>
                                            <TableHead onClick={() => requestSort('journal', 'partyName')} className="cursor-pointer hover:text-slate-900">Party ledger</TableHead>
                                            <TableHead onClick={() => requestSort('journal', 'amount')} className="cursor-pointer hover:text-slate-900">Amount (₹)</TableHead>
                                            <TableHead onClick={() => requestSort('journal', 'severity')} className="cursor-pointer hover:text-slate-900">Severity</TableHead>
                                            <TableHead onClick={() => requestSort('journal', 'description')} className="cursor-pointer hover:text-slate-900">Anomaly</TableHead>
                                            <TableHead>Recommendation</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody className="divide-y divide-slate-200">
                                        {sortedJournalResults.map((obs, i) => (
                                            <TableRow key={i} className="hover:bg-white border-slate-200">
                                                <TableCell className="text-slate-700">{obs.date}</TableCell>
                                                <TableCell className="text-slate-800 font-medium">{obs.voucherNumber}</TableCell>
                                                <TableCell className="text-slate-700 max-w-[140px] truncate" title={obs.partyName}>{obs.partyName}</TableCell>
                                                <TableCell className="font-mono text-slate-700">{obs.amount !== undefined ? obs.amount.toLocaleString('en-IN') : '-'}</TableCell>
                                                <TableCell><span className={getSeverityClass(obs.severity)}>{obs.severity}</span></TableCell>
                                                <TableCell className="max-w-xs text-slate-500">{obs.description}</TableCell>
                                                <TableCell className="max-w-xs text-slate-500">{obs.recommendation}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        ) : <p className="text-xs text-slate-500 py-6 text-center">No journal anomalies found, or analysis not run yet.</p>}
                    </section>
                )}
            </div>
        </div>
    );
}