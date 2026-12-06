import React, { useState, useEffect, useMemo } from 'react';
import { toast } from 'sonner';
import { safeApiFetch } from '@/lib/api';
import {
  convertGstr1ToTallyVouchers,
  parseExistingReferences,
  resolveTallyGroup,
  Gstr1Row,
} from '@/lib/gstr1TallyEngine';
import { exportPriorFyReportXlsx } from '@/lib/priorFyReport';
import { generateMultiEntryXml, generateMasterLedgersXml, MultiEntryVoucher, MasterLedger } from '@/lib/tallyXmlEngine';
import { parseTallyResponse } from '@/lib/gstr2bTallyEngine';
import { sendTallyRequest, fetchAllGroupNames, TallyCompanyInfo } from '@/lib/tallyApi';

interface ClientItem {
  id: string;
  gstin: string;
  trade_name?: string;
  legal_name?: string;
}

interface Gstr1DirectEntryTabProps {
  tallyHost: string;
  tallyPort: number;
  isTallyConnected: boolean;
  tallyCompany: TallyCompanyInfo | null;
}

const FY_OPTIONS = ['2026-27', '2025-26', '2024-25', '2023-24', '2022-23'];
const CHUNK = 50;
const OVERRIDE_KEY = 'gstr1PartyNameOverrides';
const readOverrides = (): Record<string, string> => {
  try { return JSON.parse(localStorage.getItem(OVERRIDE_KEY) || '{}'); } catch { return {}; }
};
const FY_MONTHS = ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'January', 'February', 'March'];

/** "April" → "April 2025" within FY 2025-26; January–March fall in the FY end year. */
const periodLabel = (month: string, fy: string) => {
  const startYr = Number(fy.slice(0, 4));
  const year = ['January', 'February', 'March'].includes(month) ? startYr + 1 : startYr;
  return `${month} ${year}`;
};

const companyName = (c: TallyCompanyInfo | null) =>
  (c && ((c as any).name || (c as any).companyName)) || 'Tally Company';

