/**
 * Shared cash scan core (Sec 40A(3), 269SS/T, negative cash).
 * Single source for the Statutory Audit cash screen (AuditModule) and the Monthly Audit 3.6 section.
 * Tally is read one calendar month at a time so a long year does not hit one big request timeout.
 */
import {
  sendTallyRequest,
  fetchTallyMetadata,
  clearTallyMetadataCache,
  extractLedgerNameFromBlock,
  type TallyConnectionConfig
} from '@/lib/tallyApi';
import {
  runCashComplianceAudit,
  type AuditParty,
  type CashAuditObservation,
  type TallyVoucherEntry
} from '@/lib/auditEngine';

export interface CashLedgerMaps {
  ledgerParentMap?: Map<string, string>;
  groupParentMap?: Map<string, string>;
}

export interface CashLedgerEntry {
  ledgerName: string;
  date: string;
  voucherType: string;
  voucherNumber: string;
  amount: number;
  isDebit: boolean;
}

export interface CashLedgerData {
  metadata: CashLedgerMaps;
  accounts: AuditParty[];
  cashMap: Map<string, TallyVoucherEntry[]>;
  entries: CashLedgerEntry[];
}

export interface CashFetchOptions {
  fromDate: string;       // ISO yyyy-mm-dd
  evaluationDate: string; // closing balance is taken as of this date
  fetchTo: string;        // last date to read from Tally (>= evaluationDate)
  onProgress?: (done: number, total: number, label: string) => void;
  isCancelled?: () => boolean;
}

export interface CashScanSnapshot {
  fy: string;
  fromDate: string;
  evaluationDate: string;
  syncedAt: string;
  cashVoucherCount: number;
  openingBalance: number;
  observations: CashAuditObservation[];
}

const MONTH_NUMBERS: Record<string, string> = {
  April: '04', May: '05', June: '06', July: '07', August: '08', September: '09',
  October: '10', November: '11', December: '12', January: '01', February: '02', March: '03'
};

const pad2 = (n: number) => String(n).padStart(2, '0');
const isoOf = (y: number, m: number, d: number) => `${y}-${pad2(m)}-${pad2(d)}`;

const todayIso = (): string => {
  const d = new Date();
  return isoOf(d.getFullYear(), d.getMonth() + 1, d.getDate());
};

/** Calendar-month windows covering [from, to], both ends inclusive. */
export function monthWindows(from: string, to: string): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  let y = parseInt(from.slice(0, 4), 10);
  let m = parseInt(from.slice(5, 7), 10);
  let d = parseInt(from.slice(8, 10), 10);
  for (let guard = 0; guard < 240; guard++) {
    const start = isoOf(y, m, d);
    if (start > to) break;
    const lastDay = new Date(y, m, 0).getDate();
    const monthEnd = isoOf(y, m, lastDay);
    const end = monthEnd < to ? monthEnd : to;
    out.push({ from: start, to: end });
    const next = new Date(y, m - 1, parseInt(end.slice(8, 10), 10) + 1);
    y = next.getFullYear();
    m = next.getMonth() + 1;
    d = next.getDate();
  }
  return out;
}

/** FY "2026-27" → full-year window. Evaluation date stops at today while the FY is still running. */
export function fyScanWindow(fy: string, today: string = todayIso()) {
  const startYear = parseInt(fy.slice(0, 4), 10);
  const fromDate = `${startYear}-04-01`;
  const fyEnd = `${startYear + 1}-03-31`;
  return { fromDate, fyEnd, evaluationDate: today < fyEnd ? today : fyEnd };
}

// ─── Tally XML builders (dates passed without dashes, as Tally expects) ─────

