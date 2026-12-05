import { CHECK_DEFS } from './checkDefs';

export type OverviewTarget = 'scope' | 'verification' | 'observations' | 'pending';

export interface OverviewStepProps {
  periodLabel: string;
  statusLabel: string;
  startedChecks: number;
  issueChecks: number;
  openObservations: number;
  openPendingPoints: number;
  onGoTo: (target: OverviewTarget) => void;
}

// Summary only: every number comes from the parent. Client name is shown in the page header, not repeated here.
export default function OverviewStep({
  periodLabel,
  statusLabel,
  startedChecks,
  issueChecks,
  openObservations,
  openPendingPoints,
  onGoTo,
}: OverviewStepProps) {
  const cards: Array<{ label: string; value: string; tone: string; target: OverviewTarget }> = [
    { label: 'Checks started', value: `${startedChecks} / ${CHECK_DEFS.length}`, tone: 'text-slate-900', target: 'verification' },
    { label: 'Checks with issues', value: String(issueChecks), tone: issueChecks > 0 ? 'text-rose-700' : 'text-slate-900', target: 'verification' },
    { label: 'Open observations', value: String(openObservations), tone: openObservations > 0 ? 'text-amber-700' : 'text-slate-900', target: 'observations' },
    { label: 'Pending points', value: String(openPendingPoints), tone: openPendingPoints > 0 ? 'text-amber-700' : 'text-slate-900', target: 'pending' },
  ];

  return (
    <section aria-labelledby="overview-title" className="space-y-3">
      <p id="overview-title" className="text-xs text-slate-500">
        {periodLabel} <span className="mx-1.5 text-slate-300">|</span> <span className="font-semibold text-slate-700">{statusLabel}</span>
      </p>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map(card => (
          <button
            key={card.label}
            type="button"
            onClick={() => onGoTo(card.target)}
            className="text-left bg-white rounded-xl border border-slate-200 px-4 py-3.5 min-h-[84px] flex flex-col justify-between transition hover:border-indigo-300 focus-visible:outline-2 focus-visible:outline-indigo-600 cursor-pointer"
          >
            <span className="text-xs font-medium text-slate-500">{card.label}</span>
            <span className={`text-xl font-bold font-mono tabular-nums ${card.tone}`}>{card.value}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
