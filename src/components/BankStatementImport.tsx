import React, { useRef, useState } from 'react';
import { toast } from 'sonner';
import { safeApiFetch } from '@/lib/api';
import type { MultiEntryVoucher } from '@/lib/tallyXmlEngine';
import { findTransferPairs } from '@/lib/bankTransferPairing';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

// Bank statement import: upload Excel / text PDF -> local parse -> preview -> load into the voucher list.
// Nothing is sent outside this machine; parsing runs on the local server.

type TxStatus = 'ok' | 'mismatch' | 'unclassified';
interface StatementTx {
  date: string;
  narration: string;
  dr: number;
  cr: number;
  balance: number | null;
  status: TxStatus;
}
interface StatementResult {
  file: string;
  account: string | null;
  accountOptions: string[];
  source: 'excel' | 'pdf';
  sheet: string | null;
  transactions: StatementTx[];
  counts: Record<TxStatus, number>;
  from: string;
  to: string;
}
interface StagedFile extends StatementResult {
  id: string;
  ledger: string; // Tally bank ledger chosen for this statement
}

type ParseOutcome =
  | { ok: true; data: StatementResult }
  | { ok: false; code: string; error: string };

const SUSPENSE = 'Suspense A/c';
const PREVIEW_LIMIT = 200;
const LOCKED_CODES = ['PASSWORD_REQUIRED', 'PASSWORD_INCORRECT'];