export const buildAuditLedgerEntriesXml = (from: string, to: string): string => `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>AuditLedgerEntries</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVFROMDATE>${from}</SVFROMDATE>
        <SVTODATE>${to}</SVTODATE>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="AuditVouchers">
            <TYPE>Voucher</TYPE>
            <FILTER>IsAuditVch</FILTER>
          </COLLECTION>
          <SYSTEM TYPE="FORMULAS" NAME="IsAuditVch">
            ($$IsJournal:$VoucherTypeName OR $$IsPayment:$VoucherTypeName OR $$IsPurchase:$VoucherTypeName OR $$IsReceipt:$VoucherTypeName OR $$IsSales:$VoucherTypeName OR $$IsCreditNote:$VoucherTypeName OR $$IsDebitNote:$VoucherTypeName OR $$IsContra:$VoucherTypeName OR $VoucherTypeName = "Contra" OR $VoucherTypeName = "Journal" OR $VoucherTypeName = "Payment" OR $VoucherTypeName = "Purchase" OR $VoucherTypeName = "Receipt" OR $VoucherTypeName = "Sales" OR $VoucherTypeName = "Credit Note" OR $VoucherTypeName = "Debit Note") AND NOT $IsCancelled AND NOT $IsOptional
          </SYSTEM>

          <COLLECTION NAME="AuditLedgerEntries">
            <SOURCECOLLECTION>AuditVouchers</SOURCECOLLECTION>
            <WALK>AllLedgerEntries</WALK>
            <COMPUTE>VchDate : $..Date</COMPUTE>
            <COMPUTE>VchNumber : $..VoucherNumber</COMPUTE>
            <COMPUTE>VchType : $..VoucherTypeName</COMPUTE>
            <COMPUTE>LedgerName : $LedgerName</COMPUTE>
            <COMPUTE>Amount : $Amount</COMPUTE>
            <COMPUTE>IsDeemedPositive : $IsDeemedPositive</COMPUTE>
            <COMPUTE>VchId : $..MasterID</COMPUTE>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;

export const buildAuditLedgersXml = (toDate: string): string => `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>AuditLedgers</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVTODATE>${toDate.replace(/-/g, '')}</SVTODATE>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="AuditLedgers">
            <TYPE>Ledger</TYPE>
            <FETCH>Name, Parent, ClosingBalance, PartyGSTIN, Email, Phone</FETCH>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;

// ─── Ledger classification ───────────────────────────────────────────────────

export const isCashLedger = (ledgerName: string, maps?: CashLedgerMaps, parentGroupName?: string): boolean => {
  const nameUpper = ledgerName.toUpperCase().trim();
  if (nameUpper === 'CASH') return true;
  let current = (parentGroupName || '').toUpperCase().trim();
  if (!current) current = (maps?.ledgerParentMap?.get(nameUpper) || '').toUpperCase().trim();
  const groupMap = maps?.groupParentMap;
  if (!groupMap) return false;
  const visited = new Set<string>();
  while (current && !visited.has(current)) {
    if (current === 'CASH-IN-HAND' || current === 'CASH IN HAND' || current.includes('CASH IN HAND')) return true;
    visited.add(current);
    current = (groupMap.get(current) || '').toUpperCase().trim();
  }
  return false;
};

export const isLoanLedger = (ledgerName: string, maps?: CashLedgerMaps): boolean => {
  const parentGroup = maps?.ledgerParentMap?.get(ledgerName.toUpperCase().trim());
  if (!parentGroup) return false;
  const groupMap = maps?.groupParentMap;
  if (!groupMap) return false;
  let current = parentGroup.toUpperCase();
  const visited = new Set<string>();
  while (current && !visited.has(current)) {
    if (
      current.includes('LOAN') ||
      current === 'UNSECURED LOANS' ||
      current === 'SECURED LOANS' ||
      current === 'LOANS (LIABILITY)' ||
      current === 'LOANS & ADVANCES'
    ) return true;
    visited.add(current);
    current = groupMap.get(current) || '';
  }
  return false;
};

// ─── Tally fetch (month by month) ────────────────────────────────────────────

const num = (s?: string) => {
  const n = parseFloat((s || '').replace(/[₹,\s]|Dr|Cr/gi, ''));
  return isNaN(n) ? 0 : n;
};
const tag = (block: string, name: string) =>
  block.match(new RegExp(`<${name}\\b[^>]*>([^<]*)</${name}>`, 'i'))?.[1].trim() || '';
