import { useMemo, useState } from 'react';
import { Link2, RefreshCw, ChevronRight } from 'lucide-react';
import { pingTally, fetchAllLedgerNames, fetchAllGroupNames, type TallyConnectionConfig } from '@/lib/tallyApi';
import { computeRatios, mapTallyToInputs, type RatioResult, type TallyLedgerLike, type TallyGroupLike, type Verdict } from '@/lib/ratioAnalysis';

const VERDICT_STYLE: Record<Verdict, { label: string; cls: string }> = {
    good: { label: 'Good', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    caution: { label: 'Caution', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    bad: { label: 'Bad', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
    na: { label: 'Not available', cls: 'bg-slate-50 text-slate-600 border-slate-200' },
    info: { label: 'Amount', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
};

const fmtRupee = (n: number | null) => (n === null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`);
const fmtX = (n: number | null) => (n === null ? '—' : `${n.toFixed(2)}x`);
const fmtValue = (r: RatioResult, n: number | null) => (r.unit === 'rupee' ? fmtRupee(n) : fmtX(n));

const CARD_ORDER: RatioResult['id'][] = ['current', 'dscr', 'dp', 'debtEquity'];

export default function RatiosPanel({ port }: { port: number }) {
    const config: TallyConnectionConfig = { host: 'localhost', port };
    const [ledgers, setLedgers] = useState<TallyLedgerLike[] | null>(null);
    const [groups, setGroups] = useState<TallyGroupLike[]>([]);
    const [principal, setPrincipal] = useState<number>(0);
    const [interestNames, setInterestNames] = useState<string>('');
    const [connectState, setConnectState] = useState<'idle' | 'checking' | 'connected' | 'offline'>('idle');
    const [syncMsg, setSyncMsg] = useState<string>('');
    const [selected, setSelected] = useState<RatioResult['id'] | null>(null);
    const [revealed, setRevealed] = useState(false);

    // Ratios are derived from the last Sync plus the principal entry. No Tally call on edit.
    const ratios = useMemo(() => {
        if (!ledgers) return null;
        const interestLedgerNames = interestNames.split(',').map(n => n.trim()).filter(Boolean);
        const m = mapTallyToInputs(ledgers, { principalRepayment: principal, interestLedgerNames }, groups);
        return computeRatios(m.values, m.sources, m.dp, m.dpSources);
    }, [ledgers, groups, principal, interestNames]);

    // Connect always pings Tally now. A previous "connected" state is never reused.
    const handleConnect = async (): Promise<boolean> => {
        setConnectState('checking');
        const ok = await pingTally(config).catch(() => false);
        setConnectState(ok ? 'connected' : 'offline');
        return ok;
    };

    // Sync starts with its own fresh ping, then reads ledgers from that live connection.
    const handleSync = async () => {
        setSyncMsg('');
        const ok = await handleConnect();
        if (!ok) {
            setSyncMsg('Tally is not reachable. Open Tally with the company loaded, then try again.');
            return;
        }
        try {
            const [list, groupList] = await Promise.all([fetchAllLedgerNames(config), fetchAllGroupNames(config)]);
            setLedgers(list.map(l => ({ name: l.name, parent: l.parent, signedClosingBalance: l.signedClosingBalance ?? l.closingBalance })));
            setGroups(groupList);
            setSyncMsg(`Synced ${list.length} ledgers and ${groupList.length} groups from Tally just now.`);
        } catch (err: any) {
            setSyncMsg(err?.message || 'Sync failed.');
        }
    };

    const selectRatio = (id: RatioResult['id']) => {
        setSelected(id);
        setRevealed(false);
        requestAnimationFrame(() => requestAnimationFrame(() => setRevealed(true)));
    };

    const active = ratios?.find(r => r.id === selected) ?? null;

    return (
        <div className="space-y-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-end gap-3">
                <button type="button" onClick={() => void handleConnect()} disabled={connectState === 'checking'} className="inline-flex items-center gap-2 min-h-11 px-4 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 cursor-pointer transition-transform duration-150 ease-out active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-indigo-600">
                    <Link2 aria-hidden="true" className="w-4 h-4" />
                    {connectState === 'checking' ? 'Connecting…' : 'Connect Tally'}
                </button>
                <button type="button" onClick={() => void handleSync()} disabled={connectState === 'checking'} className="inline-flex items-center gap-2 min-h-11 px-4 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-60 cursor-pointer transition-transform duration-150 ease-out active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-indigo-600">
                    <RefreshCw aria-hidden="true" className="w-4 h-4" />
                    Sync from Tally
                </button>
                <label className="flex flex-col text-xs font-semibold text-slate-600 gap-1">
                    Principal repayment (₹, not in Tally)
                    <input type="number" min={0} value={principal} onChange={e => setPrincipal(Number(e.target.value) || 0)} className="min-h-11 w-56 px-3 rounded-xl border border-slate-200 text-sm text-slate-900" />
                </label>
                <label className="flex flex-col text-xs font-semibold text-slate-600 gap-1 w-full">
                    Loan interest ledgers (Tally ledger names, comma-separated)
                    <input type="text" value={interestNames} onChange={e => setInterestNames(e.target.value)} placeholder="e.g. HDFC Term Loan Interest, ICICI OD Interest" className="min-h-11 px-3 rounded-xl border border-slate-200 text-sm text-slate-900" />
                </label>
                <p role="status" className="text-xs text-slate-500 w-full">
                    {connectState === 'connected' && 'Tally connected. '}
                    {connectState === 'offline' && 'Tally is not reachable. '}
                    {syncMsg}
                </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {CARD_ORDER.map(id => {
                    const r = ratios?.find(x => x.id === id);
                    const verdict: Verdict = r?.verdict ?? 'na';
                    const style = VERDICT_STYLE[verdict];
                    return (
                        <button key={id} type="button" onClick={() => r && selectRatio(id)} disabled={!r || r.steps.length === 0} className={`text-left rounded-2xl border p-4 bg-white hover:bg-slate-50 cursor-pointer disabled:cursor-default min-h-11 transition-transform duration-150 ease-out active:scale-[0.99] motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-indigo-600 ${selected === id ? 'border-indigo-400 ring-1 ring-indigo-200' : 'border-slate-200'}`}>
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-bold text-slate-900">{r?.name ?? id}</span>
                                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${style.cls}`}>{style.label}</span>
                            </div>
                            <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">{r ? fmtValue(r, r.value) : '—'}</div>
                            {r && (
                                <div className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                                    Show how it is calculated <ChevronRight aria-hidden="true" className="w-3.5 h-3.5" />
                                </div>
                            )}
                        </button>
                    );
                })}
            </div>

            {active && (
                <section aria-label={`${active.name} calculation`} className="rounded-2xl border border-slate-200 bg-white p-5">
                    <h3 className="text-sm font-bold text-slate-900">{active.name}</h3>
                    <p className="text-xs text-slate-500 mt-1">{active.formula}</p>
                    <ol className="mt-4 space-y-2">
                        {active.steps.map((s, i) => (
                            <li key={`${active.id}-${i}`} style={{ transitionDelay: revealed ? `${i * 120}ms` : '0ms' }} className={`rounded-xl border border-slate-100 p-3 transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none ${revealed ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1'}`}>
                                <div className="flex items-center justify-between gap-3">
                                    <span className="text-xs font-semibold text-slate-700">{s.label}</span>
                                    <span className="text-sm font-bold text-slate-900 tabular-nums">
                                        {s.label === 'Result' && active.unit === 'x' ? fmtX(s.figure) : fmtRupee(s.figure)}
                                    </span>
                                </div>
                                {s.source && <p className="text-[11px] text-slate-500 mt-1">From: {s.source}</p>}
                            </li>
                        ))}
                    </ol>
                    <p className="mt-4 text-xs text-slate-600">Rule: {active.rule}</p>
                </section>
            )}
        </div>
    );
}
