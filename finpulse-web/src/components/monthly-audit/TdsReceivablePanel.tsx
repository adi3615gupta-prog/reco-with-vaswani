import { useMemo, useState } from 'react';
import { RefreshCw, UploadCloud, CheckCircle2, AlertTriangle, ListTree } from 'lucide-react';
import { compareTds, type TdsReconState } from '@/lib/tdsReceivableRecon';

interface TdsReceivablePanelProps {
  recon?: TdsReconState;
  onScanLedgers: () => void;
  isScanningLedgers: boolean;
  ledgerOptions: string[];
  onSelectLedger: (ledgerName: string) => void;
  isLoadingLedger: boolean;
  onUpload: (file: File) => void;
  isUploading: boolean;
  isTallyOnline: boolean;
  locked: boolean;
}

const EASE_OUT = 'ease-[cubic-bezier(0.23,1,0.32,1)]';
const BTN = `inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer transition-[transform,background-color] duration-150 ${EASE_OUT} active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 motion-reduce:transition-none`;

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const signed = (n: number) => (n === 0 ? inr(0) : `${n > 0 ? '+' : '−'}${inr(Math.abs(n))}`);

const MAX_SHOWN = 100;

/** Searchable ledger picker: type to filter, click or Enter-free mouse pick, Esc closes */
function LedgerSearch({ value, options, disabled, onPick }: { value: string; options: string[]; disabled: boolean; onPick: (name: string) => void }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const q = query.trim().toLowerCase();
  const matches = useMemo(() => (q ? options.filter(n => n.toLowerCase().includes(q)) : options), [options, q]);
  const shown = matches.slice(0, MAX_SHOWN);
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const pick = (name: string) => {
    onPick(name);
    close();
  };

  return (
    <div
      className="relative min-w-0 flex-1 sm:max-w-md"
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close(); }}
    >
      <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-500">
        2. TDS receivable ledger (this year)
        <input
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls="tds-ledger-list"
          aria-autocomplete="list"
          value={open ? query : value}
          placeholder={options.length === 0 ? 'Scan Tally ledgers first' : value || 'Search ledger name…'}
          disabled={disabled || options.length === 0}
          onFocus={() => {
            setOpen(true);
            setQuery('');
          }}
          onChange={e => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={e => { if (e.key === 'Escape') close(); }}
          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 transition-[border-color] duration-150 placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-indigo-500 disabled:opacity-50 motion-reduce:transition-none"
        />
      </label>
      {open && !disabled && (
        <div
          id="tds-ledger-list"
          role="listbox"
          className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
        >
          {shown.length === 0 && <div className="px-3 py-2 text-xs text-slate-500">No ledger matches “{query}”</div>}
          {shown.map(name => (
            <button
              key={name}
              type="button"
              role="option"
              aria-selected={name === value}
              onMouseDown={e => {
                // keep focus in the search box so the list does not close before the pick lands
                e.preventDefault();
                pick(name);
              }}
              className={`block w-full px-3 py-1.5 text-left text-xs break-words hover:bg-indigo-50 ${name === value ? 'font-bold text-indigo-700' : 'text-slate-800'}`}
            >
              {name}
            </button>
          ))}
          {matches.length > MAX_SHOWN && (
            <div className="px-3 py-1.5 text-[11px] text-slate-500">Showing {MAX_SHOWN} of {matches.length}. Type more to narrow.</div>
          )}
        </div>
      )}
    </div>
  );
}