const unescapeXml = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Reads cash ledgers (closing as of evaluationDate) and their vouchers from fromDate to fetchTo. */
export async function fetchCashLedgerData(config: TallyConnectionConfig, opts: CashFetchOptions): Promise<CashLedgerData> {
  clearTallyMetadataCache();
  const metadata = await fetchTallyMetadata(config);

  const ledgersResp = await sendTallyRequest(buildAuditLedgersXml(opts.evaluationDate), config, 25000);
  const cashClosing = new Map<string, { name: string; closing: number }>();
  const ledgerRegex = /<LEDGER([^>]*)>([\s\S]*?)<\/LEDGER>/ig;
  let lm: RegExpExecArray | null;
  while ((lm = ledgerRegex.exec(ledgersResp)) !== null) {
    const name = extractLedgerNameFromBlock(lm[1], lm[2]);
    if (!name || !isCashLedger(name, metadata, tag(lm[0], 'PARENT'))) continue;
    const balStr = tag(lm[0], 'CLOSINGBALANCE');
    const raw = num(balStr);
    const isDebit = /dr/i.test(balStr) || (!/cr/i.test(balStr) && raw < 0);
    cashClosing.set(name.toUpperCase(), { name, closing: isDebit ? Math.abs(raw) : -Math.abs(raw) });
  }
  if (cashClosing.size === 0) throw new Error('No Cash-in-Hand ledger found in Tally');

  const entries: CashLedgerEntry[] = [];
  const cashMap = new Map<string, TallyVoucherEntry[]>();
  const windows = monthWindows(opts.fromDate, opts.fetchTo);
  const entryRegex = /<(?:AUDIT|ALL)?LEDGERENTR(?:IES|Y)(?:\.LIST)?[^>]*>([\s\S]*?)<\/(?:AUDIT|ALL)?LEDGERENTR(?:IES|Y)(?:\.LIST)?>/ig;

  for (let i = 0; i < windows.length; i++) {
    if (opts.isCancelled?.()) throw new Error('Cancelled');
    const w = windows[i];
    opts.onProgress?.(i, windows.length, w.from.slice(0, 7));
    const resp = await sendTallyRequest(
      buildAuditLedgerEntriesXml(w.from.replace(/-/g, ''), w.to.replace(/-/g, '')), config, 60000
    );
    let em: RegExpExecArray | null;
    entryRegex.lastIndex = 0;
    while ((em = entryRegex.exec(resp)) !== null) {
      const ledgerName = unescapeXml(tag(em[1], 'LEDGERNAME'));
      const amount = Math.abs(num(tag(em[1], 'AMOUNT')));
      if (!ledgerName || amount === 0) continue;
      const d = tag(em[1], 'VCHDATE').replace(/\D/g, '');
      const e: CashLedgerEntry = {
        ledgerName,
        date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`,
        voucherType: tag(em[1], 'VCHTYPE') || 'Voucher',
        voucherNumber: tag(em[1], 'VCHNUMBER') || `#${tag(em[1], 'VCHID')}`,
        amount,
        isDebit: tag(em[1], 'ISDEEMEDPOSITIVE') === 'Yes'
      };
      const key = ledgerName.toUpperCase();
      if (e.date > opts.evaluationDate) {
        // Tally returns closing as of today: take later entries back off the evaluation-date closing
        const cash = cashClosing.get(key);
        if (cash) cash.closing -= e.isDebit ? amount : -amount;
        continue;
      }
      entries.push(e);
      if (cashClosing.has(key)) {
        if (!cashMap.has(key)) cashMap.set(key, []);
        cashMap.get(key)!.push({ date: e.date, voucherType: e.voucherType, voucherNumber: e.voucherNumber, amount, isDebit: e.isDebit });
      }
    }
  }
  opts.onProgress?.(windows.length, windows.length, 'done');

  const accounts: AuditParty[] = [...cashClosing.entries()].map(([key, { name, closing }]) => {
    const vchs = cashMap.get(key) || [];
    const net = vchs.reduce((s, v) => s + (v.isDebit ? v.amount : -v.amount), 0);
    return {
      partyName: name, gstin: '', totalOutstanding: closing,
      parentGroup: 'Cash Account' as any, email: '', phone: '',
      invoiceCount: vchs.length, bills: [],
      netBalance: net, isAdvancePending: false, periodTxCount: vchs.length
    };
  });

  return { metadata, accounts, cashMap, entries };
}

