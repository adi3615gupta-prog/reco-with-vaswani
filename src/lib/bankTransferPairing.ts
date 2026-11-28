// Pairs money that moved between two of your own bank accounts.
// Strong match only: same reference number (UTR / IMPS / NEFT ref) in both narrations,
// same amount, dates within one day, opposite sides (debit in one account, credit in the other).
// Rows without a reference are never paired automatically.

export interface TransferRow {
  key: string;
  account: string; // Tally bank ledger
  date: string; // YYYY-MM-DD
  dr: number; // money out
  cr: number; // money in
  narration: string;
}

export interface TransferPair {
  out: TransferRow; // left the paying account
  in: TransferRow; // arrived in the receiving account
  amount: number;
  ref: string;
}

// IFSC-like codes (e.g. CNRB0002431) appear in many narrations and are not transaction references
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export function referenceTokens(narration: string): string[] {
  return (narration.toUpperCase().match(/[A-Z0-9]{10,}/g) || []).filter((t) => /\d/.test(t) && !IFSC_RE.test(t));
}

const dayGap = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;

export function findTransferPairs(rows: TransferRow[]): TransferPair[] {
  const outs = rows.filter((r) => r.dr > 0);
  const ins = rows.filter((r) => r.cr > 0);
  const used = new Set<string>();
  const pairs: TransferPair[] = [];

  for (const out of outs) {
    if (used.has(out.key)) continue;
    const outRefs = referenceTokens(out.narration);
    if (outRefs.length === 0) continue;

    const match = ins.find(
      (i) =>
        !used.has(i.key) &&
        i.account !== out.account &&
        Math.abs(i.cr - out.dr) < 0.01 &&
        dayGap(i.date, out.date) <= 1 &&
        referenceTokens(i.narration).some((t) => outRefs.includes(t))
    );
    if (!match) continue;

    const ref = referenceTokens(match.narration).find((t) => outRefs.includes(t)) as string;
    used.add(out.key);
    used.add(match.key);
    pairs.push({ out, in: match, amount: out.dr, ref });
  }
  return pairs;
}
