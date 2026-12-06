import Fuse from 'fuse.js';

/**
 * Options for the reconcile() engine.
 * All fields are optional — sensible defaults are used if omitted.
 */
export interface ReconciliationOptions {
  mode?: 'input' | 'output';
  /** Invoice-level GST value tolerance in ₹ (default: 2) */
  tolerance?: number;
  /** Party net-balance tolerance in ₹ (default: 5) */
  partyTolerance?: number;
  /** UI alias for tolerance */
  dateTolerance?: number;
  /** UI alias for partyTolerance */
  toleranceDays?: number;
  /** TaxPower Setting: Include prior FY invoices in matching vs exclude to separate bucket (default: false) */
  considerPreviousYearInvoices?: boolean;
  /** TaxPower Setting: Filter mode - document date vs filing period */
  filterType?: 'documentDate' | 'documentPeriod';
  /** TaxPower Setting: Detect next period timing differences (default: false) */
  considerInvoicesNextPeriod?: boolean;
  /** Max days between books and 2B dates for a value + date match (default: 15). */
  dateWindowDays?: number;
  /** Allow the value + date match tier (default: true). Off = exact, core and partial tiers only. */
  valueDateFallback?: boolean;
  /** TaxPower Setting: when false, rows marked Ineligible / ITC not available are excluded. Default true keeps them. */
  considerITCNotAvailable?: boolean;
  /** TaxPower Setting: Matching mode strictly exact vs multi-pass waterfall */
  documentNoMatchType?: 'exact' | 'fuzzy' | 'coreSerial';
  /** TaxPower Setting: Include RCM records (default: true) */
  considerRCMInvoices?: boolean;
  /** Called during processing with (stage, percent 0-100) */
  onProgress?: (stage: string, percent: number) => void;
}

export interface InvoiceRecord {
  supplierName: string;
  gstin: string;
  invoiceNo: string;
  invoiceDate: string;
  igst: number;
  cgst: number;
  sgst: number;
  source: 'PR' | '2B';
  sourceLabel?: string;
  cleanedInvoice?: string;
  coreInvoice?: string;
  normalizedDate?: Date;
  financialYear?: string;
  // Optional compliance fields (for audit columns only)
  taxableValue?: number;
  invoiceValue?: number;
  filingStatus?: string;
  filingDate?: string;
}

export type MatchStatus =
  | 'Perfect Match'
  | 'Matched (Diff Date)'
  | 'Value Mismatch'
  | 'Not in 2B'
  | 'Unmatched Vendor'
  | 'Not in Books'
  | 'Tax Type Error'
  | 'Prior FY (Excluded)'
  | 'Timing Difference (Next Period)'
  // Legacy / sub-case statuses (kept for compatibility with existing UI tabs):
  | 'Matched'
  | 'Matched (Rounded)'
  | 'Mismatch'
  | 'Missing in 2B'
  | 'Missing in PR'
  | 'Possible Match'
  | 'Name Matched (No GSTIN)'
  | 'Wrong GSTIN'
  | 'Name Mismatch'
  | 'Debit Note (Books)'
  | 'Debit Note (Portal)'
  | 'Reconciled (Exact Match)'
  | 'Reconciled (Rounding Diff)'
  | 'Reconciled (Consolidated Batch)'
  | 'Reconciled (Value Match - DN)'
  | 'Reconciled (Exempt / Zero Tax)'
  | 'Matched - Value Missing in Books'
  | 'Partially Matched (Value Diff)'
  | 'In GSTR-2B Only (Not in Books)'
  | 'In Books Only (Not in GSTR-2B)'
  | 'In Books Only (Zero-Value Seed Entry)'
  | 'Reconciled (Exempt Seed Match)'
  | 'In 2B Credit Notes Only (Not in Books)'
  | 'In 2B Supplier Debit Notes (ITC Claimable)'
  | 'In Books Only - Taxable (Not in 2B)'
  | 'In Books Only - Nil-Rated Seed (Exempt)'
  | 'Review Needed'
  | 'Duplicate Removed';

export interface ReconciliationResult {
  prRecord?: InvoiceRecord;
  twoBRecord?: InvoiceRecord;
  status: MatchStatus;
  gstDiff?: number;
  cgstDiff?: number;
  sgstDiff?: number;
  igstDiff?: number;
  taxableDiff?: number;
  remark?: string;
  matchMethod?: 'GSTIN' | 'PAN' | 'Name (Exact)' | 'Name (Fuzzy)';
}

export interface GstinIssue {
  id: string;
  supplierName: string;
  source: 'PR' | '2B';
  originalGstin: string;
  currentGstin: string;
  suggestedGstin?: string;
  suggestedName?: string;
  issueType: string;
  relatedParties?: string[];
}

export interface ReconciliationSummary {
  total: number;
  perfectMatch: number;
  valueMismatch: number;
  invoiceMissing: number;
  unmatchedVendor: number;
  missingInPR: number;
  taxTypeError: number;
  priorFyExcluded: number;
  /** Name-only vendor matches that need a human look. */
  reviewNeeded: number;
  /** Set by the caller from the duplicate-removal step; reconcile() itself never emits it. */
  duplicateRemoved: number;
  // Back-compat aliases used by existing UI:
  matched: number;
  matchedRounded: number;
  mismatch: number;
  missingIn2B: number;
  possibleMatch: number;
  nameMatched: number;
  wrongGstin: number;
  nameMismatch: number;
}

