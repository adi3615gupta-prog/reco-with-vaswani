import { useId, useMemo, useState } from 'react';
import { ChevronDown, RefreshCw, Receipt } from 'lucide-react';
import type { ExpenseAnalysis, ExpenseGroup, ExpenseIssue, ExpenseIssueKind, ExpenseSeverity } from '@/lib/expenseAnalysis';
import { expenseQueryKey } from '@/lib/expenseAnalysis';
import RemarkEditor from './RemarkEditor';

interface ExpenseAnalysisPanelProps {
  analysis?: ExpenseAnalysis;
  onSync: () => void;
  isSyncing: boolean;
  isTallyOnline: boolean;
  locked: boolean;
  /** Remarks keyed by query key */
  remarks?: Record<string, string>;
  onSaveRemark?: (key: string, text: string) => void;
  /** Queries marked cleared, keyed by query key. A cleared query needs a remark. */
  cleared?: Record<string, boolean>;
  onToggleCleared?: (key: string, cleared: boolean) => void;
  /** Which panel to show: 3.12 expenses (default) or 3.13 incomes. Same layout and queries. */
  variant?: 'expense' | 'income';
}

type Tab = 'ledgers' | 'months' | 'queries';
type GroupFilter = 'All' | ExpenseGroup;

const KIND_LABEL: Record<ExpenseIssueKind, string> = {
  classification: 'Group check',
  'credit-balance': 'Credit balance',
  duplicate: 'Possible duplicate',
  'large-entry': 'Large entry',
  'year-end': 'Year-end booking',
  'bank-charges': 'Large bank charge',
  'insurance-prepaid': 'Insurance: prepaid?',
  'depreciation-missing': 'Depreciation not booked',
  'possible-capex': 'Possible fixed asset',
  'rcm-check': 'Check RCM',
  'debit-balance': 'Debit balance'
};

const DOT_CLS: Record<ExpenseSeverity, string> = {
  High: 'bg-rose-500',
  Medium: 'bg-amber-500',
  Low: 'bg-slate-400'
};

const GROUP_CLS: Record<ExpenseGroup, string> = {
  Direct: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  Indirect: 'bg-violet-50 text-violet-800 border-violet-200'
};

const SEVERITY_RANK: Record<ExpenseSeverity, number> = { High: 0, Medium: 1, Low: 2 };

/** Key for a remark on a whole ledger group. It applies to every query under that ledger. */
const groupRemarkKey = (group: ExpenseGroup, ledger: string, prefix = 'expense'): string => `${prefix}-group|${group}|${ledger.trim().toUpperCase()}`;

/** Wording and key prefix for the two panels: 3.12 expenses and 3.13 incomes. */
const VARIANT = {
  expense: {
    prefix: 'expense',
    title: '3.12 Direct & Indirect Expenses',
    lead: "Expenses from Tally's Direct and Indirect Expenses groups for the FY: split, month-wise trend, and audit queries.",
    noun: 'expense',
    direct: 'Direct expenses',
    indirect: 'Indirect expenses',
    paidFrom: 'Paid direct from '
  },
  income: {
    prefix: 'income',
    title: '3.13 Direct & Indirect Incomes',
    lead: "Incomes from Tally's Direct and Indirect Incomes groups for the FY: split, month-wise trend, and audit queries.",
    noun: 'income',
    direct: 'Direct incomes',
    indirect: 'Indirect incomes',
    paidFrom: 'Received in '
  }
} as const;

/**
 * Column widths (%) shared by the header table and every group table, so the columns line up.
 * They fill the card width, so the queries never need a horizontal scroll.
 */
const QUERY_COLS = [20, 10, 14, 10, 24, 22];

const inr = (n: number) => `${n < 0 ? '-' : ''}₹${Math.abs(Math.round(n)).toLocaleString('en-IN')}`;
const pct = (n: number) => `${(Math.round(n * 100) / 100).toFixed(2)}%`;

