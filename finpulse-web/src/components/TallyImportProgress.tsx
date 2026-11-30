import { useEffect, useRef, useState } from 'react';
import { motion, animate, useReducedMotion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Clock, FileSpreadsheet, Loader2, type LucideIcon } from 'lucide-react';

export type FetchState = 'pending' | 'loading' | 'done' | 'error';

export interface FetchItem {
  type: string;
  label: string;
  state: FetchState;
  count: number;
  icon?: LucideIcon;
}

const ITEM_STYLE: Record<FetchState, string> = {
  pending: 'bg-slate-50 border-slate-200 text-slate-700',
  loading: 'bg-cyan-50 border-cyan-400 text-cyan-900 shadow-sm',
  done: 'bg-emerald-50 border-emerald-300 text-emerald-900',
  error: 'bg-amber-50 border-amber-400 text-amber-900',
};

const StateIcon = ({ state }: { state: FetchState }) => {
  if (state === 'loading') return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-cyan-700" aria-hidden="true" />;
  if (state === 'done') {
    return (
      <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }} className="shrink-0">
        <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
      </motion.span>
    );
  }
  if (state === 'error') return <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />;
  return <Clock className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />;
};

export interface ImportProgressProps {
  /** Per-item cards (e.g. one per voucher type). When given, done/total/received are derived from it. */
  items?: FetchItem[];
  /** Used when there are no item cards, e.g. one ledger at a time. */
  done?: number;
  total?: number;
  /** Vouchers received so far, shown when provided. */
  received?: number;
  /** Line describing the current work, e.g. the ledger being read. */
  detail?: string;
  isFetching: boolean;
}

/** Live import view: animated ring with count-up percentage, optional per-item cards, shimmer while loading. */
export const ImportProgress = ({ items, done, total, received, detail, isFetching }: ImportProgressProps) => {
  const reduce = useReducedMotion();
  const itemList = items ?? [];
  const totalCount = items ? items.length : (total ?? 0);
  const doneCount = items ? items.filter(i => i.state === 'done' || i.state === 'error').length : (done ?? 0);
  const receivedCount = items ? items.reduce((sum, i) => sum + i.count, 0) : received;
  const hasError = itemList.some(i => i.state === 'error');
  const pct = totalCount ? Math.min(100, Math.round((doneCount / totalCount) * 100)) : 0;
  const complete = totalCount > 0 && doneCount >= totalCount && !isFetching;

  const [shownPct, setShownPct] = useState(0);
  const lastPct = useRef(0);
  useEffect(() => {
    if (reduce) {
      setShownPct(pct);
      lastPct.current = pct;
      return;
    }
    const controls = animate(lastPct.current, pct, { duration: 0.6, ease: 'easeOut', onUpdate: v => setShownPct(Math.round(v)) });
    lastPct.current = pct;
    return () => controls.stop();
  }, [pct, reduce]);

  const R = 42;
  const C = 2 * Math.PI * R;
  const ringColor = complete ? (hasError ? 'stroke-amber-500' : 'stroke-emerald-500') : 'stroke-teal-500';
  const headline = complete ? (hasError ? 'Finished with errors' : 'Import complete') : isFetching ? 'Importing from Tally' : 'Ready to import';

  return (
    <div role="status" aria-live="polite" className="rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-slate-50 p-4">
      <div className="flex flex-wrap items-center gap-5">
        <div className="relative h-28 w-28 shrink-0">
          <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden="true">
            <circle cx="50" cy="50" r={R} fill="none" strokeWidth="8" className="stroke-slate-200" />
            <motion.circle
              cx="50"
              cy="50"
              r={R}
              fill="none"
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={C}
              className={ringColor}
              initial={false}
              animate={{ strokeDashoffset: C - (C * pct) / 100 }}
              transition={{ duration: reduce ? 0 : 0.6, ease: 'easeOut' }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-mono text-2xl font-black text-slate-900">{shownPct}%</span>
            <span className="text-[10px] font-semibold text-slate-600">{doneCount} of {totalCount}</span>
          </div>
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-base font-bold text-slate-900">{headline}</p>
          {received !== undefined || items ? (
            <p className="text-xs text-slate-700">{(receivedCount ?? 0).toLocaleString('en-IN')} vouchers received</p>
          ) : null}
          {detail && isFetching && <p className="truncate text-xs text-slate-700" title={detail}>{detail}</p>}
          {isFetching && <p className="text-[11px] text-slate-600">Keep this window open until the import finishes.</p>}
        </div>
      </div>

      {itemList.length > 0 && (
        <ul className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
          {itemList.map((it, i) => {
            const Icon = it.icon ?? FileSpreadsheet;
            return (
              <motion.li
                key={it.type}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: reduce ? 0 : i * 0.05, duration: 0.25 }}
                className={`rounded-xl border px-3 py-2.5 transition-colors duration-300 ${ITEM_STYLE[it.state]}`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 truncate text-xs font-semibold">{it.label}</span>
                  <span className="ml-auto"><StateIcon state={it.state} /></span>
                </div>
                <p className="mt-1 font-mono text-[11px]">
                  {it.state === 'done' ? `${it.count.toLocaleString('en-IN')} vouchers`
                    : it.state === 'loading' ? 'Reading...'
                      : it.state === 'error' ? 'Failed'
                        : 'Waiting'}
                </p>
                {it.state === 'loading' && (
                  <div className="relative mt-2 h-1 overflow-hidden rounded-full bg-cyan-100">
                    <motion.div
                      className="absolute inset-y-0 w-1/3 rounded-full bg-cyan-600"
                      animate={reduce ? { left: '33%' } : { left: ['-33%', '100%'] }}
                      transition={reduce ? { duration: 0 } : { repeat: Infinity, duration: 1.1, ease: 'linear' }}
                    />
                  </div>
                )}
              </motion.li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