export function extractCoreInvoiceNumber(inv: string): string {
  if (!inv) return '';
  let s = String(inv).toUpperCase().trim();
  
  // 1. Remove financial year tokens (e.g. 2024-25, 2024-2025, 24-25, FY24-25) where y2 - y1 = 1
  s = s.replace(/(?:FY\s*)?20(\d{2})[-/\\]+(?:20)?(\d{2})/gi, (match, y1, y2) => {
    const diff = (parseInt(y2, 10) - parseInt(y1, 10) + 100) % 100;
    return diff === 1 ? '' : match;
  });
  s = s.replace(/(?:FY\s*)?(\d{2})[-/\\]+(\d{2})/gi, (match, y1, y2) => {
    const diff = (parseInt(y2, 10) - parseInt(y1, 10) + 100) % 100;
    return diff === 1 ? '' : match;
  });
  
  // 2. Remove standalone 4-digit years (e.g. 2024, 2025)
  s = s.replace(/(?:^|[^0-9])(?:20\d{2}|19\d{2})(?=[^0-9]|$)/g, '');
  
  // 3. Extract numeric sequences and strip leading zeros
  const digitMatches = s.match(/\d+/g);
  if (digitMatches && digitMatches.length > 0) {
    const lastSeq = digitMatches[digitMatches.length - 1];
    const stripped = lastSeq.replace(/^0+/, '');
    if (stripped) return stripped;
  }
  
  // 4. Fallback to cleaned alphanumeric string stripped of leading zeros
  return s.replace(/[^A-Z0-9]/g, '').replace(/^0+/, '');
}

export function cleanInvoiceNumber(inv: string): string {
  if (!inv) return '';
  let cleaned = String(inv).toUpperCase();
  
  // 1. Normalize financial years: 2025-26, 25-26, 2025-2026 -> 2526
  cleaned = cleaned.replace(/(?:20)?(\d{2})[\/\-\\]+(?:20)?(\d{2})(?!\d)/g, '$1$2');
  
  // 2. Strip leading zeros from any numeric sequence (e.g. INV/0045 -> INV/45, INV0045 -> INV45)
  cleaned = cleaned.replace(/(^|[^\d])0+(?=\d)/g, '$1');
  
  // 3. Remove all non-alphanumeric characters
  return cleaned.replace(/[^A-Z0-9]/g, '');
}

