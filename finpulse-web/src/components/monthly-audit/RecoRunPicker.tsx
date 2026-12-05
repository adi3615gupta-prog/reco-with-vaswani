import { Download } from 'lucide-react';

export interface RecoRunPickerProps {
  /** Which working paper this picker feeds, for the button label and accent colour. */
  tone: 'indigo' | 'emerald';
  organisations: string[];
  organisation: string;
  onOrganisation: (name: string) => void;
  runs: { run_id: string; run_date: string }[];
  runId: string;
  onRun: (id: string) => void;
  overwrite: boolean;
  onOverwrite: (value: boolean) => void;
  onLoad: () => void;
  loading: boolean;
  buttonLabel: string;
  source: string;
  sourceNote: string;
}

const TONE = {
  indigo: { box: 'bg-indigo-50/40 border-indigo-100', button: 'bg-indigo-600 hover:bg-indigo-700', check: 'accent-indigo-600' },
  emerald: { box: 'bg-emerald-50/40 border-emerald-100', button: 'bg-emerald-600 hover:bg-emerald-700', check: 'accent-emerald-600' },
} as const;

/**
 * Step 1: choose the organisation (the folder created when a reco is run).
 * Step 2: choose one saved reco run of that organisation for the selected FY.
 * Used by 3.1 Sales and 3.2 Purchase, so both read the same run.
 */
export default function RecoRunPicker(props: RecoRunPickerProps) {
  const t = TONE[props.tone];
  const noOrg = !props.organisation;
  return (
    <div className={`grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-3 items-end text-xs p-3 rounded-xl border ${t.box}`}>
      <div className="space-y-1">
        <label className="block font-semibold text-slate-700">1. Organisation (from reco)</label>
        <select
          value={props.organisation}
          onChange={e => props.onOrganisation(e.target.value)}
          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 font-medium"
        >
          <option value="">Select organisation…</option>
          {props.organisations.map(name => (
            <option key={name} value={name}>{name}</option>
          ))}
        </select>
      </div>
      <div className="space-y-1">
        <label className="block font-semibold text-slate-700">2. Saved reco run (this FY)</label>
        <select
          value={props.runId}
          onChange={e => props.onRun(e.target.value)}
          disabled={noOrg || props.runs.length === 0}
          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 font-medium disabled:opacity-50"
        >
          {noOrg && <option value="">Select an organisation first</option>}
          {!noOrg && props.runs.length === 0 && <option value="">No reco runs for this organisation in this FY</option>}
          {props.runs.map((r, i) => (
            <option key={r.run_id} value={r.run_id}>{r.run_date}{i === 0 ? ' (latest)' : ''}</option>
          ))}
        </select>
      </div>
      <div className="flex items-center gap-3 flex-wrap">
        <label className="flex items-center gap-1.5 text-slate-700 font-semibold cursor-pointer">
          <input type="checkbox" checked={props.overwrite} onChange={e => props.onOverwrite(e.target.checked)} className={t.check} />
          <span>Overwrite</span>
        </label>
        <button
          type="button"
          onClick={props.onLoad}
          disabled={!props.runId || props.loading}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg ${t.button} disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold`}
        >
          <Download className="w-3.5 h-3.5" />
          <span>{props.loading ? 'Loading...' : props.buttonLabel}</span>
        </button>
      </div>
      {props.source && (
        <p className="md:col-span-3 text-[11px] text-slate-500">
          Source: {props.source}. {props.sourceNote} Click Save to keep it.
        </p>
      )}
    </div>
  );
}
