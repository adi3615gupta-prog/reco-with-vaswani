/**
 * 3.4.3 TDS receivable: books (Tally) vs Form 26AS, party-wise.
 * Books side is read from the FY voucher scan. 26AS side is read from an uploaded 26AS sheet.
 */
import { isUnder } from './partyLedgerScan';
import type { ExpenseVoucherInput } from './expenseAnalysis';

export interface TdsPartyAmount {
  name: string;
  amount: number;
}

/** Party-keyed amounts. Key = normalised party name, so Tally and 26AS names match when spelled alike. */
export type TdsPartyMap = Record<string, TdsPartyAmount>;

export interface TdsReconState {
  books?: { ledgerName: string; total: number; byParty: TdsPartyMap; syncedAt: number };
  as26?: { fileName: string; total: number; byParty: TdsPartyMap; uploadedAt: number };
}

export interface TdsCompareRow {
  key: string;
  party: string;
  books: number;
  as26: number;
  diff: number;
}

const up = (s: string) => String(s || '').trim().toUpperCase();

/** 'M/s. Ravi & Co.' and 'RAVI AND CO' differ only in punctuation; keep letters and digits */
export const tdsPartyKey = (s: string): string => up(s).replace(/\bM\/S\.?\b/g, '').replace(/\bAND\b|&/g, '').replace(/[^A-Z0-9]/g, '');

export const isTdsReceivableLedger = (name: string): boolean => {
  const n = up(name);
  return n.includes('TDS') && /RECEIV|RECOV/.test(n);
};

/** All ledger names, with the ones that look like a TDS receivable first, so the dropdown opens on them */
export const suggestTdsLedgers = (names: string[]): string[] =>
  Array.from(new Set(names.map(n => n.trim()).filter(Boolean)))
    .sort((a, b) => Number(isTdsReceivableLedger(b)) - Number(isTdsReceivableLedger(a)) || a.localeCompare(b));

const addTo = (map: TdsPartyMap, name: string, amount: number) => {
  const key = tdsPartyKey(name) || '(UNALLOCATED)';
  const row = map[key] || { name: name || '(Unallocated)', amount: 0 };
  row.amount += amount;
  map[key] = row;
};

/**
 * Books TDS receivable for the FY, from the one ledger the user picked. Each voucher's net debit on that ledger
 * is assigned to the party on the other side (largest non-bank entry). Vouchers with no party go to "(Unallocated)".
 */
export function buildTdsBooks(
  vouchers: ExpenseVoucherInput[],
  ledgerName: string,
  ledgerParentMap: Map<string, string>,
  groupParentMap: Map<string, string>,
  syncedAt = Date.now()
): NonNullable<TdsReconState['books']> {
  const isTds = (name: string) => up(name) === up(ledgerName);
  const cashBank = new Set<string>();
  ledgerParentMap.forEach((parent, name) => {
    if (isUnder(parent, 'BANK ACCOUNTS', groupParentMap) || isUnder(parent, 'CASH-IN-HAND', groupParentMap)) cashBank.add(up(name));
  });

  const byParty: TdsPartyMap = {};
  let total = 0;
  vouchers.forEach(v => {
    const tdsEntries = v.entries.filter(e => isTds(e.ledgerName));
    if (tdsEntries.length === 0) return;
    const net = tdsEntries.reduce((s, e) => s + (e.isDebit ? 1 : -1) * Math.abs(Number(e.amount) || 0), 0);
    if (net === 0) return;
    total += net;

    // Party is on the opposite side of the TDS entry: credit for a receipt, debit for a reversal
    const partySide = net <= 0;
    const others = v.entries.filter(e => !isTds(e.ledgerName) && !cashBank.has(up(e.ledgerName)));
    // Prefer the opposite side; if the sign in the scan does not match that, fall back to any other party entry
    const opposite = others.filter(e => e.isDebit === partySide);
    const party = (opposite.length > 0 ? opposite : others)
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0];
    addTo(byParty, party?.ledgerName.trim() || '', net);
  });

  return { ledgerName, total, byParty, syncedAt };
}

const norm = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
const NAME_HDR = /NAME/i;
const TAX_HDR = /TAX.*DEDUCT|TDS.*DEDUCT/i;
const TDS_HDR = /\bTDS\b|\bTAX\b/i;

/**
 * Reads deductor-wise TDS from a 26AS sheet (rows as arrays). Finds the header row by its column names,
 * so title lines above the table are skipped. Sums the tax-deducted column per deductor name.
 */
export function parse26AS(rows: unknown[][]): { total: number; byParty: TdsPartyMap } {
  let nameCol = -1;
  let taxCol = -1;
  let headerRow = -1;
  for (let r = 0; r < Math.min(rows.length, 60) && headerRow < 0; r++) {
    const cells = (rows[r] || []).map(c => norm(c));
    const n = cells.findIndex(c => NAME_HDR.test(c));
    const t = cells.findIndex(c => TAX_HDR.test(c));
    const fallbackTax = cells.findIndex(c => TDS_HDR.test(c));
    if (n >= 0 && (t >= 0 || fallbackTax >= 0)) {
      nameCol = n;
      taxCol = t >= 0 ? t : fallbackTax;
      headerRow = r;
    }
  }
  if (headerRow < 0) throw new Error('No Name and Tax Deducted columns found in this 26AS sheet');

  const byParty: TdsPartyMap = {};
  let total = 0;
  for (let r = headerRow + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const name = norm(row[nameCol]);
    if (!name || /TOTAL/i.test(name)) continue;
    const amount = Number(String(row[taxCol] ?? '').replace(/[,\s₹]/g, ''));
    if (!Number.isFinite(amount) || amount === 0) continue;
    total += amount;
    addTo(byParty, name, amount);
  }
  return { total, byParty };
}

/** One row per party from either side. Diff = books minus 26AS; a positive diff means books show more TDS than 26AS. */
export function compareTds(books: TdsPartyMap, as26: TdsPartyMap): TdsCompareRow[] {
  const keys = new Set([...Object.keys(books), ...Object.keys(as26)]);
  return Array.from(keys)
    .map(key => {
      const b = books[key]?.amount ?? 0;
      const a = as26[key]?.amount ?? 0;
      return { key, party: books[key]?.name || as26[key]?.name || key, books: b, as26: a, diff: b - a };
    })
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff) || x.party.localeCompare(y.party));
}
