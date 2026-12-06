import { cleanInvoiceNumber, normalizePartyName, parseDate, type InvoiceRecord } from './reconciliation';

export interface DuplicateRemoval {
  /** The row that was dropped. */
  rec: InvoiceRecord;
  /** sourceLabel of the kept row ("Purchase Register" | "Journal"). */
  keptFrom: string;
  keptInvoiceNo: string;
  reason: 'Same bill in Journal and Register' | 'Same bill repeated in Register';
}

const pad = (n: number) => String(n).padStart(2, '0');

function dayKey(rec: InvoiceRecord): string {
  const d = parseDate(rec.invoiceDate);
  if (d) return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return String(rec.invoiceDate ?? '').trim();
}

/** Same bill = same party, invoice number, day and total tax. Blank invoice numbers never match. */
function billKey(rec: InvoiceRecord): string | null {
  const inv = cleanInvoiceNumber(rec.invoiceNo ?? '');
  if (!inv) return null;
  const party = rec.gstin ? rec.gstin.toUpperCase() : normalizePartyName(rec.supplierName);
  const tax = Math.round(((rec.igst ?? 0) + (rec.cgst ?? 0) + (rec.sgst ?? 0)) * 100) / 100;
  return [party, inv, dayKey(rec), tax.toFixed(2)].join('|');
}

/**
 * Drops books rows that repeat a bill already seen earlier in the input.
 * Input order decides which copy is kept: the Purchase Register is passed before journals,
 * so the register copy survives.
 */
export function removeDuplicateBookRows(rows: InvoiceRecord[]): { kept: InvoiceRecord[]; removed: DuplicateRemoval[] } {
  const firstByKey = new Map<string, InvoiceRecord>();
  const kept: InvoiceRecord[] = [];
  const removed: DuplicateRemoval[] = [];

  for (const rec of rows) {
    const key = billKey(rec);
    if (key === null) {
      kept.push(rec);
      continue;
    }
    const first = firstByKey.get(key);
    if (!first) {
      firstByKey.set(key, rec);
      kept.push(rec);
      continue;
    }
    const crossSource = (first.sourceLabel ?? '') !== (rec.sourceLabel ?? '');
    removed.push({
      rec,
      keptFrom: first.sourceLabel ?? '',
      keptInvoiceNo: first.invoiceNo,
      reason: crossSource ? 'Same bill in Journal and Register' : 'Same bill repeated in Register',
    });
  }

  return { kept, removed };
}

/** Pipeline helper: register rows first, then journal rows, so the register copy wins. */
export function buildBooksRows(
  prRecs: InvoiceRecord[],
  journalRecs: InvoiceRecord[]
): { rows: InvoiceRecord[]; removed: DuplicateRemoval[] } {
  const { kept, removed } = removeDuplicateBookRows([...prRecs, ...journalRecs]);
  return { rows: kept, removed };
}
