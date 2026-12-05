import React, { useState } from 'react';
import { Search, Download, RefreshCw, Wifi, Users, Building2, Scale, FileText, Receipt, Percent, Wallet, IndianRupee, ChevronDown, ChevronUp, Info } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  PARTY_REMARK_PRESETS,
  SMALL_BALANCE_LIMIT,
  bookingPendingOf,
  WRITE_OFF_REASON,
  bookingReasons,
  flagReasons,
  isOpeningOnly,
  isSmallBalance,
  recommendationFor,
  splitTdsRunsByClient,
  type PartyLedgerRow,
  type TdsIssueRow,
  type TdsRunRef,
  type WriteOff
} from '@/lib/partyLedgerScan';
import { exportPartyWorkbook, type PartyQueryRow } from '@/lib/partyLedgerExcel';

type TabId = 'debtors' | 'creditors' | 'small' | 'booking-debtors' | 'booking-creditors' | 'tds';

type FlagFilter = 'all' | 'wrong-side' | 'written-off' | 'opening' | 'unmatched' | 'tds-missing' | 'tds-short' | 'queries';

const FLAG_FILTER_OPTIONS: { value: FlagFilter; label: string }[] = [
  { value: 'all', label: 'All flags' },
  { value: 'wrong-side', label: 'Wrong-side balance' },
  { value: 'written-off', label: 'Written off to P&L' },
  { value: 'opening', label: 'Opening balance only' },
  { value: 'unmatched', label: 'Unmatched payments' },
  { value: 'tds-missing', label: 'TDS deducted, not booked' },
  { value: 'tds-short', label: 'TDS short deducted' },
  { value: 'queries', label: 'Has queries' }
];

export interface PartyWorkspaceProps {
  rows: PartyLedgerRow[];
  observations: any[];
  locked: boolean;
  companyName: string;
  fy: string;
  isTallyOnline: boolean;
  isPingingTally: boolean;
  isSyncingParties: boolean;
  onConnectTally: () => void;
  onSync: () => void;
  onRemark: (name: string, remarks: string) => void;
  tdsRuns: (TdsRunRef & { companyName?: string })[]; // saved TDS recos for this FY, all clients
  clientName: string;
  tallyName: string;
  selectedTdsRunId: string;
  onSelectTdsRun: (id: string) => void;
  tdsUnmatched?: string[]; // TDS-issue parties in the reco that are not among the creditors shown
  tdsReco?: { runId: string; label: string; issues: TdsIssueRow[]; savedAt: string }; // chosen reco and its TDS issues
}

type Tone = 'rose' | 'amber' | 'emerald' | 'sky' | 'violet' | 'indigo' | 'slate';

const TONE: Record<Tone, string> = {
  rose: 'bg-rose-50 text-rose-700 ring-rose-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  sky: 'bg-sky-50 text-sky-700 ring-sky-200',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200',
  indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  slate: 'bg-slate-100 text-slate-600 ring-slate-200'
};

const DOT: Record<Tone, string> = {
  rose: 'bg-rose-500', amber: 'bg-amber-500', emerald: 'bg-emerald-500', sky: 'bg-sky-500',
  violet: 'bg-violet-500', indigo: 'bg-indigo-500', slate: 'bg-slate-400'
};

const fmt = (n: number) => `${n < 0 ? '−' : ''}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const panText = (p: string) => (!p || p.toUpperCase().includes('MISSING') ? 'PAN missing' : `PAN ${p}`);

const Badge = ({ tone, children, title }: { tone: Tone; children: React.ReactNode; title?: string }) => (
  <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${TONE[tone]}`}>
    {children}
  </span>
);