const escapeTally = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const downloadText = (name: string, text: string) => {
  const blob = new Blob([text], { type: 'application/xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

/** Reads Tally's ledgers: names (lower-cased, for check-then-create) and party name per GSTIN. */
async function fetchTallyLedgers(host: string, port: number, company: string): Promise<{ names: Set<string>; partyNames: Map<string, string> }> {
  const xml = `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>AllLedgerList</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVCURRENTCOMPANY>${escapeTally(company)}</SVCURRENTCOMPANY></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="AllLedgerList"><TYPE>Ledger</TYPE><FETCH>Name, PartyGSTIN</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;
  const raw = await sendTallyRequest(xml, { host, port });
  const names = new Set<string>();
  const partyNames = new Map<string, string>();
  const re = /<LEDGER\b[^>]*NAME="([^"]+)"[^>]*>([\s\S]*?)<\/LEDGER>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const name = m[1].trim();
    names.add(name.toLowerCase());
    const gstin = /<PARTYGSTIN\b[^>]*>([^<]+)<\/PARTYGSTIN>/i.exec(m[2])?.[1]?.trim().toUpperCase();
    // A ledger named by its own GSTIN is our old placeholder, not a real party name.
    if (gstin && name.toUpperCase() !== gstin && !partyNames.has(gstin)) partyNames.set(gstin, name);
  }
  return { names, partyNames };
}

/** Reads REFERENCE values of Sales and Credit Note vouchers already in Tally. */
async function fetchTallyInvoiceRefs(host: string, port: number, company: string): Promise<Set<string>> {
  const xml = `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>DayBookVouchers</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVCURRENTCOMPANY>${escapeTally(company)}</SVCURRENTCOMPANY><SVFROMDATE>20200401</SVFROMDATE><SVTODATE>20300331</SVTODATE></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="DayBookVouchers"><TYPE>Voucher</TYPE><METHOD>REFERENCE : $Reference</METHOD><METHOD>VOUCHERTYPENAME : $VoucherTypeName</METHOD><FILTER>SalesOrCreditNote</FILTER></COLLECTION><SYSTEM TYPE="FORMULAS" NAME="SalesOrCreditNote">$VoucherTypeName = "Sales" OR $VoucherTypeName = "Credit Note"</SYSTEM></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;
  const raw = await sendTallyRequest(xml, { host, port });
  return parseExistingReferences(raw);
}

export const Gstr1DirectEntryTab: React.FC<Gstr1DirectEntryTabProps> = ({
  tallyHost,
  tallyPort,
  isTallyConnected,
  tallyCompany,
}) => {
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [selectedGstin, setSelectedGstin] = useState('');
  const [financialYear, setFinancialYear] = useState(FY_OPTIONS[1]);
  const [selectedPeriod, setSelectedPeriod] = useState('FULL_YEAR');
  const [rows, setRows] = useState<Gstr1Row[]>([]);
  const [partyNames, setPartyNames] = useState<Map<string, string>>(new Map());
  const [existingRefs, setExistingRefs] = useState<Set<string>>(new Set());
  // Names typed by the user for GSTINs that Tally does not know. Tally's names win.
  const [overrides, setOverrides] = useState<Record<string, string>>(readOverrides);
  const withOverrides = (tallyNames: Map<string, string>) => {
    const merged = new Map<string, string>(Object.entries(overrides).filter(([, v]) => v));
    tallyNames.forEach((v, k) => merged.set(k, v));
    return merged;
  };
  const saveOverride = (gstin: string, name: string) => {
    const next = { ...overrides, [gstin]: name.trim() };
    setOverrides(next);
    localStorage.setItem(OVERRIDE_KEY, JSON.stringify(next));
  };

  // Read party names and already-posted invoices from Tally so the preview matches a push.
  useEffect(() => {
    if (!isTallyConnected) { setPartyNames(new Map()); setExistingRefs(new Set()); return; }
    const co = companyName(tallyCompany);
    Promise.all([
      fetchTallyLedgers(tallyHost, tallyPort, co),
      fetchTallyInvoiceRefs(tallyHost, tallyPort, co),
    ])
      .then(([ledgers, refs]) => { setPartyNames(ledgers.partyNames); setExistingRefs(refs); })
      .catch(err => console.error('Tally read failed:', err));
  }, [isTallyConnected, tallyHost, tallyPort, tallyCompany]);
  const [loading, setLoading] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [progress, setProgress] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const res = await safeApiFetch('/api/clients');
        const data = await res.json();
        setClients(Array.isArray(data) ? data : data.clients || []);
      } catch (err) {
        console.error('Failed to load clients:', err);
      }
    })();
  }, []);

  useEffect(() => {
    if (!selectedGstin) { setRows([]); return; }
    (async () => {
      setLoading(true);
      try {
        const scope = selectedPeriod === 'FULL_YEAR'
          ? `financialYear=${encodeURIComponent(financialYear)}`
          : `period=${encodeURIComponent(selectedPeriod)}`;
        const res = await safeApiFetch(`/api/gstr1/invoices/${encodeURIComponent(selectedGstin)}?${scope}`);
        const data = await res.json();
        const all: Gstr1Row[] = (data.invoices || []) as Gstr1Row[];
        setRows(all.filter(r => /^(B2B|CDNR)$/i.test(r.section || '')));
      } catch (err) {
        toast.error('Could not load GSTR-1 invoices');
      } finally {
        setLoading(false);
      }
    })();
  }, [selectedGstin, financialYear, selectedPeriod]);

  const company = companyName(tallyCompany);

  // Preview uses Tally's party names and existing invoices so counts match what a push would do.
  const effectiveNames = useMemo(
    () => withOverrides(partyNames),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [partyNames, overrides]
  );
  const preview = useMemo(
    () => convertGstr1ToTallyVouchers(rows, { financialYear, partyNames: effectiveNames, existingReferences: existingRefs }),
    [rows, financialYear, effectiveNames, existingRefs]
  );
  const unnamed = useMemo(() => {
    const counts = new Map<string, number>();
    preview.noNameRows.forEach(r => counts.set(r.ctin, (counts.get(r.ctin) || 0) + 1));
    return [...counts.entries()];
  }, [preview]);

  const handleDownloadXml = () => {
    const run = async () => {
      const partyNames = withOverrides(isTallyConnected
        ? (await fetchTallyLedgers(tallyHost, tallyPort, company)).partyNames
        : new Map<string, string>());
      const result = convertGstr1ToTallyVouchers(rows, { financialYear, partyNames });
      if (result.vouchers.length === 0) {
        toast.error('No invoices to convert (prior-FY, duplicate or unnamed parties)');
        return;
      }
      downloadText(
        `GSTR1_Sales_Vouchers_${selectedGstin}_${financialYear}.xml`,
        generateMultiEntryXml(result.vouchers, company)
      );
      const note = result.noNameRows.length ? `. Skipped ${result.noNameRows.length} with no party name` : '';
      toast.success(`Downloaded ${result.vouchers.length} vouchers XML${note}`);
    };
    run().catch(err => toast.error(`Download failed: ${err?.message || err}`));
  };

  const handleDownloadPriorFy = () => {
    if (preview.priorFyRows.length === 0) return;
    // Report reuses the 2B row shape (ctin, supplier_name, inum, idt, txval, igst, cgst, sgst, cess, total_val)
    const asReport = preview.priorFyRows.map(r => ({
      ctin: r.ctin,
      supplier_name: r.cname || '',
      inum: r.inum,
      idt: r.idt,
      txval: r.txval,
      igst: r.iamt || 0,
      cgst: r.camt || 0,
      sgst: r.samt || 0,
      cess: r.csamt || 0,
      total_val: r.val || 0,
    }));
    exportPriorFyReportXlsx(asReport as any, financialYear);
  };

  const handlePush = async () => {
    if (!isTallyConnected) {
      toast.error('TallyPrime is not connected. Open Tally and enable Server mode.');
      return;
    }
    setPushing(true);
    try {
      setProgress('Checking Tally for existing invoices and ledgers...');
      const [existingRefs, tallyLedgers, tallyGroups] = await Promise.all([
        fetchTallyInvoiceRefs(tallyHost, tallyPort, company),
        fetchTallyLedgers(tallyHost, tallyPort, company),
        fetchAllGroupNames({ host: tallyHost, port: tallyPort, company }).then(gs => gs.map(g => g.name)),
      ]);

      // Re-run conversion with Tally's references so duplicates are skipped.
      const result = convertGstr1ToTallyVouchers(rows, {
        financialYear,
        existingReferences: existingRefs,
        partyNames: withOverrides(tallyLedgers.partyNames),
      });

      // Map each default group to the company's own group name (e.g. "Duties and Taxes").
      const missingGroups = new Set<string>();
      const newMasters: MasterLedger[] = result.masters
        .filter(m => !tallyLedgers.names.has(m.ledgerName.toLowerCase().trim()))
        .map(m => {
          const resolved = resolveTallyGroup(m.parentGroup, tallyGroups);
          if (!resolved) missingGroups.add(m.parentGroup);
          return { ...m, parentGroup: resolved ?? m.parentGroup };
        });
      if (missingGroups.size > 0) {
        toast.error(`Tally company has no group: ${[...missingGroups].join(', ')}. Nothing was pushed.`);
        return;
      }

      let created = 0;
      let errors = 0;
      const lineErrors: string[] = [];

      for (let i = 0; i < newMasters.length; i += CHUNK) {
        setProgress(`Creating ledgers ${i + 1}-${Math.min(i + CHUNK, newMasters.length)} of ${newMasters.length}...`);
        const resp = await sendTallyRequest(generateMasterLedgersXml(newMasters.slice(i, i + CHUNK), company), { host: tallyHost, port: tallyPort });
        const p = parseTallyResponse(resp);
        errors += p.errors + p.exceptions;
        lineErrors.push(...p.lineErrors);
      }

      for (let i = 0; i < result.vouchers.length; i += CHUNK) {
        setProgress(`Pushing vouchers ${i + 1}-${Math.min(i + CHUNK, result.vouchers.length)} of ${result.vouchers.length}...`);
        const resp = await sendTallyRequest(generateMultiEntryXml(result.vouchers.slice(i, i + CHUNK), company), { host: tallyHost, port: tallyPort });
        const p = parseTallyResponse(resp);
        created += p.created;
        errors += p.errors + p.exceptions;
        lineErrors.push(...p.lineErrors);
      }

      const skipped = result.duplicateRows.length;
      const prior = result.priorFyRows.length;
      const unnamed = result.noNameRows.length;
      if (unnamed > 0) {
        const gstins = [...new Set(result.noNameRows.map(r => r.ctin))].join(', ');
        toast.message(`${unnamed} invoices not pushed: no party name in Tally for ${gstins}`);
      }
      if (errors > 0) {
        toast.error(`Pushed ${created}, ${errors} rejected. ${lineErrors.slice(0, 2).join(' | ')}`);
      } else {
        toast.success(`Created ${created} vouchers. Skipped ${skipped} already in Tally, ${prior} prior-FY.`);
      }
    } catch (err: any) {
      toast.error(`Push failed: ${err?.message || err}`);
    } finally {
      setPushing(false);
      setProgress('');
    }
  };

  const selectedClient = clients.find(c => c.gstin === selectedGstin);

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl shadow-2xs p-5 space-y-5">
      <div>
        <h3 className="text-base font-bold text-slate-900">GSTR-1 Direct Entry (Sales & Credit Notes)</h3>
        <p className="text-xs text-slate-500 mt-1">B2B invoices become Sales vouchers, CDNR notes become Credit Note vouchers. Prior-FY invoices are reported, not entered.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="text-xs font-semibold text-slate-600">
          Client
          <select
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            value={selectedGstin}
            onChange={e => setSelectedGstin(e.target.value)}
          >
            <option value="">Select client</option>
            {clients.map(c => (
              <option key={c.id} value={c.gstin}>
                {(c.trade_name || c.legal_name || c.gstin)} ({c.gstin})
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600">
          Financial year
          <select
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            value={financialYear}
            onChange={e => { setFinancialYear(e.target.value); setSelectedPeriod('FULL_YEAR'); }}
          >
            {FY_OPTIONS.map(fy => <option key={fy} value={fy}>{fy}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600">
          Period
          <select
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            value={selectedPeriod}
            onChange={e => setSelectedPeriod(e.target.value)}
          >
            <option value="FULL_YEAR">Full Year (12 Months)</option>
            {FY_MONTHS.map(m => (
              <option key={m} value={periodLabel(m, financialYear)}>{m}</option>
            ))}
          </select>
        </label>
      </div>

      {selectedClient && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-sm">
          <Stat label="Sales vouchers" value={loading ? '…' : String(preview.vouchers.filter(v => v.voucherType === 'Sales').length)} />
          <Stat label="Credit notes" value={loading ? '…' : String(preview.vouchers.filter(v => v.voucherType === 'Credit Note').length)} />
          <Stat label="Prior-FY (report only)" value={loading ? '…' : String(preview.priorFyRows.length)} />
          <Stat label="Already in Tally" value={loading ? '…' : String(preview.duplicateRows.length)} />
          <Stat label="No party name" value={loading ? '…' : String(preview.noNameRows.length)} />
        </div>
      )}

      {selectedGstin && !loading && rows.length === 0 && (
        <p className="text-sm text-amber-700">No B2B or CDNR rows saved for this client and FY. Download GSTR-1 first.</p>
      )}

      {unnamed.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 space-y-2">
          <p className="text-xs font-semibold text-amber-800">
            These GSTINs have no party name in Tally. Type the name and save it; it is kept on this computer. Tally's names are used first.
          </p>
          {unnamed.map(([gstin, count]) => (
            <UnnamedPartyRow key={gstin} gstin={gstin} count={count} onSave={name => saveOverride(gstin, name)} />
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          onClick={handleDownloadXml}
          disabled={!selectedGstin || preview.vouchers.length === 0}
          className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-semibold disabled:opacity-40 active:scale-[0.97] transition-transform"
        >
          Download XML
        </button>
        <button
          onClick={handlePush}
          disabled={!selectedGstin || pushing || preview.vouchers.length === 0}
          className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold disabled:opacity-40 active:scale-[0.97] transition-transform"
        >
          {pushing ? 'Pushing…' : 'Push to Tally (Port 9000)'}
        </button>
        <button
          onClick={handleDownloadPriorFy}
          disabled={preview.priorFyRows.length === 0}
          className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold disabled:opacity-40 active:scale-[0.97] transition-transform"
        >
          Download prior-FY report ({preview.priorFyRows.length})
        </button>
      </div>
      {progress && <p className="text-xs text-slate-500">{progress}</p>}
    </div>
  );
};

const Stat: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2">
    <div className="text-[11px] uppercase tracking-wide text-slate-500">{label}</div>
    <div className="text-lg font-bold text-slate-900">{value}</div>
  </div>
);

const UnnamedPartyRow: React.FC<{ gstin: string; count: number; onSave: (name: string) => void }> = ({ gstin, count, onSave }) => {
  const [name, setName] = useState('');
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-mono text-xs text-slate-700">{gstin}</span>
      <span className="text-xs text-slate-500">({count} invoice{count > 1 ? 's' : ''})</span>
      <input
        value={name}
        onChange={e => setName(e.target.value)}
        placeholder="Party name as in Tally"
        className="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-2 py-1 text-sm"
      />
      <button
        onClick={() => { if (name.trim()) { onSave(name); toast.success(`Saved name for ${gstin}`); } }}
        disabled={!name.trim()}
        className="px-3 py-1 rounded-lg bg-slate-900 text-white text-xs font-semibold disabled:opacity-40"
      >
        Save name
      </button>
    </div>
  );
};