/** 3.4.3 TDS receivable: pick a Tally ledger, consolidate it party-wise, compare with Form 26AS */
export default function TdsReceivablePanel({
  recon, onScanLedgers, isScanningLedgers, ledgerOptions, onSelectLedger, isLoadingLedger,
  onUpload, isUploading, isTallyOnline, locked
}: TdsReceivablePanelProps) {
  const rows = useMemo(() => compareTds(recon?.books?.byParty || {}, recon?.as26?.byParty || {}), [recon]);
  const booksTotal = recon?.books?.total ?? 0;
  const as26Total = recon?.as26?.total ?? 0;
  const diff = booksTotal - as26Total;
  const mismatched = rows.filter(r => Math.abs(r.diff) >= 1).length;
  const ready = !!recon?.books && !!recon?.as26;
  const hasBooks = !!recon?.books;
  const has26 = !!recon?.as26;
  const selected = recon?.books?.ledgerName || '';
  const options = selected && !ledgerOptions.includes(selected) ? [selected, ...ledgerOptions] : ledgerOptions;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-sm font-bold text-slate-900">TDS receivable: books vs Form 26AS</h4>
          <p className="text-[11px] text-slate-500">
            Step 1: scan the ledgers from Tally. Step 2: pick the TDS receivable ledger for this year. Its entries load party-wise.
            {recon?.books && <span> Tally loaded {new Date(recon.books.syncedAt).toLocaleString('en-IN')}.</span>}
            {recon?.as26 && <span> 26AS: {recon.as26.fileName}.</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onScanLedgers}
            disabled={!isTallyOnline || isScanningLedgers || locked}
            className={`${BTN} border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100`}
          >
            <ListTree className="h-3.5 w-3.5" aria-hidden="true" />
            {isScanningLedgers ? 'Scanning…' : '1. Scan Tally ledgers'}
          </button>
          <label className={`${BTN} border-slate-200 bg-white text-slate-700 hover:bg-slate-50 ${locked ? 'pointer-events-none opacity-50' : ''}`}>
            <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
            {isUploading ? 'Reading 26AS…' : 'Upload 26AS sheet'}
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="sr-only"
              disabled={locked || isUploading}
              onChange={e => {
                const file = e.target.files?.[0];
                if (file) onUpload(file);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <LedgerSearch
          value={selected}
          options={options}
          disabled={locked || isLoadingLedger}
          onPick={onSelectLedger}
        />
        {isLoadingLedger && (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700">
            <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Loading ledger entries…
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-[11px] font-semibold text-slate-500">As per books (Tally)</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">{inr(booksTotal)}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-[11px] font-semibold text-slate-500">As per Form 26AS</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">{has26 ? inr(as26Total) : '—'}</div>
        </div>
        <div className={`rounded-xl border px-4 py-3 ${ready && Math.abs(diff) >= 1 ? 'border-rose-200 bg-rose-50' : 'border-emerald-200 bg-emerald-50'}`}>
          <div className="text-[11px] font-semibold text-slate-600">Difference (books − 26AS)</div>
          <div className={`mt-1 flex items-center gap-1.5 font-mono text-lg font-bold tabular-nums ${ready && Math.abs(diff) >= 1 ? 'text-rose-700' : 'text-emerald-700'}`}>
            {ready && Math.abs(diff) < 1 ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : ready ? <AlertTriangle className="h-4 w-4" aria-hidden="true" /> : null}
            {ready ? signed(diff) : '—'}
          </div>
          {ready && <div className="text-[11px] text-slate-600">{mismatched} party(ies) differ</div>}
        </div>
      </div>

      {!hasBooks ? (
        <div className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-xs text-slate-500">
          Scan Tally ledgers, then pick the TDS receivable ledger to load the books side.
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="max-h-96 overflow-y-auto">
            <table className="w-full table-fixed text-xs">
              <colgroup>
                <col style={{ width: '40%' }} />
                <col style={{ width: '20%' }} />
                <col style={{ width: '20%' }} />
                <col style={{ width: '20%' }} />
              </colgroup>
              <thead className="sticky top-0 z-10 bg-slate-50 text-left text-[11px] font-semibold text-slate-500">
                <tr>
                  <th className="px-3 py-2">Party (deductor)</th>
                  <th className="px-3 py-2 text-right">As per books</th>
                  <th className="px-3 py-2 text-right">As per 26AS</th>
                  <th className="px-3 py-2 text-right">Difference</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map(r => {
                  const off = has26 && Math.abs(r.diff) >= 1;
                  return (
                    <tr key={r.key}>
                      <td className="px-3 py-2 break-words text-slate-800">{r.party}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">{inr(r.books)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">{has26 ? inr(r.as26) : '—'}</td>
                      <td className={`px-3 py-2 text-right font-mono font-bold tabular-nums ${off ? 'text-rose-700' : 'text-emerald-700'}`}>{has26 ? signed(r.diff) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