const Tile = ({ label, value, hint, tone, icon: Icon }: { label: string; value: React.ReactNode; hint?: string; tone: Tone; icon: LucideIcon }) => (
  <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ring-1 ring-inset ${TONE[tone]}`}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
    </span>
    <div className="min-w-0">
      <div className="truncate text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="font-mono text-base font-bold leading-tight tabular-nums text-slate-900">{value}</div>
      {hint && <div className="truncate text-[11px] text-slate-500">{hint}</div>}
    </div>
  </div>
);

const writeOffTotal = (list?: WriteOff[]) => (list || []).reduce((s, w) => s + w.amount, 0);

/** Sum of the estimated GST to reverse; null when any write-off has no GST split. */
const writeOffGst = (list?: WriteOff[]): number | null => {
  if (!list || list.length === 0 || list.some(w => w.gstToReverse === null)) return null;
  return list.reduce((s, w) => s + (w.gstToReverse || 0), 0);
};

const DetailCard = ({ title, subtitle, tone, children }: { title: string; subtitle: string; tone: Tone; children: React.ReactNode }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-4">
    <div className="flex items-center gap-2">
      <span className={`h-2 w-2 rounded-full ${DOT[tone]}`} aria-hidden="true" />
      <p className="text-[13px] font-bold text-slate-900">{title}</p>
    </div>
    <p className="mb-3 mt-0.5 text-[12px] text-slate-500">{subtitle}</p>
    {children}
  </div>
);

const severityTone: Record<string, Tone> = { High: 'rose', Medium: 'amber', Low: 'slate' };

const BOOKING_NOTE: Record<'booking-debtors' | 'booking-creditors', string> = {
  'booking-debtors': 'Debtors whose receipt or sale is not booked: advance received, or an opening balance with no transaction this FY. Book the bill or confirm the balance.',
  'booking-creditors': 'Creditors whose payment or purchase is not booked: advance paid, an opening balance with no transaction this FY, or a TDS issue from the saved TDS reco (deducted but not booked, or short deducted). Book the entry or confirm the balance.'
};

export default function PartyWorkspace(props: PartyWorkspaceProps) {
  const { rows, observations, locked, companyName, fy, isTallyOnline, isPingingTally, isSyncingParties } = props;
  const [tab, setTab] = useState<TabId>('debtors');
  const [search, setSearch] = useState('');
  const [flagFilter, setFlagFilter] = useState<FlagFilter>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [qSearch, setQSearch] = useState('');
  const [qCategory, setQCategory] = useState('All');
  const [tdsClientPick, setTdsClientPick] = useState<string>('');

  const q = search.trim().toLowerCase();
  const matchesSearch = (r: PartyLedgerRow) => !q || r.name.toLowerCase().includes(q) || (r.gstin || '').toLowerCase().includes(q);
  const matchesFlag = (r: PartyLedgerRow) => {
    switch (flagFilter) {
      case 'wrong-side': return r.abnormal;
      case 'written-off': return (r.writeOffs || []).length > 0;
      case 'opening': return isOpeningOnly(r);
      case 'unmatched': return (r.unbookedPayments || []).length > 0;
      case 'tds-missing': return (r.tdsIssues || []).some(t => t.kind === 'Missing in Books');
      case 'tds-short': return (r.tdsIssues || []).some(t => t.kind === 'Short Deducted');
      case 'queries': return (r.queries || []).length > 0;
      default: return true;
    }
  };
  const matchesView = (r: PartyLedgerRow) => matchesSearch(r) && matchesFlag(r);

  const debtorsAll = rows.filter(r => r.group === 'Sundry Debtors');
  const creditorsAll = rows.filter(r => r.group === 'Sundry Creditors');
  const smallAll = rows.filter(isSmallBalance);
  const bookingDebtorsAll = debtorsAll.filter(r => bookingReasons(r).length > 0);
  const bookingCreditorsAll = creditorsAll.filter(r => bookingReasons(r).length > 0);
  const wrongSideCount = rows.filter(r => r.abnormal).length;
  const queryRows: PartyQueryRow[] = observations.map((o: any) => ({
    partyName: o.partyName,
    category: o.category,
    severity: o.severity,
    text: o.queryDescription,
    suggestedAction: o.suggestedAction,
    amount: o.amount,
    status: o.status
  }));

  const tabs: { id: TabId; label: string; count: number; alert?: boolean }[] = [
    { id: 'debtors', label: 'Debtors', count: debtorsAll.length },
    { id: 'creditors', label: 'Creditors', count: creditorsAll.length },
    { id: 'small', label: 'Small balances', count: smallAll.length },
    { id: 'booking-debtors', label: 'Needs booking · Debtors', count: bookingDebtorsAll.length, alert: bookingDebtorsAll.length > 0 },
    { id: 'booking-creditors', label: 'Needs booking · Creditors', count: bookingCreditorsAll.length, alert: bookingCreditorsAll.length > 0 },
    { id: 'tds', label: 'TDS issues', count: props.tdsReco?.issues.length || 0, alert: (props.tdsReco?.issues.length || 0) > 0 }
  ];

  // ─── Balance table: debtors, creditors, small balances, needs booking ───
  const renderBalanceTable = (list: PartyLedgerRow[], showGroup: boolean, reasonColumn: boolean) => {
    if (list.length === 0) {
      return <p className="px-5 py-12 text-center text-sm text-slate-500">No parties in this view.</p>;
    }
    const total = list.reduce((s, r) => s + Math.abs(r.closingBalance), 0);
    const wrong = list.filter(r => r.abnormal).length;
    const queryTotal = list.reduce((s, r) => s + (r.queries?.length || 0), 0);
    return (
      <div className="overflow-x-auto">
        <table className="w-full min-w-[880px] border-collapse text-left text-[13px]">
          <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <tr className="border-y border-slate-200">
              <th scope="col" className="w-[30%] px-4 py-2.5 text-left">Party</th>
              <th scope="col" className="w-[13%] px-4 py-2.5 text-right">Balance</th>
              <th scope="col" className="w-[27%] px-4 py-2.5 text-left">{reasonColumn ? 'Why it needs booking' : 'Flag'}</th>
              <th scope="col" className="w-[11%] px-4 py-2.5 text-left">Bills</th>
              <th scope="col" className="w-[9%] px-4 py-2.5 text-left">Queries</th>
              <th scope="col" className="px-4 py-2.5 text-left">Remarks</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((r, i) => {
              const reasons = reasonColumn ? bookingReasons(r) : flagReasons(r);
              const rec = recommendationFor(r);
              const open = (r.bills || []).length;
              const unmatchedPay = (r.unbookedPayments || []).length;
              const isDr = r.closingBalance >= 0;
              const isOpen = expanded === r.name;
              const hasDetail = r.bills !== undefined && (open > 0 || unmatchedPay > 0 || (r.writeOffs || []).length > 0);
              const queries = r.queries || [];
              return (
                <React.Fragment key={`${r.name}-${i}`}>
                  <tr className={`align-top transition-colors hover:bg-indigo-50/40 ${isOpen ? 'bg-indigo-50/30' : ''}`}>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">{r.name}</span>
                        {showGroup && (
                          <Badge tone={r.group === 'Sundry Debtors' ? 'sky' : 'violet'}>
                            {r.group === 'Sundry Debtors' ? 'Debtor' : 'Creditor'}
                          </Badge>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-400">{r.gstin || 'No GSTIN'}</div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="font-mono font-semibold tabular-nums text-slate-900">{fmt(Math.abs(r.closingBalance))}</div>
                      <div className={`mt-0.5 text-[11px] font-semibold ${isDr ? 'text-emerald-700' : 'text-amber-700'}`}>{isDr ? 'Dr' : 'Cr'}</div>
                    </td>
                    <td className="px-4 py-3">
                      {reasons.length > 0 ? (
                        <ul className="space-y-1.5">
                          {reasons.map(t => {
                            const isTds = t.startsWith('TDS');
                            const issue = isTds ? (r.tdsIssues || []).find(x => (x.kind === 'Missing in Books') === t.startsWith('TDS deducted')) : undefined;
                            return (
                              <li key={t} className="flex items-start gap-2 text-[12px] font-medium text-rose-800">
                                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" aria-hidden="true" />
                                <span>
                                  {t}
                                  {issue && <span className="ml-1.5 font-mono font-semibold tabular-nums text-rose-900">{fmt(issue.amount)}</span>}
                                  {t === WRITE_OFF_REASON && <span className="ml-1.5 font-mono font-semibold tabular-nums text-rose-900">{fmt(writeOffTotal(r.writeOffs))}</span>}
                                </span>
                              </li>
                            );
                          })}
                          {rec && <li className="pl-3.5 text-[11px] leading-snug text-slate-500">{rec}</li>}
                          {(r.writeOffs || []).length > 0 && (
                            <li className="pl-3.5 text-[11px] leading-snug text-slate-500">
                              GST to reverse (est.): {writeOffGst(r.writeOffs) === null ? 'GST split not found in Tally' : <span className="font-mono font-semibold text-slate-700">{fmt(writeOffGst(r.writeOffs) || 0)}</span>}
                            </li>
                          )}
                        </ul>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[12px] text-emerald-700">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                          OK
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {r.bills === undefined ? (
                        <span className="text-[12px] text-slate-400" title="Sync from Tally to load bills">Not synced</span>
                      ) : !hasDetail ? (
                        <span className="text-[12px] text-slate-400">None</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setExpanded(isOpen ? null : r.name)}
                          aria-expanded={isOpen}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-50 px-2.5 py-1 text-[12px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200 hover:bg-indigo-100"
                        >
                          {open} open
                          {unmatchedPay > 0 && <span className="text-amber-700">· {unmatchedPay} unmatched</span>}
                          {isOpen ? <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />}
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {queries.length > 0 ? (
                        <Badge tone="amber" title={queries.map(qq => `${qq.category}: ${qq.text}`).join('\n')}>
                          {queries.length} {queries.length === 1 ? 'query' : 'queries'}
                        </Badge>
                      ) : (
                        <span className="text-[12px] text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="text"
                        list="party-remark-presets"
                        disabled={locked}
                        value={r.remarks || ''}
                        onChange={e => props.onRemark(r.name, e.target.value)}
                        aria-label={`Remarks for ${r.name}`}
                        placeholder="Add remark"
                        className="h-8 w-full min-w-[180px] rounded-lg border border-slate-200 bg-white px-2.5 text-[12px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:bg-slate-50 disabled:opacity-60"
                      />
                    </td>
                  </tr>
                  {isOpen && hasDetail && (
                    <tr className="bg-slate-50/70">
                      <td colSpan={6} className="px-4 py-4">
                        <div className="grid gap-4 lg:grid-cols-2">
                          {open > 0 && (
                            <DetailCard title="Open bills" subtitle="FIFO-aged over the FY, oldest first" tone="indigo">
                              <table className="w-full text-[12px]">
                                <thead className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                  <tr className="border-b border-slate-200">
                                    <th scope="col" className="pb-1.5 text-left">Bill ref</th>
                                    <th scope="col" className="pb-1.5 text-left">Date</th>
                                    <th scope="col" className="pb-1.5 text-right">Open amount</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {(r.bills || []).map((b, bi) => (
                                    <tr key={`${b.refNo}-${bi}`}>
                                      <td className="py-1.5 font-mono">{b.refNo === 'Opening Bal' ? 'Opening balance (no FY transaction)' : b.refNo}</td>
                                      <td className="py-1.5 font-mono text-slate-600">{b.date}</td>
                                      <td className="py-1.5 text-right font-mono tabular-nums">{fmt(b.amount)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </DetailCard>
                          )}
                          {unmatchedPay > 0 && (
                            <DetailCard
                              title="Payments not matched to a bill"
                              subtitle={`Latest first · ${fmt(r.unbookedAdvance || 0)} unbooked in total`}
                              tone="rose"
                            >
                              <table className="w-full text-[12px]">
                                <thead className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                  <tr className="border-b border-slate-200">
                                    <th scope="col" className="pb-1.5 text-left">Voucher</th>
                                    <th scope="col" className="pb-1.5 text-left">Type</th>
                                    <th scope="col" className="pb-1.5 text-left">Date</th>
                                    <th scope="col" className="pb-1.5 text-right">Unmatched</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {(r.unbookedPayments || []).map((p, pi) => (
                                    <tr key={`${p.voucherNumber}-${pi}`}>
                                      <td className="py-1.5 font-mono">{p.voucherNumber || '—'}</td>
                                      <td className="py-1.5">{p.voucherType}</td>
                                      <td className="py-1.5 font-mono text-slate-600">{p.date}</td>
                                      <td className="py-1.5 text-right font-mono tabular-nums">{fmt(p.amount)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </DetailCard>
                          )}
                          {(r.writeOffs || []).length > 0 && (
                            <DetailCard
                              title="Written off to P&L"
                              subtitle="Creditor debited against an income ledger, no bank in the voucher. GST to reverse is an estimate."
                              tone="rose"
                            >
                              <table className="w-full text-[12px]">
                                <thead className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                  <tr className="border-b border-slate-200">
                                    <th scope="col" className="pb-1.5 text-left">Voucher</th>
                                    <th scope="col" className="pb-1.5 text-left">Income ledger</th>
                                    <th scope="col" className="pb-1.5 text-left">Date</th>
                                    <th scope="col" className="pb-1.5 text-right">Written off</th>
                                    <th scope="col" className="pb-1.5 text-right">GST to reverse</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {(r.writeOffs || []).map((w, wi) => (
                                    <tr key={`${w.voucherNumber}-${wi}`}>
                                      <td className="py-1.5 font-mono">{w.voucherType} {w.voucherNumber || '—'}</td>
                                      <td className="py-1.5">{w.incomeLedger}</td>
                                      <td className="py-1.5 font-mono text-slate-600">{w.date}</td>
                                      <td className="py-1.5 text-right font-mono tabular-nums">{fmt(w.amount)}</td>
                                      <td className="py-1.5 text-right font-mono tabular-nums">{w.gstToReverse === null ? 'No GST split' : fmt(w.gstToReverse)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                                <tfoot>
                                  <tr className="border-t border-slate-200 font-semibold text-slate-900">
                                    <td colSpan={3} className="pt-1.5">Total</td>
                                    <td className="pt-1.5 text-right font-mono tabular-nums">{fmt(writeOffTotal(r.writeOffs))}</td>
                                    <td className="pt-1.5 text-right font-mono tabular-nums">{writeOffGst(r.writeOffs) === null ? '—' : fmt(writeOffGst(r.writeOffs) || 0)}</td>
                                  </tr>
                                </tfoot>
                              </table>
                              <p className="mt-2 text-[11px] leading-snug text-slate-500">
                                If the purchase ITC was availed and the creditor is not paid, the GST is reversed in GSTR-3B Table 4(B)(2) (Rule 37 / Sec 16(2)(c)). Confirm the period and interest with the GST position.
                              </p>
                            </DetailCard>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
          <tfoot className="border-t border-slate-200 bg-slate-50">
            <tr>
              <td className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total · {list.length} parties</td>
              <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900">{fmt(total)}</td>
              <td colSpan={4} className="px-4 py-2.5 text-[12px] text-slate-600">
                {wrong} on the wrong side · {queryTotal} {queryTotal === 1 ? 'query' : 'queries'}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    );
  };

  // ─── Finalisation queries (full-FY scan) ───
  const qFilter = qSearch.trim().toLowerCase();
  const categories = Array.from(new Set(queryRows.map(r => r.category))).sort();
  const visibleQueries = queryRows.filter(r =>
    (qCategory === 'All' || r.category === qCategory) &&
    (!qFilter || r.partyName.toLowerCase().includes(qFilter) || r.text.toLowerCase().includes(qFilter))
  );

  const renderQueries = () => (
    <section className="border-t border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3 pt-5">
        <div>
          <h4 className="text-[14px] font-bold text-slate-900">Finalisation queries</h4>
          <p className="mt-0.5 text-[12px] text-slate-500">{queryRows.length} from the full-FY voucher scan.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              type="text"
              aria-label="Search queries"
              placeholder="Search party or query"
              value={qSearch}
              onChange={e => setQSearch(e.target.value)}
              className="h-8 w-56 rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-[12px] outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>
          <select
            aria-label="Filter queries by category"
            value={qCategory}
            onChange={e => setQCategory(e.target.value)}
            className="h-8 max-w-[14rem] rounded-lg border border-slate-200 bg-white px-2.5 text-[12px] outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
          >
            <option value="All">All categories</option>
            {categories.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <button
            type="button"
            onClick={props.onSync}
            disabled={!isTallyOnline || isSyncingParties || locked}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-indigo-200 px-3 text-[12px] font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-40"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Re-run scan
          </button>
        </div>
      </div>
      {queryRows.length === 0 ? (
        <p className="px-5 pb-8 text-[13px] text-slate-500">No queries yet. Sync from Tally to run the scan.</p>
      ) : visibleQueries.length === 0 ? (
        <p className="px-5 pb-8 text-[13px] text-slate-500">No queries match this filter.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-left text-[13px]">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr className="border-y border-slate-200">
                <th scope="col" className="w-[18%] px-4 py-2.5 text-left">Party</th>
                <th scope="col" className="w-[15%] px-4 py-2.5 text-left">Category</th>
                <th scope="col" className="w-[9%] px-4 py-2.5 text-left">Severity</th>
                <th scope="col" className="w-[28%] px-4 py-2.5 text-left">Query</th>
                <th scope="col" className="w-[20%] px-4 py-2.5 text-left">Suggested action</th>
                <th scope="col" className="px-4 py-2.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleQueries.map((r, i) => (
                <tr key={`${r.partyName}-${i}`} className="align-top hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-semibold text-slate-900">{r.partyName}</td>
                  <td className="px-4 py-3 text-slate-700">{r.category}</td>
                  <td className="px-4 py-3">
                    <Badge tone={severityTone[r.severity] || 'slate'}>{r.severity}</Badge>
                  </td>
                  <td className="px-4 py-3 leading-snug text-slate-700">{r.text}</td>
                  <td className="px-4 py-3 leading-snug text-slate-600">{r.suggestedAction}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">{r.amount !== undefined ? fmt(r.amount) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );

  // ─── TDS picker: client first, then that client's saved recos (latest first) ───
  const tdsKey = (s?: string) => String(s || '').trim().toLowerCase();
  const latestFirst = (a: { createdAt?: string }, b: { createdAt?: string }) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  const tdsRunsAll = props.tdsRuns || [];
  const ownTdsSplit = splitTdsRunsByClient(tdsRunsAll, props.clientName, props.tallyName);
  const tdsClientOptions: string[] = [];
  const seenTdsClients = new Set<string>();
  [...ownTdsSplit.clientRuns, ...ownTdsSplit.otherRuns].forEach(r => {
    const k = tdsKey(r.companyName);
    if (k && !seenTdsClients.has(k)) { seenTdsClients.add(k); tdsClientOptions.push(String(r.companyName)); }
  });
  const isThisClient = (c: string) => tdsKey(c) !== '' && (tdsKey(c) === tdsKey(props.clientName) || tdsKey(c) === tdsKey(props.tallyName));
  const selectedRunCompany = tdsRunsAll.find(r => r.id === props.selectedTdsRunId)?.companyName;
  const effectiveTdsClient =
    (tdsClientPick && seenTdsClients.has(tdsKey(tdsClientPick))) ? tdsClientPick
      : (selectedRunCompany || ownTdsSplit.clientRuns[0]?.companyName || tdsClientOptions[0] || '');
  const tdsRecoOptions = tdsRunsAll
    .filter(r => tdsKey(r.companyName) === tdsKey(effectiveTdsClient))
    .sort(latestFirst);
  const pickTdsClient = (c: string) => {
    setTdsClientPick(c);
    const latest = tdsRunsAll.filter(r => tdsKey(r.companyName) === tdsKey(c)).sort(latestFirst)[0];
    props.onSelectTdsRun(latest?.id ?? '');
  };

  // ─── TDS issues tab: every issue of the chosen saved TDS reco, with its creditor match ───
  const renderTdsTab = () => {
    if (!props.tdsReco) {
      return <p className="px-5 py-12 text-center text-sm text-slate-500">Pick a TDS reco in the toolbar above to list its issues here.</p>;
    }
    const issues = props.tdsReco.issues;
    const unmatchedSet = new Set((props.tdsUnmatched || []).map(n => n.trim().toUpperCase()));
    const matchOf = (i: TdsIssueRow): { text: string; tone: Tone } => {
      if (rows.length === 0) return { text: 'Sync to match', tone: 'slate' };
      if (unmatchedSet.has(i.partyName.trim().toUpperCase())) return { text: 'Not in creditors', tone: 'amber' };
      return { text: 'In creditors', tone: 'emerald' };
    };
    const qt = search.trim().toLowerCase();
    const visible = issues.filter(i => !qt || i.partyName.toLowerCase().includes(qt) || i.nameIn26Q.toLowerCase().includes(qt) || i.partyPan.toLowerCase().includes(qt));
    const missing = issues.filter(i => i.status === 'Missing in Books');
    const short = issues.filter(i => i.status === 'Short Deducted');
    const bookingPending = issues.reduce((s, i) => s + bookingPendingOf(i), 0);
    const payableTotal = issues.reduce((s, i) => s + (i.requiredTds - i.tracesTds), 0);
    return (
      <>
        <div className="grid grid-cols-2 gap-2 p-4 md:grid-cols-4">
          <Tile label="Deducted, not booked" value={missing.length} tone="rose" icon={Receipt} hint="Party TDS in 26Q, nothing in books" />
          <Tile label="Short deducted" value={short.length} tone="amber" icon={Percent} hint="26Q TDS below the required TDS" />
          <Tile label="Booking pending" value={fmt(bookingPending)} tone="indigo" icon={Wallet} hint="Required − Books TDS; 26Q TDS if not booked" />
          <Tile label="Payable" value={fmt(payableTotal)} tone="slate" icon={IndianRupee} hint="Required − 26Q TDS" />
        </div>
        <div className="mx-5 mb-4 flex gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-[12px] leading-relaxed text-sky-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" aria-hidden="true" />
          <p>
            Reco <span className="font-semibold">{props.tdsReco.label}</span>. <span className="font-semibold">Required TDS</span> is the correct TDS on the books.{' '}
            <span className="font-semibold">Booking pending</span> is Required − Books TDS (still to book in Tally); for "Deducted, not booked" it is the full 26Q TDS. <span className="font-semibold">Payable</span> is Required − 26Q TDS (still due as per 26Q).
          </p>
        </div>
        {visible.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-slate-500">No TDS issues match this search.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] border-collapse text-left text-[13px]">
              <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr className="border-y border-slate-200">
                  <th scope="col" className="px-4 py-2.5 text-left">Party</th>
                  <th scope="col" className="px-4 py-2.5 text-left">Section</th>
                  <th scope="col" className="px-4 py-2.5 text-left">Issue</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Required</th>
                  <th scope="col" className="px-4 py-2.5 text-right">26Q TDS</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Books TDS</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Booking pending</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Payable</th>
                  <th scope="col" className="px-4 py-2.5 text-left">Creditor match</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((i, idx) => {
                  const m = matchOf(i);
                  const isMissing = i.status === 'Missing in Books';
                  return (
                    <tr key={`${i.partyName}-${i.section}-${idx}`} className="align-top transition-colors hover:bg-indigo-50/40">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{i.partyName || i.nameIn26Q}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-400">{panText(i.partyPan)}</div>
                        {i.nameIn26Q && i.nameIn26Q !== i.partyName && <div className="text-[11px] text-slate-500">26Q name: {i.nameIn26Q}</div>}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-700">{i.section || '—'}</td>
                      <td className="px-4 py-3">
                        <Badge tone={isMissing ? 'rose' : 'amber'}>{isMissing ? 'Deducted, not booked' : 'Short deducted'}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{fmt(i.requiredTds)}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{fmt(i.tracesTds)}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{fmt(i.booksActualTds)}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">{fmt(bookingPendingOf(i))}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">{fmt(i.requiredTds - i.tracesTds)}</td>
                      <td className="px-4 py-3">
                        <Badge tone={m.tone}>{m.text}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </>
    );
  };

  const isBookingTab = tab === 'booking-debtors' || tab === 'booking-creditors';
  const bookingList = tab === 'booking-debtors' ? bookingDebtorsAll : bookingCreditorsAll;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white text-[13px] shadow-sm">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
        <div className="min-w-0">
          <h3 className="text-[16px] font-bold text-slate-900">3.11 Debtors &amp; creditors</h3>
          <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-slate-500">
            Balances as on FY end (or today, while the FY is running). Sundry Debtors with a credit balance and Sundry Creditors with a debit balance need a decision.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={props.onConnectTally}
            disabled={isPingingTally}
            className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[12px] font-semibold transition disabled:opacity-50 ${isTallyOnline ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
          >
            <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
            {isPingingTally ? 'Connecting…' : isTallyOnline ? 'Tally connected' : 'Connect Tally'}
          </button>
          <button
            type="button"
            onClick={props.onSync}
            disabled={!isTallyOnline || isSyncingParties || locked}
            title={isTallyOnline ? 'Read debtors, creditors, bills and the FY scan from Tally' : 'Connect Tally first'}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-[12px] font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncingParties ? 'animate-spin' : ''}`} aria-hidden="true" />
            {isSyncingParties ? 'Syncing…' : 'Sync from Tally'}
          </button>
          <button
            type="button"
            onClick={() => exportPartyWorkbook(rows, queryRows, companyName, fy)}
            disabled={rows.length === 0}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export Excel
          </button>
        </div>
      </div>

      {/* TDS reco toolbar: client first, then that client's reco */}
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">TDS check</span>
        </div>
        <label className="flex items-center gap-2 text-[12px] text-slate-600">
          <span className="font-medium">Client</span>
          <select
            aria-label="TDS client"
            disabled={locked || tdsClientOptions.length === 0}
            value={effectiveTdsClient}
            onChange={e => pickTdsClient(e.target.value)}
            className="h-8 min-w-[15rem] max-w-[22rem] rounded-lg border border-slate-200 bg-white px-2.5 text-[12px] outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60"
          >
            {tdsClientOptions.length === 0 && <option value="">No TDS reco saved</option>}
            {tdsClientOptions.map(c => (
              <option key={c} value={c}>{c}{isThisClient(c) ? ' (this client)' : ''}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-[12px] text-slate-600">
          <span className="font-medium">Reco saved</span>
          <select
            aria-label="TDS reco for the chosen client"
            disabled={locked || tdsRecoOptions.length === 0}
            value={props.selectedTdsRunId}
            onChange={e => props.onSelectTdsRun(e.target.value)}
            className="h-8 max-w-[16rem] rounded-lg border border-slate-200 bg-white px-2.5 text-[12px] outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60"
          >
            <option value="">{tdsRecoOptions.length === 0 ? 'No saved reco' : 'None (skip TDS check)'}</option>
            {tdsRecoOptions.map(r => (
              <option key={r.id} value={r.id}>{r.createdAt ? new Date(r.createdAt).toLocaleString('en-IN') : 'date n/a'}</option>
            ))}
          </select>
        </label>
        <p className="text-[11px] text-slate-500">Changing the reco updates the rows at once. No Tally sync needed.</p>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-2 p-4 md:grid-cols-4">
        <Tile label="Debtors" value={debtorsAll.length} tone="sky" icon={Users} hint={`${bookingDebtorsAll.length} need booking`} />
        <Tile label="Creditors" value={creditorsAll.length} tone="violet" icon={Building2} hint={`${bookingCreditorsAll.length} need booking`} />
        <Tile label="Wrong side" value={wrongSideCount} tone={wrongSideCount > 0 ? 'rose' : 'emerald'} icon={Scale} hint="Advance or excess balances" />
        <Tile label="Queries" value={queryRows.length} tone="amber" icon={FileText} hint="From the full-FY scan" />
      </div>

      {rows.length === 0 && !props.tdsReco ? (
        <div className="px-5 pb-12 pt-4 text-center">
          <p className="text-sm font-semibold text-slate-700">No debtors or creditors synced yet</p>
          <p className="mt-1 text-[12px] text-slate-500">Connect Tally, then sync from Tally.</p>
        </div>
      ) : (
        <>
          {/* Tabs and search */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3">
            <div role="tablist" aria-label="Debtors and creditors views" className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
              {tabs.map(t => {
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => { setTab(t.id); setExpanded(null); }}
                    className={`inline-flex h-8 items-center gap-2 rounded-lg px-3 text-[12px] font-semibold transition-colors ${active ? 'bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200' : 'text-slate-600 hover:text-slate-900'}`}
                  >
                    {t.label}
                    <span className={`min-w-[1.5rem] rounded-md px-1.5 py-0.5 text-center text-[11px] font-bold tabular-nums ${active ? 'bg-indigo-600 text-white' : t.alert ? 'bg-amber-100 text-amber-800' : 'bg-slate-200 text-slate-600'}`}>{t.count}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {tab !== 'tds' && (
                <select
                  aria-label="Filter by flag"
                  value={flagFilter}
                  onChange={e => setFlagFilter(e.target.value as FlagFilter)}
                  className={`h-9 rounded-xl border bg-white px-3 text-[12px] outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 ${flagFilter !== 'all' ? 'border-indigo-300 font-semibold text-indigo-700' : 'border-slate-200 text-slate-700'}`}
                >
                  {FLAG_FILTER_OPTIONS.map(o => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              )}
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  type="text"
                  aria-label="Search party or GSTIN"
                  placeholder="Search party or GSTIN"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  className="h-9 w-64 rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-[12px] outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>
          </div>

          {tab === 'small' && (
            <p className="px-5 pt-3 text-[12px] text-slate-500">Non-zero balances below ₹{SMALL_BALANCE_LIMIT.toLocaleString('en-IN')}.</p>
          )}
          {isBookingTab && (
            <div className="mx-5 mt-3 flex gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-[12px] leading-relaxed text-sky-900">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" aria-hidden="true" />
              <p>{BOOKING_NOTE[tab as 'booking-debtors' | 'booking-creditors']}</p>
            </div>
          )}
          {tab === 'booking-creditors' && (props.tdsUnmatched || []).length > 0 && (
            <div
              className="mx-5 mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[12px] text-amber-900"
              title="Usually zero balance, or the ledger is not under Sundry Creditors in Tally."
            >
              <Info className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              <span className="font-semibold">TDS in reco, not among these creditors ({props.tdsUnmatched?.length}):</span>
              {(props.tdsUnmatched || []).map(n => (
                <span key={n} className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-amber-900 ring-1 ring-inset ring-amber-200">{n}</span>
              ))}
            </div>
          )}

          <div className="mt-3">
            {tab === 'tds' && renderTdsTab()}
            {tab === 'debtors' && renderBalanceTable(debtorsAll.filter(matchesView), false, false)}
            {tab === 'creditors' && renderBalanceTable(creditorsAll.filter(matchesView), false, false)}
            {tab === 'small' && renderBalanceTable(smallAll.filter(matchesView), true, false)}
            {isBookingTab && (
              bookingList.filter(matchesView).length === 0
                ? <p className="px-5 py-12 text-center text-sm text-slate-500">Nothing needs booking here.</p>
                : renderBalanceTable(bookingList.filter(matchesView), false, true)
            )}
          </div>

          <datalist id="party-remark-presets">
            {PARTY_REMARK_PRESETS.map(p => <option key={p} value={p} />)}
          </datalist>

          {renderQueries()}
        </>
      )}
    </section>
  );
}