const txKey = (ledger: string, t: StatementTx) => [ledger, t.date, t.narration, t.dr, t.cr, t.balance].join('|');
const fmt = (n: number) => (n ? n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');

// One file to the local server. Password is sent only when given.
async function parseFile(file: File, password?: string): Promise<ParseOutcome> {
  const body = new FormData();
  body.append('file', file);
  if (password) body.append('password', password);
  const res = await safeApiFetch('/api/bank-statements/parse', { method: 'POST', body });
  const data = await res.json();
  if (res.ok) return { ok: true, data };
  return { ok: false, code: data.code || 'PARSE_ERROR', error: data.error || `HTTP ${res.status}` };
}

interface Props {
  onLoad: (vouchers: MultiEntryVoucher[]) => void;
}

export const BankStatementImport: React.FC<Props> = ({ onLoad }) => {
  const [files, setFiles] = useState<StagedFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [loadedKeys, setLoadedKeys] = useState<Set<string>>(new Set());
  const inputRef = useRef<HTMLInputElement>(null);
  const voucherSeq = useRef<Record<string, number>>({});

  // Password popup: one queue of locked files, asked one at a time
  const [locked, setLocked] = useState<File[]>([]);
  const [password, setPassword] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwChecking, setPwChecking] = useState(false);

  const addStaged = (data: StatementResult, file: File) =>
    setFiles((prev) => [...prev, { ...data, id: `${file.name}-${Date.now()}-${Math.random()}`, ledger: data.account || '' }]);

  const upload = async (list: File[]) => {
    setBusy(true);
    const stillLocked: File[] = [];
    for (const file of list) {
      try {
        const out = await parseFile(file);
        if (out.ok === true) addStaged(out.data, file);
        else if (out.ok === false && LOCKED_CODES.includes(out.code)) stillLocked.push(file);
        else toast.error(out.error);
      } catch (err: any) {
        toast.error(err.message || `Could not read ${file.name}`);
      }
    }
    setBusy(false);
    if (inputRef.current) inputRef.current.value = '';
    if (stillLocked.length) {
      setPwError('');
      setPassword('');
      setLocked(stillLocked);
    }
  };

  // Submit from the popup: try the password on the file in front; if it works, try it silently on the rest
  const submitPassword = async () => {
    if (!locked.length || !password) return;
    setPwChecking(true);
    const first = await parseFile(locked[0], password);
    if (first.ok === false) {
      setPwChecking(false);
      if (first.code === 'PASSWORD_INCORRECT' || first.code === 'PASSWORD_REQUIRED') {
        setPwError('Password galat hai. Dobara try karein.');
      } else {
        toast.error(first.error);
        setLocked(locked.slice(1));
        setPassword('');
        setPwError('');
      }
      return;
    }
    addStaged(first.data, locked[0]);
    const rest: File[] = [];
    for (const file of locked.slice(1)) {
      const out = await parseFile(file, password).catch(() => null);
      if (out && out.ok) addStaged(out.data, file);
      else rest.push(file);
    }
    setPwChecking(false);
    setPassword('');
    setPwError('');
    setLocked(rest);
  };

  const skipLocked = () => {
    setPassword('');
    setPwError('');
    setLocked((prev) => prev.slice(1));
  };

  const setLedger = (id: string, ledger: string) =>
    setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, ledger } : f)));

  // Verified rows (balance matches, account chosen); the same transaction in two files counts once
  const allRows = files
    .flatMap((f) =>
      f.ledger.trim() ? f.transactions.filter((t) => t.status === 'ok').map((t) => ({ f, t, key: txKey(f.ledger.trim(), t) })) : []
    )
    .filter((r, i, arr) => arr.findIndex((x) => x.key === r.key) === i);

  // Money between two of your own accounts becomes one Contra voucher instead of two Payment/Receipt
  const transferPairs = findTransferPairs(
    allRows.map((r) => ({ key: r.key, account: r.f.ledger.trim(), date: r.t.date, dr: r.t.dr, cr: r.t.cr, narration: r.t.narration }))
  );
  const pairedKeys = new Set(transferPairs.flatMap((p) => [p.out.key, p.in.key]));
  const newPairs = transferPairs.filter((p) => !loadedKeys.has(p.out.key) && !loadedKeys.has(p.in.key));
  const newRows = allRows.filter((r) => !loadedKeys.has(r.key) && !pairedKeys.has(r.key));
  const needsCheck = files.reduce((n, f) => n + f.counts.mismatch + f.counts.unclassified, 0);

  const loadIntoVouchers = () => {
    const vouchers: MultiEntryVoucher[] = newRows.map(({ f, t }) => {
      const ledger = f.ledger.trim();
      const code = ledger.replace(/\D/g, '') || ledger.replace(/\s+/g, '');
      const n = (voucherSeq.current[code] = (voucherSeq.current[code] || 0) + 1);
      const isPayment = t.dr > 0; // money out of the bank
      const amt = isPayment ? t.dr : t.cr;
      return {
        id: `bank-${code}-${Date.now()}-${n}`,
        date: t.date,
        voucherType: isPayment ? 'Payment' : 'Receipt',
        voucherNumber: `BS-${code}-${String(n).padStart(4, '0')}`,
        narration: t.narration,
        // Payment: Dr Suspense, Cr bank. Receipt: Dr bank, Cr Suspense. Negative = Dr.
        legs: isPayment
          ? [{ ledgerName: SUSPENSE, amount: -amt }, { ledgerName: ledger, amount: amt }]
          : [{ ledgerName: ledger, amount: -amt }, { ledgerName: SUSPENSE, amount: amt }],
        checkTotal: 0,
      };
    });
    const contra: MultiEntryVoucher[] = newPairs.map((p, i) => ({
      id: `contra-${p.ref}-${Date.now()}-${i}`,
      date: p.out.date,
      voucherType: 'Contra',
      voucherNumber: `CT-${p.ref.slice(-8)}`,
      narration: `Transfer ${p.out.account} to ${p.in.account} (${p.ref})`,
      // Contra: Dr receiving bank, Cr paying bank
      legs: [
        { ledgerName: p.in.account, amount: -p.amount },
        { ledgerName: p.out.account, amount: p.amount },
      ],
      checkTotal: 0,
    }));
    onLoad([...vouchers, ...contra]);
    setLoadedKeys((prev) => new Set([
      ...prev,
      ...newRows.map((r) => r.key),
      ...newPairs.flatMap((p) => [p.out.key, p.in.key]),
    ]));
    toast.success(`Loaded ${vouchers.length.toLocaleString('en-IN')} transaction(s) and ${contra.length} transfer(s) into Vouchers`);
  };

  const popupOpen = locked.length > 0;

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl shadow-2xs p-4 sm:p-5 space-y-4">
      <Dialog open={popupOpen} onOpenChange={(open) => { if (!open && !pwChecking) skipLocked(); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Password required</DialogTitle>
            <DialogDescription>
              {locked[0]?.name} password se protected hai. Password daalein, file apne aap load ho jaayegi.
              {locked.length > 1 && ` (${locked.length - 1} aur file(s) bhi locked hain. Ye password unpar bhi try hoga.)`}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitPassword();
            }}
            className="space-y-3"
          >
            <input
              type="password"
              autoFocus
              autoComplete="off"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {pwError && <p className="text-xs text-rose-600">{pwError}</p>}
            <DialogFooter className="gap-2">
              <button
                type="button"
                onClick={skipLocked}
                disabled={pwChecking}
                className="px-3 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Skip this file
              </button>
              <button
                type="submit"
                disabled={!password || pwChecking}
                className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {pwChecking ? 'Checking...' : 'Unlock'}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-800">Bank Statement Import</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Excel (.xlsx) ya text PDF upload karein. Parsing is machine par hoti hai, kuch bahar nahi jaata.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".xlsx,.xls,.pdf"
            className="hidden"
            onChange={(e) => e.target.files && upload(Array.from(e.target.files))}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold shadow-2xs cursor-pointer"
          >
            {busy ? 'Reading statements...' : 'Choose statements'}
          </button>
          {files.length > 0 && (
            <button
              type="button"
              onClick={() => setFiles([])}
              className="px-3 py-2 rounded-xl text-slate-500 hover:text-rose-600 text-xs font-medium cursor-pointer"
            >
              Clear list
            </button>
          )}
        </div>
      </div>

      {files.length === 0 ? (
        <p className="text-xs text-slate-400 text-center py-8">No statements yet. Choose one or more Excel / PDF files.</p>
      ) : (
        <>
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="text-left px-3 py-2 font-semibold">File</th>
                  <th className="text-left px-3 py-2 font-semibold">Bank ledger</th>
                  <th className="text-left px-3 py-2 font-semibold">Period</th>
                  <th className="text-right px-3 py-2 font-semibold">Verified</th>
                  <th className="text-right px-3 py-2 font-semibold">Needs check</th>
                </tr>
              </thead>
              <tbody>
                {files.map((f) => (
                  <tr key={f.id} className="border-t border-slate-100">
                    <td className="px-3 py-2 text-slate-700">
                      {f.file} <span className="text-slate-400">({f.source.toUpperCase()}{f.sheet ? `, ${f.sheet}` : ''})</span>
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={f.ledger}
                        onChange={(e) => setLedger(f.id, e.target.value)}
                        placeholder="Type bank name"
                        className={`w-56 rounded-lg border px-2 py-1 text-xs ${f.ledger.trim() ? 'border-slate-200' : 'border-amber-300 bg-amber-50'}`}
                      />
                    </td>
                    <td className="px-3 py-2 text-slate-600">{f.from && f.to ? `${f.from} to ${f.to}` : '-'}</td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-700">{f.counts.ok}</td>
                    <td className="px-3 py-2 text-right font-mono text-amber-700">{f.counts.mismatch + f.counts.unclassified}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {needsCheck > 0 && (
            <p className="text-xs text-amber-700">
              {needsCheck} row(s) balance se match nahi hui ya amount pakda nahi gaya. Inhe load nahi kiya gaya.
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              {newRows.length.toLocaleString('en-IN')} verified row(s) and {newPairs.length} transfer(s) ready. Load karne ke baad Universal Vouchers tab mein verify karke Tally par bhejein.
            </p>
            <button
              type="button"
              disabled={newRows.length + newPairs.length === 0}
              onClick={loadIntoVouchers}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-2xs cursor-pointer"
            >
              Load {(newRows.length + newPairs.length).toLocaleString('en-IN')} into Vouchers
            </button>
          </div>

          {newRows.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-xl max-h-96">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 sticky top-0">
                  <tr>
                    <th className="text-left px-3 py-2 font-semibold">Date</th>
                    <th className="text-left px-3 py-2 font-semibold">Bank</th>
                    <th className="text-left px-3 py-2 font-semibold">Narration</th>
                    <th className="text-right px-3 py-2 font-semibold">Withdrawal</th>
                    <th className="text-right px-3 py-2 font-semibold">Deposit</th>
                    <th className="text-right px-3 py-2 font-semibold">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {newRows.slice(0, PREVIEW_LIMIT).map(({ f, t, key }) => (
                    <tr key={key} className="border-t border-slate-100">
                      <td className="px-3 py-1.5 font-mono text-slate-700">{t.date}</td>
                      <td className="px-3 py-1.5 text-slate-600">{f.ledger}</td>
                      <td className="px-3 py-1.5 text-slate-700 max-w-md truncate" title={t.narration}>{t.narration}</td>
                      <td className="px-3 py-1.5 text-right font-mono text-rose-700">{fmt(t.dr)}</td>
                      <td className="px-3 py-1.5 text-right font-mono text-emerald-700">{fmt(t.cr)}</td>
                      <td className="px-3 py-1.5 text-right font-mono text-slate-600">{fmt(t.balance ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {newRows.length > PREVIEW_LIMIT && (
                <p className="text-[11px] text-slate-400 px-3 py-2">
                  Showing first {PREVIEW_LIMIT}. Baaki sab load honge.
                </p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default BankStatementImport;