export function normalizeGstin(gstin: string): string {
  // Strip whitespace, zero-width and hidden chars, uppercase.
  const s = (gstin || '')
    .replace(/[\s\u200B-\u200D\uFEFF]/g, '')
    .toUpperCase();
  // Pad 14-char state 01-09 GSTINs missing leading zero: 1 digit + 5 letters + 4 digits + 1 letter + 1 char + Z + 1 char
  if (/^[1-9][A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(s)) {
    return '0' + s;
  }
  return s;
}

export function parseDate(dateStr: string | number | null | undefined): Date | null {
  if (dateStr === null || dateStr === undefined || dateStr === '') return null;
  // Handle Excel numeric serial dates (e.g. 45000 is ~2023)
  if (typeof dateStr === 'number' || (!isNaN(Number(dateStr)) && Number(dateStr) > 25000 && Number(dateStr) < 75000)) {
    const num = Number(dateStr);
    return new Date(Math.round((num - 25569) * 86400 * 1000));
  }

  const s = String(dateStr).trim();

  // Evaluate 4-digit YYYY-MM-DD or YYYY/MM/DD before 2-digit patterns
  const ymd = s.match(/^(\d{4})[\s\-\/\.]+(\d{1,2})[\s\-\/\.]+(\d{1,2})(?:[\sT].*)?$/);
  if (ymd) return new Date(+ymd[1], +ymd[2] - 1, +ymd[3]);

  const dmy = s.match(/^(\d{1,2})[\s\-\/\.]+(\d{1,2})[\s\-\/\.]+(\d{2,4})(?:[\sT].*)?$/);
  if (dmy) {
    let yy = +dmy[3];
    if (yy < 100) yy += 2000;
    const n1 = +dmy[1];
    const n2 = +dmy[2];
    if (n2 > 12 && n1 <= 12) {
      return new Date(yy, n1 - 1, n2);
    }
    // Default strictly Indian GST DD/MM/YYYY: n1 = Day, n2 = Month
    return new Date(yy, n2 - 1, n1);
  }

  const dmyText = s.match(/^(\d{1,2})[\s\-\/\.\s]+([A-Za-z]{3,9})[\s\-\/\.\s]+(\d{2,4})(?:[\sT].*)?$/);
  if (dmyText) {
    const dd = +dmyText[1];
    const monthStr = dmyText[2].toLowerCase().slice(0, 3);
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const mm = months.indexOf(monthStr);
    if (mm !== -1) {
      let yy = +dmyText[3]; if (yy < 100) yy += 2000;
      return new Date(yy, mm, dd);
    }
  }

  const mdyText = s.match(/^([A-Za-z]{3,9})[\s\-\/\.\s]+(\d{1,2})[\s\-\/\.\s]+(\d{2,4})(?:[\sT].*)?$/);
  if (mdyText) {
    const dd = +mdyText[2];
    const monthStr = mdyText[1].toLowerCase().slice(0, 3);
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const mm = months.indexOf(monthStr);
    if (mm !== -1) {
      let yy = +mdyText[3]; if (yy < 100) yy += 2000;
      return new Date(yy, mm, dd);
    }
  }

  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

export function getFinancialYear(date: Date | null): string {
  if (!date) return 'UNKNOWN';
  const year = date.getFullYear();
  const month = date.getMonth();
  if (month >= 3) return `${year}-${year + 1}`;
  return `${year - 1}-${year}`;
}

function parseNum(val: unknown): number {
  if (typeof val === 'number') return val;
  if (!val) return 0;
  const n = parseFloat(String(val).replace(/[₹,\s]/g, ''));
  return isNaN(n) ? 0 : n;
}

function prepareRecord(rec: InvoiceRecord): InvoiceRecord {
  const r = { ...rec };
  r.gstin = normalizeGstin(r.gstin);
  r.cleanedInvoice = cleanInvoiceNumber(r.invoiceNo);
  r.coreInvoice = extractCoreInvoiceNumber(r.invoiceNo);
  r.normalizedDate = parseDate(r.invoiceDate) || undefined;
  r.financialYear = getFinancialYear(r.normalizedDate || null);
  // Preserve 2-decimal paise precision
  r.igst = +(parseNum(r.igst)).toFixed(2);
  r.cgst = +(parseNum(r.cgst)).toFixed(2);
  r.sgst = +(parseNum(r.sgst)).toFixed(2);
  if (r.taxableValue !== undefined) r.taxableValue = +(parseNum(r.taxableValue)).toFixed(2);
  return r;
}

export function normalizePartyName(name: string): string {
  if (!name) return '';
  return name.toUpperCase()
    .replace(/[-\s\(\)]+(CR|DR)\b$/g, '')
    .replace(/\b(M\/S\.?|MS\.?|MR\.?|MRS\.?|SHREE|SHRI)\b/g, '')
    .replace(/\b(PVT|PRIVATE|LTD|LIMITED|LLP|INC|CO|COMPANY|CORP|CORPORATION|ENTERPRISES?|TRADERS?|INDUSTRIES|AGENC(?:Y|IES)|MOTORS?|SERVICES?|BROTHERS|BROS|SONS|ASSOCIATES|AND|&)\b/g, '')
    .replace(/[^A-Z0-9]/g, '')
    .trim();
}

// --- Trigram index helpers for O(T) substring lookup ---

/** Build an inverted trigram index over a unique-vendor list. */
function buildTrigramIndex(vendors: { normName: string; indices: number[] }[]): Map<string, Set<number>> {
  const idx = new Map<string, Set<number>>();
  for (let v = 0; v < vendors.length; v++) {
    const name = vendors[v].normName;
    if (name.length < 3) continue;
    for (let i = 0; i <= name.length - 3; i++) {
      const tg = name.slice(i, i + 3);
      let s = idx.get(tg);
      if (!s) { s = new Set<number>(); idx.set(tg, s); }
      s.add(v);
    }
  }
  return idx;
}

/**
 * Return one group of 2B record indices per vendor whose name has a substring
 * relationship with `query`, using the trigram index for a fast pre-filter.
 * Groups are kept apart so a name match never mixes two vendors' invoices.
 */
function findSubstringCandidates(
  query: string,
  trigramIndex: Map<string, Set<number>>,
  vendors: { normName: string; indices: number[] }[]
): number[][] {
  if (query.length < 5) return [];
  const scores = new Map<number, number>();
  let tgCount = 0;
  for (let i = 0; i <= query.length - 3; i++) {
    const tg = query.slice(i, i + 3);
    tgCount++;
    const vSet = trigramIndex.get(tg);
    if (!vSet) continue;
    for (const vIdx of vSet) scores.set(vIdx, (scores.get(vIdx) || 0) + 1);
  }
  const threshold = Math.max(2, Math.floor(tgCount * 0.5));
  const groups: number[][] = [];
  for (const [vIdx, score] of scores) {
    if (score >= threshold) {
      const v = vendors[vIdx];
      if (v.normName.length >= 5 && (query.includes(v.normName) || v.normName.includes(query))) {
        groups.push(v.indices);
      }
    }
  }
  return groups;
}

/**
 * Pick the one vendor group a name-only match may use. A single name-candidate
 * vendor is used as is. With several, only the vendor that holds the same
 * invoice number is used, and only if it is the only such vendor. Otherwise
 * no candidates are used, so a name fragment never pairs two vendors' invoices.
 */
function pickNameGroup(
  groups: number[][],
  cleanedInvoice: string | undefined,
  twoB: InvoiceRecord[]
): number[] {
  if (groups.length === 0) return [];
  if (groups.length === 1) return groups[0];
  if (!cleanedInvoice) return [];
  const withInvoice = groups.filter(g => g.some(j => twoB[j].cleanedInvoice === cleanedInvoice));
  return withInvoice.length === 1 ? withInvoice[0] : [];
}

// --- Hierarchical reconciliation engine ---

export function reconcile(
  prRecords: InvoiceRecord[],
  twoBRecords: InvoiceRecord[],
  modeOrOptions?: 'input' | 'output' | ReconciliationOptions,
  toleranceArg: number = 2,
  partyToleranceArg: number = 5,
  onProgressArg?: (stage: string, percent: number) => void
): ReconciliationResult[] {
  // --- Resolve overloaded parameters & TaxPower options ---
  let mode: 'input' | 'output' = 'input';
  let tolerance = toleranceArg;
  let partyTolerance = partyToleranceArg;
  let onProgress = onProgressArg;
  let considerPreviousYearInvoices = false;
  let considerITCNotAvailable = true;
  let documentNoMatchType: 'exact' | 'fuzzy' | 'coreSerial' = 'coreSerial';
  let considerInvoicesNextPeriod = false;
  let dateWindowDays = 15;
  let valueDateFallback = true;

  if (typeof modeOrOptions === 'string') {
    mode = modeOrOptions;
  } else if (modeOrOptions && typeof modeOrOptions === 'object') {
    mode = modeOrOptions.mode || 'input';
    tolerance = modeOrOptions.tolerance ?? modeOrOptions.dateTolerance ?? toleranceArg;
    partyTolerance = modeOrOptions.partyTolerance ?? modeOrOptions.toleranceDays ?? partyToleranceArg;
    onProgress = modeOrOptions.onProgress ?? onProgressArg;
    considerPreviousYearInvoices = modeOrOptions.considerPreviousYearInvoices ?? false;
    considerITCNotAvailable = modeOrOptions.considerITCNotAvailable ?? true;
    documentNoMatchType = modeOrOptions.documentNoMatchType ?? 'coreSerial';
    considerInvoicesNextPeriod = modeOrOptions.considerInvoicesNextPeriod ?? false;
    dateWindowDays = modeOrOptions.dateWindowDays ?? 15;
    valueDateFallback = modeOrOptions.valueDateFallback ?? true;
  }

  const totalPR = prRecords.length;
  const PROGRESS_CHUNK = 500; // emit progress every N records
  let lastProgressEmit = 0;
  const emitProgress = (stage: string, percent: number) => {
    onProgress?.(stage, Math.min(99, percent));
  };
  emitProgress('Preparing records…', 5);
  const pr = prRecords.map(prepareRecord);

  // Determine current FY from PR records to identify the active reconciliation period
  let currentFY = 'UNKNOWN';
  let currentStartYear = 0;
  if (pr.length > 0) {
    const fyCounts = new Map<string, number>();
    let maxCount = 0;
    for (const p of pr) {
      if (p.financialYear && p.financialYear !== 'UNKNOWN') {
        const count = (fyCounts.get(p.financialYear) || 0) + 1;
        fyCounts.set(p.financialYear, count);
        if (count > maxCount) {
          maxCount = count;
          currentFY = p.financialYear;
        }
      }
    }
    if (currentFY !== 'UNKNOWN') {
      currentStartYear = parseInt(currentFY.split('-')[0], 10);
    }
  }

  const validTwoB: InvoiceRecord[] = [];
  const priorTwoB: InvoiceRecord[] = [];
  for (const t of twoBRecords) {
    // If user opts to filter out Ineligible/ITC Not Available records (TaxPower GSTR2BConsiderITCNotAvailable)
    if (!considerITCNotAvailable && (t.filingStatus === 'Ineligible' || (t as any).itcAvailable === false || (t as any).itcavl === 'N')) {
      continue;
    }
    const prepared = prepareRecord(t);
    let isPrior = false;
    // Only separate into prior FY if considerPreviousYearInvoices is false
    if (!considerPreviousYearInvoices && currentStartYear > 0 && prepared.financialYear && prepared.financialYear !== 'UNKNOWN') {
      const tStartYear = parseInt(prepared.financialYear.split('-')[0], 10);
      if (tStartYear < currentStartYear) {
        isPrior = true;
      }
    }
    if (isPrior) priorTwoB.push(prepared);
    else validTwoB.push(prepared);
  }
  const twoB = validTwoB;

  // Group 2B records by GSTIN for Step-1 lookup
  const twoBByGstin = new Map<string, number[]>();
  // Group 2B records by Exact Normalized Name for Step-2 lookup
  const twoBByNormName = new Map<string, number[]>();
  // Group 2B records by PAN (Middle 10 chars of GSTIN) for cross-state matching
  const twoBByPan = new Map<string, number[]>();
  // Unique normalized vendor list for trigram and fuzzy indexing
  const uniqueVendorsList: { normName: string; indices: number[] }[] = [];
  
  for (let j = 0; j < twoB.length; j++) {
    const g = twoB[j].gstin;
    if (!g) continue;
    if (!twoBByGstin.has(g)) twoBByGstin.set(g, []);
    twoBByGstin.get(g)!.push(j);
    
    if (g.length >= 14) {
      const pan = g.slice(2, 12);
      if (!twoBByPan.has(pan)) twoBByPan.set(pan, []);
      twoBByPan.get(pan)!.push(j);
    }

    const norm = normalizePartyName(twoB[j].supplierName);
    if (norm) {
      let idxs = twoBByNormName.get(norm);
      if (!idxs) {
        idxs = [];
        twoBByNormName.set(norm, idxs);
        uniqueVendorsList.push({ normName: norm, indices: idxs });
      }
      idxs.push(j);
    }
  }

  // Build trigram inverted index for fast O(T) substring candidate lookup
  const trigramIdx = buildTrigramIndex(uniqueVendorsList);

  // Build Fuse index — only when unique-vendor count is manageable (≤ 3000)
  // to avoid O(N × U) scan on very large datasets
  const USE_FUSE = uniqueVendorsList.length <= 3000;
  const vendorIndex: { name: string; normName: string; indices: number[] }[] = USE_FUSE
    ? uniqueVendorsList.map((v, i) => ({ name: twoB[v.indices[0]]?.supplierName || '', normName: v.normName, indices: v.indices }))
    : [];
  const fuse = USE_FUSE
    ? new Fuse(vendorIndex, { keys: ['normName'], threshold: 0.4, includeScore: true })
    : null;

  const results: ReconciliationResult[] = [];
  const matched2B = new Set<number>();

  type MatchCandidate = {
    pIndex: number;
    pRecord: InvoiceRecord;
    candidateIdxs: number[];
    invoiceMatchIdx?: number;
    matchMethod?: 'GSTIN' | 'PAN' | 'Name (Exact)' | 'Name (Fuzzy)';
    vendorRemark?: string;
  };

  const fuseSearchCache = new Map<string, number[][]>();

  emitProgress('Building match indexes…', 15);

  const pendingPR: MatchCandidate[] = [];

  {
  // Phase A (input order): pick each PR row's vendor candidates. No invoice is matched here.
  type PrepRow = {
    i: number;
    p: InvoiceRecord;
    candidateIdxs: number[];
    matchMethod?: 'GSTIN' | 'PAN' | 'Name (Exact)' | 'Name (Fuzzy)';
    vendorRemark?: string;
    done: boolean;
  };
  const prep: PrepRow[] = [];
  const prResults: (ReconciliationResult | undefined)[] = new Array(pr.length);

  const isOut = mode === 'output';
  const partyType = isOut ? 'Customer' : 'Vendor';
  const govtName = isOut ? 'GSTR-1' : '2B';
  const bookName = isOut ? 'Sales' : 'PR';

  for (let i = 0; i < pr.length; i++) {
    const p = pr[i];

    let candidateIdxs: number[] = [];
    let matchMethod: PrepRow['matchMethod'];
    let vendorRemark: string | undefined;

    const pNorm = normalizePartyName(p.supplierName);
    const pPan = p.gstin && p.gstin.length >= 14 ? p.gstin.slice(2, 12) : null;

    if (p.gstin && twoBByGstin.has(p.gstin)) {
      candidateIdxs = twoBByGstin.get(p.gstin)!;
      matchMethod = 'GSTIN';
    } else if (pPan && twoBByPan.has(pPan)) {
      candidateIdxs = twoBByPan.get(pPan)!;
      matchMethod = 'PAN';
      vendorRemark = `Cross-State / PAN Match. ${bookName} GSTIN: "${p.gstin}" vs ${govtName} GSTIN: "${twoB[candidateIdxs[0]].gstin}"`;
    } else if (pNorm && twoBByNormName.has(pNorm)) {
      candidateIdxs = twoBByNormName.get(pNorm)!;
      matchMethod = 'Name (Exact)';
      vendorRemark = `${partyType} matched by exact name (GSTIN missing/mismatch). ${bookName} GSTIN: "${p.gstin || '—'}"`;
    } else {
      let foundSubstring = false;
      if (pNorm && pNorm.length >= 5) {
        // O(T) trigram-based substring lookup instead of O(U) linear scan
        const substringGroups = findSubstringCandidates(pNorm, trigramIdx, uniqueVendorsList);
        const substringHits = pickNameGroup(substringGroups, p.cleanedInvoice, twoB);
        if (substringHits.length > 0) {
          candidateIdxs = substringHits;
          matchMethod = 'Name (Fuzzy)';
          vendorRemark = `${partyType} matched by name substring fallback (GSTIN missing/mismatch). ${bookName} GSTIN: "${p.gstin || '—'}"`;
          foundSubstring = true;
        }
      }

      if (!foundSubstring && pNorm && pNorm.length >= 4 && USE_FUSE && fuse) {
        let cachedGroups = fuseSearchCache.get(pNorm);
        if (!cachedGroups) {
          const hits = fuse.search(pNorm).filter((h) => (h.score ?? 1) <= 0.25);
          cachedGroups = hits.map((h) => h.item.indices);
          fuseSearchCache.set(pNorm, cachedGroups);
        }
        const cachedCandidates = pickNameGroup(cachedGroups, p.cleanedInvoice, twoB);
        if (cachedCandidates.length > 0) {
          candidateIdxs = cachedCandidates;
          matchMethod = 'Name (Fuzzy)';
          vendorRemark = `${partyType} matched by fuzzy name (GSTIN missing/mismatch). ${bookName} GSTIN: "${p.gstin || '—'}"`;
        }
      }
    }

    prep.push({ i, p, candidateIdxs, matchMethod, vendorRemark, done: false });

    // Emit fine-grained progress during Pass 1
    if (i - lastProgressEmit >= PROGRESS_CHUNK || i === totalPR - 1) {
      lastProgressEmit = i;
      const pct = 15 + Math.round((i / Math.max(totalPR, 1)) * 55);
      emitProgress(`Pass 1: Matching PR record ${i + 1} of ${totalPR}…`, pct);
    }
  }

  // Invoice tests, one per tier. Phase B runs each tier over ALL PR rows before the next tier starts.
  const withRemark = (base: string | undefined, add: string): string | undefined =>
    !add ? base : base ? `${base} | ${add}` : add;

  const partialInvoiceMatch = (p: InvoiceRecord, t: InvoiceRecord): boolean => {
    if (!t.cleanedInvoice) return false;
    const pRaw = (p.invoiceNo || '').trim().toUpperCase();
    const tRaw = (t.invoiceNo || '').trim().toUpperCase();

    const pNum = pRaw.replace(/\D/g, '');
    const tNum = tRaw.replace(/\D/g, '');

    // Exact numeric match (e.g. "0012" vs "12" -> pNum = "12", tNum = "12")
    if (pNum && tNum && pNum === tNum) return true;

    // Bounded string prefix/suffix match for strings with length >= 3 (e.g., "INV-2024-0012" vs "0012")
    // Accept only when the numbers differ by a financial-year token or separators alone (so "INV/100" and
    // "INV/1001" never pair) AND every tax head agrees within tolerance.
    if (pRaw.length >= 3 && tRaw.length >= 3) {
      const [longer, shorter] = pRaw.length >= tRaw.length ? [pRaw, tRaw] : [tRaw, pRaw];
      let leftover: string | null = null;
      if (longer.startsWith(shorter)) leftover = longer.slice(shorter.length);
      else if (longer.endsWith(shorter)) leftover = longer.slice(0, longer.length - shorter.length);
      if (leftover !== null) {
        const leftoverClean = leftover.replace(/(?:FY\s*)?(?:20)?\d{2}\s*[\/\-\\]\s*(?:20)?\d{2}/gi, '').replace(/[\s\/\-\\_.]/g, '');
        const headsMatch =
          Math.abs(p.igst - t.igst) <= tolerance &&
          Math.abs(p.cgst - t.cgst) <= tolerance &&
          Math.abs(p.sgst - t.sgst) <= tolerance;
        if (leftoverClean === '' && headsMatch) return true;
      }
    }
    return false;
  };

  const valueDateMatch = (p: InvoiceRecord, t: InvoiceRecord): boolean => {
    // If BOTH records have explicit non-matching invoice numbers, do NOT pair them
    if (p.cleanedInvoice && t.cleanedInvoice && p.cleanedInvoice !== t.cleanedInvoice) return false;

    const valMatch =
      Math.abs(p.igst - t.igst) <= tolerance &&
      Math.abs(p.cgst - t.cgst) <= tolerance &&
      Math.abs(p.sgst - t.sgst) <= tolerance &&
      (p.igst > 0 || p.cgst > 0 || p.sgst > 0);
    if (!valMatch) return false;

    // The date window applies to blank-invoice and one-sided matches alike. A missing date never matches.
    if (!p.normalizedDate || !t.normalizedDate) return false;
    const diffDays = Math.abs(p.normalizedDate.getTime() - t.normalizedDate.getTime()) / (1000 * 60 * 60 * 24);
    return diffDays <= dateWindowDays;
  };

  const tiers: { remark: string; test: (p: InvoiceRecord, t: InvoiceRecord) => boolean }[] = [
    // 1. Exact cleaned invoice match
    { remark: '', test: (p, t) => !!p.cleanedInvoice && t.cleanedInvoice === p.cleanedInvoice },
    // 2. Core invoice match (skipped if documentNoMatchType === 'exact')
    {
      remark: 'Matched by core invoice number',
      test: (p, t) => documentNoMatchType !== 'exact' && !!p.coreInvoice && t.coreInvoice !== '' && t.coreInvoice === p.coreInvoice,
    },
    // 3. Partial prefix/suffix match
    {
      remark: 'Matched by partial invoice no.',
      test: (p, t) => documentNoMatchType !== 'exact' && !!p.cleanedInvoice && partialInvoiceMatch(p, t),
    },
    // 4. Value + approximate date match
    {
      remark: 'Matched by value and approx date',
      test: (p, t) => documentNoMatchType !== 'exact' && valueDateFallback && valueDateMatch(p, t),
    },
  ];

  // Closest date first within a tier; rows without a date sort last; ties keep input order.
  const dateGapMs = (p: InvoiceRecord, t: InvoiceRecord) =>
    p.normalizedDate && t.normalizedDate
      ? Math.abs(p.normalizedDate.getTime() - t.normalizedDate.getTime())
      : Number.MAX_SAFE_INTEGER;

  for (const tier of tiers) {
    const pairs: { row: PrepRow; j: number; gap: number }[] = [];
    for (const row of prep) {
      if (row.done) continue;
      for (const j of row.candidateIdxs) {
        if (matched2B.has(j)) continue;
        if (tier.test(row.p, twoB[j])) pairs.push({ row, j, gap: dateGapMs(row.p, twoB[j]) });
      }
    }
    pairs.sort((a, b) => (a.gap - b.gap) || (a.row.i - b.row.i) || (a.j - b.j));
    for (const { row, j } of pairs) {
      if (row.done || matched2B.has(j)) continue;
      row.done = true;
      matched2B.add(j);
      prResults[row.i] = processMatchedPair(row.p, twoB[j], row.matchMethod, withRemark(row.vendorRemark, tier.remark));
    }
  }

  // PR-side results, in input order.
  for (const row of prep) {
    const done = prResults[row.i];
    if (done) {
      results.push(done);
      continue;
    }
    const p = row.p;
    const noVendor = row.candidateIdxs.length === 0 || row.candidateIdxs.every((j) => matched2B.has(j));
    results.push(noVendor
      ? {
        prRecord: p,
        status: 'Not in 2B',
        cgstDiff: p.cgst, sgstDiff: p.sgst, igstDiff: p.igst, gstDiff: p.cgst + p.sgst + p.igst,
        taxableDiff: p.taxableValue,
        remark: `${partyType} "${p.supplierName}" not found in ${govtName}`,
      }
      : {
        prRecord: p,
        status: 'Not in 2B',
        remark: row.vendorRemark || `${partyType} found in ${govtName} but invoice "${p.invoiceNo}" not present`,
        matchMethod: row.matchMethod,
        cgstDiff: p.cgst, sgstDiff: p.sgst, igstDiff: p.igst, gstDiff: p.cgst + p.sgst + p.igst,
        taxableDiff: p.taxableValue,
      });
  }
  }

  function processMatchedPair(
    p: InvoiceRecord,
    t: InvoiceRecord,
    matchMethod?: 'GSTIN' | 'PAN' | 'Name (Exact)' | 'Name (Fuzzy)',
    vendorRemark?: string
  ): ReconciliationResult {
    const isOut = mode === 'output';
    const govtName = isOut ? 'GSTR-1' : '2B';
    const bookName = isOut ? 'Sales' : 'PR';

    const cgstDiff = +(p.cgst - t.cgst).toFixed(2);
    const sgstDiff = +(p.sgst - t.sgst).toFixed(2);
    const igstDiff = +(p.igst - t.igst).toFixed(2);
    const gstDiff = +(Math.abs(cgstDiff) + Math.abs(sgstDiff) + Math.abs(igstDiff)).toFixed(2);
    const hasTaxable = typeof p.taxableValue === 'number' && typeof t.taxableValue === 'number';
    const taxableDiff = hasTaxable ? +((p.taxableValue! - t.taxableValue!)).toFixed(2) : undefined;

    const within =
      Math.abs(cgstDiff) <= tolerance &&
      Math.abs(sgstDiff) <= tolerance &&
      Math.abs(igstDiff) <= tolerance;

    let status: MatchStatus = within ? 'Perfect Match' : 'Value Mismatch';

    const pHasIgst = p.igst > tolerance;
    const pHasCgstSgst = (p.cgst > tolerance || p.sgst > tolerance);
    const tHasIgst = t.igst > tolerance;
    const tHasCgstSgst = (t.cgst > tolerance || t.sgst > tolerance);

    let extraRemark = vendorRemark;
    if ((matchMethod === 'PAN' || matchMethod === 'Name (Fuzzy)' || matchMethod === 'Name (Exact)') && p.gstin && t.gstin && p.gstin !== t.gstin) {
      status = 'Wrong GSTIN';
      extraRemark = extraRemark 
        ? `${extraRemark} | Wrong GSTIN — ${bookName}: "${p.gstin}" vs ${govtName}: "${t.gstin}"`
        : `Wrong GSTIN — ${bookName}: "${p.gstin}" vs ${govtName}: "${t.gstin}"`;
    }

    if ((pHasIgst && tHasCgstSgst) || (pHasCgstSgst && tHasIgst)) {
      status = 'Tax Type Error';
      const pHead = pHasIgst ? 'IGST' : 'CGST/SGST';
      const tHead = tHasIgst ? 'IGST' : 'CGST/SGST';
      extraRemark = extraRemark ? `${extraRemark} | Tax Head Mismatch (${bookName}: ${pHead} vs ${govtName}: ${tHead})` : `Tax Head Mismatch (${bookName}: ${pHead} vs ${govtName}: ${tHead})`;
    } else if ((pHasIgst && pHasCgstSgst) || (tHasIgst && tHasCgstSgst)) {
      status = 'Tax Type Error';
      extraRemark = extraRemark ? `${extraRemark} | Dual Tax Type Error (IGST & CGST/SGST both present)` : `Dual Tax Type Error (IGST & CGST/SGST both present)`;
    }

    // Name-only vendor match with a blank books GSTIN: a person must check it before the ITC is relied on.
    const nameOnly = (matchMethod === 'Name (Exact)' || matchMethod === 'Name (Fuzzy)') && !p.gstin;
    if (nameOnly && status !== 'Tax Type Error') {
      status = 'Review Needed';
      extraRemark = `Name-only match: books GSTIN blank.${extraRemark ? ` ${extraRemark}` : ''}`;
    }

    if (status === 'Perfect Match') {
      const pDate = p.normalizedDate ? p.normalizedDate.getTime() : null;
      const tDate = t.normalizedDate ? t.normalizedDate.getTime() : null;
      if (pDate !== null && tDate !== null && pDate !== tDate) {
        status = 'Matched (Diff Date)';
      }
    }

    if (within && taxableDiff !== undefined && Math.abs(taxableDiff) > tolerance) {
      extraRemark = extraRemark ? `${extraRemark} | Taxable Value differs by ₹${taxableDiff}` : `Taxable Value differs by ₹${taxableDiff}`;
    }

    return {
      prRecord: p,
      twoBRecord: t,
      status,
      gstDiff,
      cgstDiff,
      sgstDiff,
      igstDiff,
      taxableDiff,
      remark: extraRemark,
      matchMethod,
    };
  }

  // 2B records with no PR counterpart — build descriptive remark mirroring "Not in 2B" style
  // Build reverse-lookup indexes for PR records
  const prGstinSet = new Set<string>();
  const prNormNameSet = new Set<string>();
  for (const p of pr) {
    if (p.gstin) prGstinSet.add(p.gstin);
    const pn = normalizePartyName(p.supplierName);
    if (pn) prNormNameSet.add(pn);
  }

  const isOut = mode === 'output';
  const partyTypeRev = isOut ? 'Customer' : 'Vendor';
  const bookNameRev = isOut ? 'Sales' : 'Books';

  for (let j = 0; j < twoB.length; j++) {
    if (!matched2B.has(j)) {
      const t = twoB[j];
      let notInBooksRemark = '';
      const tNorm = normalizePartyName(t.supplierName);
      if (t.gstin && prGstinSet.has(t.gstin)) {
        notInBooksRemark = `${partyTypeRev} found in ${bookNameRev} but invoice "${t.invoiceNo}" not present`;
      } else if (tNorm && prNormNameSet.has(tNorm)) {
        notInBooksRemark = `${partyTypeRev} matched by exact name (GSTIN missing/mismatch). Invoice "${t.invoiceNo}" not in ${bookNameRev}`;
      } else {
        notInBooksRemark = `${partyTypeRev} not found in ${bookNameRev}. Invoice "${t.invoiceNo}"`;
      }

      results.push({
        twoBRecord: t,
        status: 'Not in Books',
        remark: notInBooksRemark,
        cgstDiff: -t.cgst, sgstDiff: -t.sgst, igstDiff: -t.igst, gstDiff: -(t.cgst + t.sgst + t.igst),
        taxableDiff: t.taxableValue !== undefined ? -t.taxableValue : undefined,
      });
    }
  }

  for (const t of priorTwoB) {
    results.push({
      twoBRecord: t,
      status: 'Prior FY (Excluded)',
      remark: `Excluded: Invoice belongs to previous FY (${t.financialYear})`,
      cgstDiff: 0, sgstDiff: 0, igstDiff: 0, gstDiff: 0,
      taxableDiff: 0,
    });
  }

  // ---- Post-process: party net balance check (adds a remark only; statuses are not changed) ----
  const gstinToName = new Map<string, string>();
  const panToName = new Map<string, string>();
  
  for (const r of results) {
    if (r.status === 'Prior FY (Excluded)') continue;
    const pr = r.prRecord;
    const tb = r.twoBRecord;
    const name = pr?.supplierName || tb?.supplierName || '';
    const normName = normalizePartyName(name);
    if (!normName) continue;
    
    const gstin = pr?.gstin || tb?.gstin || '';
    if (gstin) {
      gstinToName.set(gstin, normName);
      if (gstin.length >= 12) {
        panToName.set(gstin.slice(2, 12), normName);
      }
    }
  }

  const partyMap = new Map<string, { records: ReconciliationResult[]; prIgst: number; prCgst: number; prSgst: number; tbIgst: number; tbCgst: number; tbSgst: number; }>();
  let unknownIndex = 0;

  for (const r of results) {
    if (r.status === 'Prior FY (Excluded)') continue;
    const pr = r.prRecord;
    const tb = r.twoBRecord;
    const name = pr?.supplierName || tb?.supplierName || '';
    const normName = normalizePartyName(name);
    const gstin = pr?.gstin || tb?.gstin || '';
    
    let key = '';
    if (gstin) {
      key = gstin;
    } else if (normName) {
      key = `NAME::${normName}`;
    } else {
      key = `UNKNOWN::${++unknownIndex}`;
    }

    let pAgg = partyMap.get(key);
    if (!pAgg) {
      pAgg = { records: [], prIgst: 0, prCgst: 0, prSgst: 0, tbIgst: 0, tbCgst: 0, tbSgst: 0 };
      partyMap.set(key, pAgg);
    }
    pAgg.records.push(r);
    if (pr) { pAgg.prIgst += pr.igst; pAgg.prCgst += pr.cgst; pAgg.prSgst += pr.sgst; }
    if (tb) { pAgg.tbIgst += tb.igst; pAgg.tbCgst += tb.cgst; pAgg.tbSgst += tb.sgst; }
  }

  for (const pAgg of partyMap.values()) {
    const igstDiff = Math.abs(pAgg.prIgst - pAgg.tbIgst);
    const cgstDiff = Math.abs(pAgg.prCgst - pAgg.tbCgst);
    const sgstDiff = Math.abs(pAgg.prSgst - pAgg.tbSgst);

    if (igstDiff <= partyTolerance && cgstDiff <= partyTolerance && sgstDiff <= partyTolerance) {
      for (const r of pAgg.records) {
        if (r.status === 'Not in 2B' || r.status === 'Not in Books' || r.status === 'Missing in PR' || r.status === 'Unmatched Vendor' || r.status === 'Value Mismatch') {
          // Note: Instead of artificially marking mismatched invoices as "Perfect Match",
          // we only append a remark, preserving the actual invoice discrepancy for the UI.
          const nilNote = 'Party net nil but invoice-level gaps are still open';
          r.remark = r.remark ? `${r.remark} | ${nilNote}` : nilNote;
        }
      }
    }
  }

  return results;
}

export function getSummary(results: ReconciliationResult[]): ReconciliationSummary {
  const count = (s: MatchStatus) => results.filter((r) => r.status === s).length;
  const perfectMatch = count('Perfect Match') + count('Matched (Diff Date)');
  const valueMismatch = count('Value Mismatch');
  const invoiceMissing = count('Not in 2B');
  const unmatchedVendor = count('Unmatched Vendor');
  const missingInPR = count('Not in Books') + count('Missing in PR');
  const priorFyExcluded = count('Prior FY (Excluded)');
  const reviewNeeded = count('Review Needed');
  const duplicateRemoved = count('Duplicate Removed');

  return {
    total: results.length,
    perfectMatch,
    valueMismatch: results.filter((r) => r.status === 'Value Mismatch').length,
    invoiceMissing: results.filter((r) => r.status === 'Not in 2B').length,
    unmatchedVendor: results.filter((r) => r.status === 'Unmatched Vendor').length,
    missingInPR: results.filter((r) => r.status === 'Missing in PR' || r.status === 'Not in Books').length,
    taxTypeError: results.filter((r) => r.status === 'Tax Type Error').length,
    priorFyExcluded,
    // Back-compat aliases for existing UI tabs / cards
    matched: perfectMatch,
    // Always 0: the engine has no rounding tier. Kept for older UI tabs.
    matchedRounded: 0,
    mismatch: valueMismatch,
    missingIn2B: invoiceMissing + unmatchedVendor,
    possibleMatch: 0,
    nameMatched: results.filter((r) => r.matchMethod === 'Name (Fuzzy)' || r.matchMethod === 'Name (Exact)').length,
    wrongGstin: results.filter((r) => r.remark?.startsWith('Wrong GSTIN')).length,
    nameMismatch: 0,
    reviewNeeded,
    duplicateRemoved,
  };
}

export function detectGstinIssues(results: ReconciliationResult[]): { suggested: GstinIssue[]; conflicts: GstinIssue[] } {
  const suggested: GstinIssue[] = [];
  const conflicts: GstinIssue[] = [];
  const seenSugg = new Set<string>();

  // 1. Group records by normalized party name to catch missing/wrong GSTINs across unmatched invoices
  const partyRecords = new Map<string, { prGstins: Set<string>; tbGstins: Set<string>; prNames: Set<string>; tbNames: Set<string>; }>();
  for (const r of results) {
    if (r.status === 'Prior FY (Excluded)') continue;
    const pr = r.prRecord;
    const tb = r.twoBRecord;
    const prName = pr?.supplierName || '';
    const tbName = tb?.supplierName || '';
    const name = prName || tbName;
    if (!name) continue;
    const norm = normalizePartyName(name);
    if (!partyRecords.has(norm)) {
      partyRecords.set(norm, { prGstins: new Set(), tbGstins: new Set(), prNames: new Set(), tbNames: new Set() });
    }
    const grp = partyRecords.get(norm)!;
    if (pr) {
      if (pr.gstin) grp.prGstins.add(pr.gstin);
      if (prName) grp.prNames.add(prName);
    }
    if (tb) {
      if (tb.gstin) grp.tbGstins.add(tb.gstin);
      if (tbName) grp.tbNames.add(tbName);
    }
  }

  for (const [norm, grp] of partyRecords.entries()) {
    const partyNameBooks = [...grp.prNames][0] || [...grp.tbNames][0] || '';
    const partyNameGovt = [...grp.tbNames][0] || [...grp.prNames][0] || '';

    if (grp.tbGstins.size > 0) {
      // If there are no GSTINs in books, it's missing
      if (grp.prGstins.size === 0) {
        for (const gstin2B of grp.tbGstins) {
          const key = `${partyNameBooks}::${gstin2B}`;
          if (!seenSugg.has(key)) {
            seenSugg.add(key);
            suggested.push({
              id: key,
              supplierName: partyNameBooks,
              source: 'PR',
              originalGstin: '',
              currentGstin: '',
              suggestedGstin: gstin2B,
              suggestedName: partyNameGovt,
              issueType: 'Missing GSTIN',
            });
          }
        }
      } else {
        // A GSTIN in Books is only wrong if it is NOT present in the GSTR-2B GSTINs for this party
        for (const gstinPR of grp.prGstins) {
          if (!grp.tbGstins.has(gstinPR)) {
            // Find the best GSTR-2B GSTIN to suggest: preferably one with the same PAN
            const panPR = gstinPR.length >= 12 ? gstinPR.slice(2, 12) : '';
            let bestGstin = [...grp.tbGstins][0];
            if (panPR) {
              const matchingPan = [...grp.tbGstins].find((g) => g.length >= 12 && g.slice(2, 12) === panPR);
              if (matchingPan) {
                bestGstin = matchingPan;
              }
            }

            const key = `${partyNameBooks}::${bestGstin}::from::${gstinPR}`;
            if (!seenSugg.has(key)) {
              seenSugg.add(key);
              suggested.push({
                id: key,
                supplierName: partyNameBooks,
                source: 'PR',
                originalGstin: gstinPR,
                currentGstin: gstinPR,
                suggestedGstin: bestGstin,
                suggestedName: partyNameGovt,
                issueType: 'Wrong GSTIN',
              });
            }
          }
        }
      }
    }
  }

  // Conflicts: Same GSTIN mapped to multiple party names
  const gstinMap = new Map<string, { prNames: Set<string>; tbNames: Set<string>; }>();
  for (const r of results) {
    if (r.status === 'Prior FY (Excluded)') continue;
    const pr = r.prRecord;
    const tb = r.twoBRecord;
    const gstinPR = pr?.gstin || '';
    const gstin2B = tb?.gstin || '';
    const prName = pr?.supplierName || '';
    const tbName = tb?.supplierName || '';

    const addTo = (gst: string, src: 'pr' | 'tb', name: string) => {
      if (!gst) return;
      if (!gstinMap.has(gst)) gstinMap.set(gst, { prNames: new Set(), tbNames: new Set() });
      if (name) gstinMap.get(gst)![`${src}Names`].add(name);
    };

    addTo(gstinPR, 'pr', prName);
    addTo(gstin2B, 'tb', tbName);
  }

  const setsEqual = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every(x => b.has(x));

  for (const [gstin, info] of gstinMap.entries()) {
    const prCount = info.prNames.size;
    // Strictly define duplicate: Same GSTIN under multiple parties in books
    const needsReview = prCount > 1;
    
    if (needsReview) {
      conflicts.push({
        id: `conflict::${gstin}`,
        supplierName: [...info.prNames].join(' | '),
        source: 'PR',
        originalGstin: gstin,
        currentGstin: gstin,
        issueType: 'Duplicate GSTIN',
        relatedParties: [...info.prNames],
      });
    }
  }

  return { suggested, conflicts };
}
