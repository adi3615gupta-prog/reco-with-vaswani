import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { safeApiFetch } from '@/lib/api';

// GSTR-3B portal downloader. Press the button once: the portal login opens, the user completes login and
// captcha in that window, and the selected months download automatically from that session.

const FY_MONTHS = ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'January', 'February', 'March'];

interface StoredRow {
  period_key: string;
  fy: string | null;
  status: string | null;
  fetched_at: number;
  has_summary: number;
  has_tax_payable: number;
}

interface RunResult {
  period: string;
  status: 'OK' | 'PARTIAL' | 'ERROR';
  message?: string;
  error?: string;
}

const periodLabel = (key: string) => {
  const y = key.slice(0, 4);
  const m = Number(key.slice(4, 6));
  return `${FY_MONTHS[(m + 8) % 12]} ${y}`;
};

export default function Gstr3bDownloader({ currentGstin, financialYear }: { currentGstin: string; financialYear: string }) {
  const gstin = (currentGstin || '').trim().toUpperCase();
  const [months, setMonths] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [runMessage, setRunMessage] = useState('');
  const [results, setResults] = useState<RunResult[]>([]);
  const [stored, setStored] = useState<StoredRow[]>([]);
  const [reportBusy, setReportBusy] = useState(false);
  const [view, setView] = useState<any>(null);
  const [viewBusy, setViewBusy] = useState(false);
  const [activeSheet, setActiveSheet] = useState(0);

  const loadView = async () => {
    if (!gstin) return toast.error('Select a client first');
    setViewBusy(true);
    try {
      const res = await safeApiFetch(`/api/gstr3b/report-data/${encodeURIComponent(gstin)}?fy=${encodeURIComponent(financialYear)}`);
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Report failed');
      setView(data);
      setActiveSheet(0);
    } catch (e: any) {
      toast.error('Could not load the report', { description: e.message });
    } finally {
      setViewBusy(false);
    }
  };

  const fmt = (v: number | null | undefined) => {
    if (v === null || v === undefined) return '';
    if (v === 0) return '-';
    return v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  const downloadReport = async () => {
    if (!gstin) return toast.error('Select a client first');
    setReportBusy(true);
    try {
      const res = await safeApiFetch(`/api/gstr3b/report/${encodeURIComponent(gstin)}?fy=${encodeURIComponent(financialYear)}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Report failed (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `GSTR-3B_Report_${gstin}_${financialYear}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      toast.success('GSTR-3B report downloaded');
    } catch (e: any) {
      toast.error('Could not create the report', { description: e.message });
    } finally {
      setReportBusy(false);
    }
  };

  const loadStored = useCallback(async () => {
    if (!gstin) return;
    try {
      const res = await safeApiFetch(`/api/gstr3b/portal-summary/${encodeURIComponent(gstin)}`);
      const data = await res.json();
      if (data.success) setStored(data.rows || []);
    } catch (e: any) {
      toast.error('Could not load stored GSTR-3B data', { description: e.message });
    }
  }, [gstin]);

  useEffect(() => { loadStored(); }, [loadStored]);

  // While a run is active, poll the server until it finishes (waiting for login, then downloading).
  useEffect(() => {
    if (!busy || !gstin) return;
    const timer = setInterval(async () => {
      try {
        const res = await safeApiFetch(`/api/gstr3b/run-status/${encodeURIComponent(gstin)}`);
        const data = await res.json();
        if (!data.success) return;
        setRunMessage(data.message || '');
        if (data.status === 'DONE' || data.status === 'ERROR') {
          setBusy(false);
          setResults(data.results || []);
          if (data.status === 'ERROR') toast.error('GSTR-3B download failed', { description: data.message });
          else toast.success(`GSTR-3B: ${data.message}`);
          loadStored();
        }
      } catch {
        // Network blip: keep polling
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [busy, gstin, loadStored]);

  const toggle = (m: string) =>
    setMonths(prev => (prev.includes(m) ? prev.filter(x => x !== m) : [...prev, m]));

  const startRun = async () => {
    if (!gstin) return toast.error('Select a client first');
    if (months.length === 0) return toast.error('Select at least one month');
    setBusy(true);
    setResults([]);
    setRunMessage('Portal khul raha hai… login aur captcha portal window mein karein.');
    try {
      const res = await safeApiFetch('/api/gstr3b/login-and-download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gstin, financialYear, months })
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Could not start the download');
    } catch (e: any) {
      setBusy(false);
      setRunMessage('');
      toast.error('Could not start the download', { description: e.message });
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
      <div>
        <h3 className="text-base font-bold text-slate-900">GSTR-3B Downloader</h3>
        <p className="text-xs text-slate-500">
          Client: <span className="font-mono">{gstin || '—'}</span> · FY {financialYear}. Months chunein, phir button dabayein.
          Portal khulega, login aur captcha aap karein, uske baad download apne aap shuru hoga. Nothing is filed.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {FY_MONTHS.map(m => (
          <label key={m} className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-semibold ${months.includes(m) ? 'border-indigo-500 bg-indigo-50 text-indigo-900' : 'border-slate-200 text-slate-600'}`}>
            <input type="checkbox" className="mr-1.5 align-middle" checked={months.includes(m)} disabled={busy} onChange={() => toggle(m)} />
            {m}
          </label>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={startRun} disabled={busy || months.length === 0}
          className="rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
          {busy ? 'Running…' : `Open portal & download ${months.length || ''} month(s)`}
        </button>
        <button type="button" onClick={downloadReport} disabled={reportBusy || !gstin}
          className="rounded-xl border border-indigo-300 bg-white px-3 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-50 disabled:opacity-50">
          {reportBusy ? 'Creating report…' : 'Generate report (.xlsx)'}
        </button>
        <button type="button" onClick={loadView} disabled={viewBusy || !gstin}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50">
          {viewBusy ? 'Loading…' : 'See report'}
        </button>
        {runMessage && <span className="text-xs text-slate-600">{runMessage}</span>}
      </div>

      {view && (
        <div className="space-y-3">
          <p className="text-xs text-slate-500">{view.note}</p>
          <div className="flex flex-wrap gap-2">
            {view.sheets.map((s: any, i: number) => (
              <button key={s.name} type="button" onClick={() => setActiveSheet(i)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${i === activeSheet ? 'border-indigo-500 bg-indigo-50 text-indigo-900' : 'border-slate-200 text-slate-600'}`}>
                {s.name}
              </button>
            ))}
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-800 text-white">
                <tr>
                  <th className="sticky left-0 bg-slate-800 px-3 py-2 text-left">Particulars</th>
                  {view.months.map((m: string) => <th key={m} className="px-3 py-2 text-right">{m}</th>)}
                  <th className="px-3 py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {view.sheets[activeSheet].rows.map((r: any, i: number) => (
                  r.section ? (
                    <tr key={i} className="bg-slate-100">
                      <td colSpan={view.months.length + 2} className="px-3 py-1.5 font-bold text-slate-800">{r.label}</td>
                    </tr>
                  ) : (
                    <tr key={i} className="border-t border-slate-100">
                      <td className="sticky left-0 bg-white px-3 py-1.5 text-slate-700">{r.label}</td>
                      {r.values.map((v: number | null, j: number) => (
                        <td key={j} className="px-3 py-1.5 text-right tabular-nums">{fmt(v)}</td>
                      ))}
                      <td className="px-3 py-1.5 text-right font-bold tabular-nums">{fmt(r.total)}</td>
                    </tr>
                  )
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {results.length > 0 && (
        <ul className="space-y-1 text-xs">
          {results.map(r => (
            <li key={r.period} className={r.status === 'ERROR' ? 'text-rose-700' : r.status === 'PARTIAL' ? 'text-amber-700' : 'text-emerald-700'}>
              {r.period}: {r.status} {r.error || r.message || ''}
            </li>
          ))}
        </ul>
      )}

      <div>
        <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Stored GSTR-3B months</h4>
        {stored.length === 0 ? (
          <p className="text-xs text-slate-500">Nothing stored yet.</p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="text-slate-500">
              <tr><th className="py-1">Period</th><th>Status</th><th>Summary</th><th>Tax payable</th><th>Fetched</th></tr>
            </thead>
            <tbody>
              {stored.map(r => (
                <tr key={r.period_key} className="border-t border-slate-100">
                  <td className="py-1 font-medium">{periodLabel(r.period_key)}</td>
                  <td>{r.status || '—'}</td>
                  <td>{r.has_summary ? 'Yes' : 'No'}</td>
                  <td>{r.has_tax_payable ? 'Yes' : 'No'}</td>
                  <td>{new Date(r.fetched_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