function monthLabel(ym: string): string {
  const [y, m] = ym.split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${names[Number(m) - 1] || m} ${y}`;
}

interface LedgerQueryGroup {
  key: string;
  ledger: string;
  group: ExpenseGroup;
  items: ExpenseIssue[];
  worst: ExpenseSeverity;
  amount: number;
}

/** Clubs queries by ledger, so each expense ledger gets one collapsible row. */
function clubByLedger(issues: ExpenseIssue[]): LedgerQueryGroup[] {
  const map = new Map<string, LedgerQueryGroup>();
  issues.forEach(i => {
    const key = `${i.group}|${i.ledger.trim().toUpperCase()}`;
    const g = map.get(key) || { key, ledger: i.ledger, group: i.group, items: [], worst: 'Low' as ExpenseSeverity, amount: 0 };
    g.items.push(i);
    g.amount += i.amount;
    if (SEVERITY_RANK[i.severity] < SEVERITY_RANK[g.worst]) g.worst = i.severity;
    map.set(key, g);
  });
  return Array.from(map.values()).sort((a, b) => SEVERITY_RANK[a.worst] - SEVERITY_RANK[b.worst] || b.amount - a.amount);
}

function QueryColGroup() {
  return (
    <colgroup>
      {QUERY_COLS.map((w, i) => <col key={i} style={{ width: `${w}%` }} />)}
    </colgroup>
  );
}

/**
 * Height and fade collapse: grid rows animate from 0fr to 1fr, so the height never has to be measured.
 * Ease-out custom curve, 240ms. Reduced motion turns the movement off.
 */
function collapseClass(open: boolean): string {
  return [
    'grid transition-[grid-template-rows,opacity,visibility] duration-[240ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
    open ? 'grid-rows-[1fr] opacity-100 visible' : 'grid-rows-[0fr] opacity-0 invisible'
  ].join(' ');
}

export default function ExpenseAnalysisPanel({ analysis, onSync, isSyncing, isTallyOnline, locked, remarks = {}, onSaveRemark, cleared = {}, onToggleCleared, variant = 'expense' }: ExpenseAnalysisPanelProps) {
  const v = VARIANT[variant];
  const keyOf = (i: ExpenseIssue) => expenseQueryKey(i, v.prefix);
  const groupKeyOf = (g: LedgerQueryGroup) => groupRemarkKey(g.group, g.ledger, v.prefix);
  const [tab, setTab] = useState<Tab>('ledgers');
  const [groupFilter, setGroupFilter] = useState<GroupFilter>('All');
  const [queryGroup, setQueryGroup] = useState<GroupFilter>('All');
  /** Only one ledger group is open at a time. */
  const [openKey, setOpenKey] = useState<string | null>(null);
  /** Query that was ticked without a remark. Shows the "add a remark" hint. */
  const [needRemark, setNeedRemark] = useState<string | null>(null);
  const baseId = useId();

  const ledgers = useMemo(
    () => (analysis?.ledgers || []).filter(l => groupFilter === 'All' || l.group === groupFilter),
    [analysis, groupFilter]
  );
  const queryGroups = useMemo(
    () => clubByLedger((analysis?.issues || []).filter(i => queryGroup === 'All' || i.group === queryGroup)),
    [analysis, queryGroup]
  );
  const queryItemCount = queryGroups.reduce((s, g) => s + g.items.length, 0);
  const highCount = (analysis?.issues || []).filter(i => i.severity === 'High').length;
  const medCount = (analysis?.issues || []).filter(i => i.severity === 'Medium').length;
  const maxMonthTotal = useMemo(
    () => Math.max(1, ...(analysis?.months || []).map(m => Math.abs(m.direct) + Math.abs(m.indirect))),
    [analysis]
  );

  const toggleGroup = (key: string) => setOpenKey(prev => (prev === key ? null : key));

  const isCleared = (i: ExpenseIssue) => !!cleared[keyOf(i)];
  const clearedCount = queryGroups.reduce((s, g) => s + g.items.filter(isCleared).length, 0);

  /** A query can only be cleared once it has a remark (its own, or the ledger group's). */
  const setCleared = (key: string, checked: boolean, hasRemark: boolean) => {
    if (checked && !hasRemark) {
      setNeedRemark(key);
      return;
    }
    setNeedRemark(null);
    onToggleCleared?.(key, checked);
  };

  /** Ticks or unticks every query under a ledger. Ticking needs a remark on the ledger, or on every query. */
  const setGroupCleared = (g: LedgerQueryGroup, checked: boolean) => {
    if (checked && !remarks[groupKeyOf(g)] && g.items.some(i => !remarks[keyOf(i)])) {
      setNeedRemark(groupKeyOf(g));
      return;
    }
    setNeedRemark(null);
    g.items.forEach(i => onToggleCleared?.(keyOf(i), checked));
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 space-y-5">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
            <Receipt className="w-4 h-4 text-cyan-700" />
            <span>{v.title}</span>
          </h3>
          <p className="text-xs text-slate-500">
            {v.lead}
          </p>
        </div>
        <button
          type="button"
          onClick={onSync}
          disabled={isSyncing || locked || !isTallyOnline}
          title={!isTallyOnline ? 'Tally is not reachable' : locked ? 'Audit is locked' : 'Read expenses, incomes and salary payments from Tally'}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cyan-700 hover:bg-cyan-800 text-white text-xs font-bold shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
          <span>{isSyncing ? 'Syncing…' : analysis ? 'Re-sync from Tally' : 'Sync from Tally'}</span>
        </button>
      </div>

      {!analysis && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-xs text-slate-500">
          No {v.noun} data yet. Connect Tally and sync to see the Direct and Indirect split.
        </div>
      )}

      {analysis && (
        <>
          {/* Summary */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{v.direct}</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">{inr(analysis.directTotal)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{v.indirect}</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">{inr(analysis.indirectTotal)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Direct share</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">{pct(analysis.directSharePct)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Queries</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">
                {analysis.issues.length} <span className="text-xs font-semibold text-rose-700">{highCount} high</span> <span className="text-xs font-semibold text-amber-700">{medCount} medium</span>
              </div>
            </div>
          </div>

          {/* Direct vs indirect split bar */}
          <div className="space-y-1.5">
            <div className="h-2.5 w-full rounded-full bg-slate-200 overflow-hidden flex" role="img" aria-label={`Direct ${pct(analysis.directSharePct)}, indirect ${pct(100 - analysis.directSharePct)}`}>
              <div className="h-full bg-cyan-600" style={{ width: `${Math.max(0, Math.min(100, analysis.directSharePct))}%` }} />
            </div>
            <div className="flex justify-between text-[11px] text-slate-500">
              <span>Direct {pct(analysis.directSharePct)}</span>
              <span>Indirect {pct(100 - analysis.directSharePct)}</span>
            </div>
          </div>

          {/* Tabs */}
          <div className="flex gap-1 p-1 bg-slate-100 rounded-xl w-fit" role="tablist">
            {([['ledgers', `Ledgers (${analysis.ledgers.length})`], ['months', 'Month-wise'], ['queries', `Queries (${analysis.issues.length})`]] as [Tab, string][]).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${tab === id ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'}`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'ledgers' && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <label htmlFor="expense-group-filter" className="text-xs font-semibold text-slate-600">Group</label>
                <select
                  id="expense-group-filter"
                  value={groupFilter}
                  onChange={e => setGroupFilter(e.target.value as GroupFilter)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                >
                  <option value="All">All</option>
                  <option value="Direct">Direct</option>
                  <option value="Indirect">Indirect</option>
                </select>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="min-w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 text-left font-semibold">Ledger</th>
                      <th className="px-3 py-2 text-left font-semibold">Group</th>
                      <th className="px-3 py-2 text-right font-semibold">Debit</th>
                      <th className="px-3 py-2 text-right font-semibold">Credit</th>
                      <th className="px-3 py-2 text-right font-semibold">Net</th>
                      <th className="px-3 py-2 text-right font-semibold">Share</th>
                      <th className="px-3 py-2 text-right font-semibold">Vouchers</th>
                      <th className="px-3 py-2 text-right font-semibold">Months</th>
                      <th className="px-3 py-2 text-right font-semibold">Queries</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ledgers.length === 0 && (
                      <tr><td colSpan={9} className="px-3 py-6 text-center text-slate-500">No {v.noun} ledgers in this view.</td></tr>
                    )}
                    {ledgers.map(l => (
                      <tr key={`${l.group}-${l.name}`} className="hover:bg-slate-50/60">
                        <td className="px-3 py-2 font-medium text-slate-900">{l.name}</td>
                        <td className="px-3 py-2">
                          <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${GROUP_CLS[l.group]}`}>{l.group}</span>
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{inr(l.debit)}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{inr(l.credit)}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-bold">{inr(l.net)}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{pct(l.sharePct)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{l.voucherCount}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{l.monthsActive}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{l.issueCount > 0 ? <span className="font-bold text-rose-700">{l.issueCount}</span> : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'months' && (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold">Month</th>
                    <th className="px-3 py-2 text-right font-semibold">Direct</th>
                    <th className="px-3 py-2 text-right font-semibold">Indirect</th>
                    <th className="px-3 py-2 text-right font-semibold">Total</th>
                    <th className="px-3 py-2 text-left font-semibold w-1/3">Trend</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analysis.months.length === 0 && (
                    <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-500">No {v.noun} entries in the FY so far.</td></tr>
                  )}
                  {analysis.months.map(m => {
                    const total = m.direct + m.indirect;
                    const width = (Math.abs(total) / maxMonthTotal) * 100;
                    return (
                      <tr key={m.month} className="hover:bg-slate-50/60">
                        <td className="px-3 py-2 font-medium text-slate-900">{monthLabel(m.month)}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{inr(m.direct)}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{inr(m.indirect)}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-bold">{inr(total)}</td>
                        <td className="px-3 py-2">
                          <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                            <div className="h-full bg-cyan-600" style={{ width: `${Math.min(100, width)}%` }} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'queries' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <label htmlFor="expense-query-group" className="text-xs font-semibold text-slate-600">Show</label>
                  <select
                    id="expense-query-group"
                    value={queryGroup}
                    onChange={e => setQueryGroup(e.target.value as GroupFilter)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                  >
                    <option value="All">All {v.noun}s</option>
                    <option value="Direct">{v.direct}</option>
                    <option value="Indirect">{v.indirect}</option>
                  </select>
                </div>
                <span className="text-xs text-slate-500">
                  {queryGroups.length} ledger(s) · {queryItemCount} query(ies)
                </span>
                {clearedCount > 0 && (
                  <span className="text-xs font-semibold text-emerald-700">{clearedCount} cleared</span>
                )}
              </div>

              {queryGroups.length === 0 && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-800">
                  No queries{queryGroup === 'All' ? '' : ` on ${queryGroup} ${v.noun}s`}.
                </div>
              )}

              {queryGroups.length > 0 && (
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div>
                    <table className="w-full table-fixed text-xs">
                      <QueryColGroup />
                      <thead className="bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 text-left font-semibold">Query</th>
                          <th className="px-3 py-2 text-left font-semibold">Date</th>
                          <th className="px-3 py-2 text-left font-semibold">Voucher</th>
                          <th className="px-3 py-2 text-right font-semibold">Amount</th>
                          <th className="px-3 py-2 text-left font-semibold">Party / Bill</th>
                          <th className="px-3 py-2 text-left font-semibold">Remark</th>
                        </tr>
                      </thead>
                    </table>

                    {queryGroups.map((g, idx) => {
                      const open = openKey === g.key;
                      const panelId = `${baseId}-${idx}`;
                      const groupKey = groupKeyOf(g);
                      const allCleared = g.items.length > 0 && g.items.every(isCleared);
                      const someCleared = g.items.some(isCleared);
                      return (
                        <div key={g.key} className="border-t border-slate-200">
                          <table className="w-full table-fixed text-xs">
                            <QueryColGroup />
                            <tbody>
                              <tr className={`${allCleared ? 'bg-emerald-50/60' : 'bg-slate-50/80'} hover:bg-slate-100/70 whitespace-nowrap transition-colors duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]`}>
                                <td colSpan={3} className="p-0">
                                  <button
                                    type="button"
                                    aria-expanded={open}
                                    aria-controls={panelId}
                                    onClick={() => toggleGroup(g.key)}
                                    className="w-full flex items-center gap-2 px-3 py-2.5 text-left text-xs cursor-pointer"
                                  >
                                    <ChevronDown
                                      aria-hidden="true"
                                      className={`w-3.5 h-3.5 shrink-0 text-slate-500 transition-transform duration-[240ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
                                    />
                                    <span className="font-bold text-slate-900 truncate">{g.ledger}</span>
                                    <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 ${GROUP_CLS[g.group]}`}>{g.group}</span>
                                    <span className="text-slate-500 shrink-0">{g.items.length} query(ies)</span>
                                  </button>
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-slate-900">{inr(g.amount)}</td>
                                <td className="px-3 py-2.5" />
                                <td className="px-3 py-1.5 min-w-0">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <input
                                      type="checkbox"
                                      aria-label="Ledger cleared"
                                      ref={el => { if (el) el.indeterminate = someCleared && !allCleared; }}
                                      checked={allCleared}
                                      disabled={locked || g.items.length === 0}
                                      onChange={e => setGroupCleared(g, e.target.checked)}
                                      className="w-4 h-4 shrink-0 rounded border-slate-300 accent-emerald-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <RemarkEditor
                                        compact
                                        value={remarks[groupKey] || ''}
                                        locked={locked}
                                        onSave={text => onSaveRemark?.(groupKey, text)}
                                      />
                                    </div>
                                  </div>
                                  {needRemark === groupKey && !remarks[groupKey] && (
                                    <p className="mt-0.5 text-[11px] font-medium text-rose-600">Add a remark on the ledger or on each query</p>
                                  )}
                                </td>
                              </tr>
                            </tbody>
                          </table>

                          <div id={panelId} className={collapseClass(open)}>
                            <div className="min-h-0 overflow-hidden">
                              <table className="w-full table-fixed text-xs">
                                <QueryColGroup />
                                <tbody>
                                  {g.items.map((i, itemIdx) => (
                                    <tr key={`${keyOf(i)}-${itemIdx}`} className={`border-t border-slate-100 hover:bg-slate-50/60 transition-colors duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${isCleared(i) ? 'bg-emerald-50/60' : ''}`}>
                                      <td className="px-3 py-1.5 pl-7 truncate" title={i.reason}>
                                        <span className="inline-flex items-center gap-2 text-slate-800">
                                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${DOT_CLS[i.severity]}`} />
                                          {KIND_LABEL[i.kind]}
                                        </span>
                                      </td>
                                      <td className="px-3 py-1.5 whitespace-nowrap text-slate-600">{i.date}</td>
                                      <td className="px-3 py-1.5 truncate font-mono text-slate-600">{i.voucherType ? `${i.voucherType} #${i.voucherNumber}` : '—'}</td>
                                      <td className="px-3 py-1.5 text-right whitespace-nowrap font-mono tabular-nums text-slate-900">{inr(i.amount)}</td>
                                      <td className="px-3 py-1.5 min-w-0 text-slate-600">
                                        <div className="line-clamp-2 break-words">
                                        {i.paidDirect && <span className="text-slate-500">{v.paidFrom}</span>}
                                        {i.party && <span className="font-semibold text-slate-800">{i.party}</span>}
                                        {!i.party && !i.billRef && '—'}
                                        {i.billRef && <span className="ml-2 font-mono text-slate-500">Bill <span className="text-slate-800">{i.billRef}</span></span>}
                                        </div>
                                      </td>
                                      <td className="px-3 py-1.5 min-w-0">
                                        <div className="flex items-center gap-2.5 min-w-0">
                                          <input
                                            type="checkbox"
                                            aria-label="Query cleared"
                                            checked={isCleared(i)}
                                            disabled={locked}
                                            onChange={e => setCleared(keyOf(i), e.target.checked, !!(remarks[keyOf(i)] || remarks[groupKey]))}
                                            className="w-4 h-4 shrink-0 rounded border-slate-300 accent-emerald-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                                          />
                                          <div className="min-w-0 flex-1">
                                            <RemarkEditor
                                              compact
                                              value={remarks[keyOf(i)] || ''}
                                              inherited={remarks[groupKey] || ''}
                                              locked={locked}
                                              onSave={text => onSaveRemark?.(keyOf(i), text)}
                                            />
                                          </div>
                                        </div>
                                        {needRemark === keyOf(i) && !(remarks[keyOf(i)] || remarks[groupKey]) && (
                                          <p className="mt-0.5 text-[11px] font-medium text-rose-600">Add a remark before ticking</p>
                                        )}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