/** Runs the 40A(3) / 269SS/T / negative cash scan on fetched cash data. Pure: no Tally calls. */
export function buildCashObservations(input: {
  accounts: AuditParty[];
  cashMap: Map<string, TallyVoucherEntry[]>;
  entries: CashLedgerEntry[];
  maps?: CashLedgerMaps;
  fromDate: string;
  evaluationDate: string;
}): { observations: CashAuditObservation[]; openingBalance: number; cashVoucherCount: number } {
  const { accounts, cashMap, entries, maps, fromDate, evaluationDate } = input;

  // Other side of each voucher (largest non-cash entry), so cash lines show who was paid / who paid
  const counterparty = new Map<string, { name: string; amount: number }>();
  entries.forEach(e => {
    if (isCashLedger(e.ledgerName, maps)) return;
    const key = `${e.date}|${e.voucherType}|${e.voucherNumber}`;
    const cur = counterparty.get(key);
    if (!cur || e.amount > cur.amount) counterparty.set(key, { name: e.ledgerName, amount: e.amount });
  });

  const cashVouchers: TallyVoucherEntry[] = [];
  for (const [name, vchs] of cashMap.entries()) {
    if (!isCashLedger(name, maps)) continue;
    vchs.forEach(v => {
      if (v.date < fromDate || v.date > evaluationDate) return;
      cashVouchers.push({ ...v, counterpartyLedger: counterparty.get(`${v.date}|${v.voucherType}|${v.voucherNumber}`)?.name });
    });
  }

  const openingBalance = accounts.reduce((sum, acc) => sum + acc.totalOutstanding - (acc.netBalance || 0), 0);
  if (cashVouchers.length === 0) return { observations: [], openingBalance, cashVoucherCount: 0 };

  const loanParties: { partyName: string; parentGroup: string }[] = [];
  for (const [name, parent] of (maps?.ledgerParentMap ?? new Map<string, string>()).entries()) {
    if (isLoanLedger(name, maps)) loanParties.push({ partyName: name, parentGroup: parent });
  }

  return {
    observations: runCashComplianceAudit(cashVouchers, loanParties, openingBalance, evaluationDate),
    openingBalance,
    cashVoucherCount: cashVouchers.length
  };
}

/** Full-year scan for the Monthly Audit 3.6 section (one saved snapshot per client + FY). */
export async function runMonthlyCashScan(
  port: number,
  fy: string,
  opts: { onProgress?: CashFetchOptions['onProgress']; isCancelled?: () => boolean } = {}
): Promise<CashScanSnapshot> {
  const { fromDate, fyEnd, evaluationDate } = fyScanWindow(fy);
  const data = await fetchCashLedgerData({ host: 'localhost', port }, {
    fromDate, evaluationDate, fetchTo: fyEnd, ...opts
  });
  const built = buildCashObservations({
    accounts: data.accounts, cashMap: data.cashMap, entries: data.entries,
    maps: data.metadata, fromDate, evaluationDate
  });
  return {
    fy,
    fromDate,
    evaluationDate,
    syncedAt: new Date().toISOString(),
    cashVoucherCount: built.cashVoucherCount,
    openingBalance: built.openingBalance,
    observations: built.observations
  };
}

/** Observations that fall in one calendar month (e.g. "November"). The CLOSING summary row is never shown. */
export function observationsForMonth(observations: CashAuditObservation[], month: string): CashAuditObservation[] {
  const mm = MONTH_NUMBERS[month];
  return observations.filter(o => o.voucherNumber !== 'CLOSING' && o.date.slice(5, 7) === mm);
}

export function summarizeCashObservations(observations: CashAuditObservation[]) {
  let sec40aCount = 0, sec40aAmt = 0, sec269Count = 0, sec269Amt = 0, negCashCount = 0, maxNegCash = 0;
  observations.forEach(obs => {
    if (obs.voucherNumber === 'CLOSING') return;
    if (obs.type === 'Disallowed Payment (40A(3))') {
      sec40aCount++;
      sec40aAmt += obs.amount;
    } else if (obs.type === 'Loan Violation (269SS/T)') {
      sec269Count++;
      sec269Amt += obs.amount;
    } else if (obs.type === 'Negative Cash Balance') {
      negCashCount++;
      if (obs.amount > maxNegCash) maxNegCash = obs.amount;
    }
  });
  return { sec40aCount, sec40aAmt, sec269Count, sec269Amt, negCashCount, maxNegCash };
}
