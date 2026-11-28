import { normalizePartyName, type ReconciliationResult } from './reconciliation';
import type { PartySummary } from './partyWise';

export type DuplicateMatchSource = 'LOCAL_PAN' | 'LOCAL_FUZZY' | 'GEMINI_AI' | 'HYBRID';

export interface DuplicatePartyGroup {
  id: string;
  parties: PartySummary[];
  suggestedPrimaryKey: string;
  confidence: number; // 55 - 99
  matchSource: DuplicateMatchSource;
  reason: string;
  hasDifferentPans: boolean;
  hasSamePanDifferentState: boolean;
  defaultChecked: boolean;
}

export interface AiDuplicateSuggestion {
  keys: string[];
  primaryKey?: string;
  confidence: number;
  reason: string;
}

export interface ApprovedDuplicateMerge {
  primaryParty: PartySummary;
  sourceParties: PartySummary[];
}

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const DISMISSED_STORAGE_KEY = 'vaswani_reco_dismissed_dup_parties';
let dismissedCache: Record<string, { pairKey: string; nameA: string; nameB: string; createdAt: string }> | null = null;

export function extractValidGstins(gstinRaw?: string): string[] {
  if (!gstinRaw) return [];
  const parts = String(gstinRaw)
    .toUpperCase()
    .split(/[\/,\s|]+/)
    .map((s) => s.trim())
    .filter((s) => GSTIN_REGEX.test(s));
  return Array.from(new Set(parts));
}

export function extractPans(gstinRaw?: string): string[] {
  return Array.from(new Set(extractValidGstins(gstinRaw).map((g) => g.slice(2, 12))));
}

export function getDisplayPartyName(p: PartySummary): string {
  return (p.partyName || p.partyNamePR || p.partyName2B || p.key || '').trim();
}

export function getPartySideCounts(p: PartySummary): { prCount: number; tbCount: number } {
  let prCount = 0;
  let tbCount = 0;
  for (const inv of p.invoices) {
    if (inv.rawResult?.prRecord || inv.invoiceNoPR || inv.taxablePR || inv.igstPR || inv.cgstPR || inv.sgstPR) {
      prCount++;
    }
    if (inv.rawResult?.twoBRecord || inv.invoiceNo2B || inv.taxable2B || inv.igst2B || inv.cgst2B || inv.sgst2B) {
      tbCount++;
    }
  }
  return { prCount, tbCount };
}

function canonicalPartyToken(p: PartySummary): string {
  const gstins = extractValidGstins(p.gstin);
  if (gstins.length > 0) return gstins[0];
  const norm = normalizePartyName(getDisplayPartyName(p));
  return norm ? `NAME::${norm}` : p.key;
}

function makePairKey(a: PartySummary, b: PartySummary): string {
  const ta = canonicalPartyToken(a);
  const tb = canonicalPartyToken(b);
  return ta <= tb ? `${ta}__${tb}` : `${tb}__${ta}`;
}

function loadDismissedStore(): Record<string, { pairKey: string; nameA: string; nameB: string; createdAt: string }> {
  if (dismissedCache !== null) return dismissedCache;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(DISMISSED_STORAGE_KEY);
      dismissedCache = raw ? JSON.parse(raw) : {};
      return dismissedCache!;
    } catch {
      // ignore storage errors
    }
  }
  dismissedCache = {};
  return dismissedCache;
}

function persistDismissedStore(
  store: Record<string, { pairKey: string; nameA: string; nameB: string; createdAt: string }>
): void {
  dismissedCache = store;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(store));
    } catch {
      // ignore storage errors
    }
  }
}

export function isPartyPairDismissed(a: PartySummary, b: PartySummary): boolean {
  const store = loadDismissedStore();
  return Boolean(store[makePairKey(a, b)]);
}

export function saveDismissedPartyGroup(groupParties: PartySummary[]): void {
  if (groupParties.length < 2) return;
  const store = { ...loadDismissedStore() };
  const now = new Date().toISOString();
  for (let i = 0; i < groupParties.length; i++) {
    for (let j = i + 1; j < groupParties.length; j++) {
      const pairKey = makePairKey(groupParties[i], groupParties[j]);
      store[pairKey] = {
        pairKey,
        nameA: getDisplayPartyName(groupParties[i]),
        nameB: getDisplayPartyName(groupParties[j]),
        createdAt: now,
      };
    }
  }
  persistDismissedStore(store);
}

export function getDismissedPartyPairsCount(): number {
  return Object.keys(loadDismissedStore()).length;
}

export function clearDismissedPartyPairs(): void {
  persistDismissedStore({});
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

const GENERIC_BUSINESS_WORDS = new Set([
  'INDIA',
  'GLOBAL',
  'INTERNATIONAL',
  'NATIONAL',
  'GENERAL',
  'COMMERCIAL',
  'ENTERPRISE',
  'ENTERPRISES',
  'TRADER',
  'TRADERS',
  'TRADING',
  'TRADE',
  'SOLUTIONS',
  'SOLUTION',
  'SERVICES',
  'SERVICE',
  'COMPANY',
  'ASSOCIATES',
  'ASSOCIATE',
  'AGENCIES',
  'AGENCY',
  'INDUSTRIES',
  'INDUSTRY',
  'CORPORATION',
  'CORP',
  'SYSTEMS',
  'SYSTEM',
  'GROUP',
  'AND',
  'THE',
  'MS',
  'M/S',
  'SHRI',
  'SHREE',
  'SRI',
  'WORKS',
  'WORK',
  'ENGINEERING',
  'ENGG',
  'TECH',
  'TECHNOLOGY',
  'TECHNOLOGIES',
  'INFOTECH',
  'PRECISION',
  'STONE',
  'CRUSHER',
  'CRUSHERS',
  'CONSTRUCTION',
  'CONSTRUCTIONS',
  'BUILDERS',
  'INFRA',
  'INFRASTRUCTURE',
  'DEVELOPERS',
  'DEV',
  'HARDWARE',
  'ELECTRICAL',
  'ELECTRICALS',
  'ELECTRONICS',
  'ELECTRIC',
  'AUTOMOBILES',
  'AUTO',
  'MOTORS',
  'PHARMA',
  'PHARMACEUTICALS',
  'MEDICAL',
  'MEDICALS',
  'HOSPITAL',
  'HOTEL',
  'FOODS',
  'DAIRY',
  'DIARY',
  'PACKAGING',
  'PRINTERS',
  'PRINTING',
  'PLASTICS',
  'CHEMICALS',
  'CHEM',
  'TEXTILES',
  'GARMENTS',
  'METALS',
  'STEEL',
  'STEELS',
  'CEMENT',
  'TIMBER',
  'PLYWOOD',
  'FURNITURE',
  'PAINTS',
  'PIPES',
  'CABLES',
  'TOOLS',
  'MACHINERY',
  'CONSULTANCY',
  'CONSULTANTS',
  'FINANCE',
  'FINANCIAL',
  'INSURANCE',
  'LOGISTICS',
  'LOGISTIC',
  'TRANSPORT',
  'COURIER',
  'EXPRESS',
  'TRAVELS',
  'POWER',
  'SOLAR',
  'SECURITY',
  'FABRICATION',
  'CONTRACTORS',
  'MARKETING',
  'MANUFACTURING',
  'DISTRIBUTOR',
  'DISTRIBUTORS',
  'SUPPLIER',
  'SUPPLIERS',
  'SALES',
  'STORE',
  'STORES',
  'MART',
  'CENTRE',
  'CENTER',
  'HUB',
  'WORLD',
  'BROS',
  'SONS',
]);

function cleanNameWithSpaces(raw: string): string {
  if (!raw) return '';
  return raw
    .toUpperCase()
    .replace(/[-\s\(\)]+(CR|DR)\b$/g, '')
    .replace(/[^A-Z0-9\s&]/g, ' ')
    .replace(/\b(M\/S|MS|MR|MRS|SHREE|SHRI|SRI)\b/g, ' ')
    .replace(/\b(PVT|PRIVATE|LTD|LIMITED|LLP|INC|COM|COMP|CO|COMPANY|CORP|CORPN|CORPORATION|ENTERPRISES?|TRADERS?|TRADING|INDUSTRIES|INDUSTRY|AGENC(?:Y|IES)|MOTORS?|SERVICES?|BROTHERS|BROS|SONS|ASSOCIATES|SOLUTIONS?|SYSTEMS?|AND|&)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTradeSpelling(raw: string): string {
  if (!raw) return '';
  return raw
    .toUpperCase()
    .replace(/[-\s\(\)]+(CR|DR)\b$/g, '')
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\b(SHREE|SRI)\b/g, 'SHRI')
    .replace(/\b(M\s*S|MS|MR|MRS)\b/g, ' ')
    .replace(/\b(PVT|PRIVATE|LTD|LIMITED|LLP|INC|COM|COMP|CO|COMPANY)\b/g, ' ')
    .replace(/\b(GEN|GENL|GENERAL)\b/g, 'GENERAL')
    .replace(/\b(INS|INSUR|INSURANCE)\b/g, 'INSURANCE')
    .replace(/\b(ENG|ENGG|ENGINEERING)\b/g, 'ENGINEERING')
    .replace(/\b(IND|INDS|INDUS|INDUSTRIES|INDUSTRY)\b/g, 'INDUSTRY')
    .replace(/\b(INTL|INTERNAT|INTERNATIONAL)\b/g, 'INTERNATIONAL')
    .replace(/\b(NATL|NATIONAL)\b/g, 'NATIONAL')
    .replace(/\b(MKT|MKTG|MARKETING)\b/g, 'MARKETING')
    .replace(/\b(MFG|MFR|MANUFACTURING)\b/g, 'MANUFACTURING')
    .replace(/\b(TECH|TECHNOL|TECHNOLOGIES|TECHNOLOGY)\b/g, 'TECH')
    .replace(/\b(TELECOM|COMM|COMMUNICATIONS?)\b/g, 'COMM')
    .replace(/\b(ELECT|ELEC|ELECTRICALS?|ELECTRONICS?)\b/g, 'ELECTRIC')
    .replace(/\b(TRANS|TPT|TRANSPORTATION|TRANSPORT)\b/g, 'TRANSPORT')
    .replace(/\b(PHARMA|PHARMACEUTICALS?)\b/g, 'PHARMA')
    .replace(/\b(CHEM|CHEMICALS?)\b/g, 'CHEM')
    .replace(/\b(CONST|CONSTR|CONSTRUCTIONS?)\b/g, 'CONSTRUCTION')
    .replace(/\b(DEV|DEVELOPERS?|DEVELOPMENT)\b/g, 'DEV')
    .replace(/\b(FIN|FINANCE|FINANCIAL)\b/g, 'FINANCE')
    .replace(/\b(MGMT|MANAGEMENT)\b/g, 'MGMT')
    .replace(/\b(HOSP|HOSPITALITY|HOSPITALS?)\b/g, 'HOSPITAL')
    .replace(/\b(AUTO|AUTOMOBILES?|AUTOMOTIVE)\b/g, 'AUTO')
    .replace(/\b(SYS|SYSTEMS?)\b/g, 'SYSTEM')
    .replace(/\b(SOL|SOLN|SOLUTIONS?)\b/g, 'SOLUTION')
    .replace(/\b(INFRA|INFRASTRUCTURE)\b/g, 'INFRA')
    .replace(/\b(DIST|DISTRIBUTORS?|DISTRIBUTION)\b/g, 'DISTRIBUTOR')
    .replace(/\b(ASSOC|ASSOCIATES?)\b/g, 'ASSOCIATE')
    .replace(/\b(CORP|CORPN|CORPORATION)\b/g, 'CORP')
    .replace(/\bENTERPRISES?\b/g, 'ENTERPRISE')
    .replace(/\b(TRADERS?|TRADING)\b/g, 'TRADE')
    .replace(/\bBROTHERS\b/g, 'BROS')
    .replace(/\bSUPPLIERS?\b/g, 'SUPPLIER')
    .replace(/\bLOGISTICS?\b/g, 'LOGISTIC')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(s: string): string[] {
  return s
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2);
}

function tokensLooselyMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 3 && b.length >= 3) {
    return a.startsWith(b) || b.startsWith(a);
  }
  return false;
}

function countMatchedTokens(listA: string[], listB: string[]): number {
  const usedB = new Set<number>();
  let matched = 0;
  for (const ta of listA) {
    // Prefer exact match first, then 3+ char prefix match
    let idx = listB.findIndex((tb, k) => !usedB.has(k) && ta === tb);
    if (idx === -1) {
      idx = listB.findIndex((tb, k) => !usedB.has(k) && tokensLooselyMatch(ta, tb));
    }
    if (idx !== -1) {
      usedB.add(idx);
      matched++;
    }
  }
  return matched;
}

function scoreNameSimilarity(rawA: string, rawB: string): { score: number; reason: string } {
  const normA = normalizePartyName(rawA);
  const normB = normalizePartyName(rawB);
  if (!normA || !normB) return { score: 0, reason: '' };

  if (normA === normB) {
    return { score: 97, reason: 'Exact normalized party name match' };
  }

  const coreA = cleanNameWithSpaces(rawA);
  const coreB = cleanNameWithSpaces(rawB);
  const coreCompactA = coreA.replace(/\s+/g, '');
  const coreCompactB = coreB.replace(/\s+/g, '');
  if (coreCompactA && coreCompactA.length >= 4 && coreCompactA === coreCompactB) {
    return { score: 94, reason: 'Core business name match (different legal/trade suffix)' };
  }

  const spellA = normalizeTradeSpelling(rawA);
  const spellB = normalizeTradeSpelling(rawB);
  if (spellA && spellA === spellB) {
    return { score: 94, reason: 'Equivalent trade spelling / suffix match' };
  }

  const compactA = spellA.replace(/\s+/g, '');
  const compactB = spellB.replace(/\s+/g, '');
  if (compactA && compactA === compactB) {
    return { score: 93, reason: 'Spacing variation in party name' };
  }

  // Levenshtein similarity ONLY on core business names (after stripping ENTERPRISE/TRADERS/LTD/etc.)
  // so generic suffixes don't inflate unrelated names like "NATH ENTERPRISES" vs "PATIL ENTERPRISES".
  const coreMaxLen = Math.max(coreCompactA.length, coreCompactB.length);
  const coreLevRatio = coreMaxLen > 0 ? 1 - levenshtein(coreCompactA, coreCompactB) / coreMaxLen : 0;

  const maxLen = Math.max(compactA.length, compactB.length);
  const levDist = levenshtein(compactA, compactB);
  const levRatio = maxLen > 0 ? 1 - levDist / maxLen : 0;
  const bestLevRatio = coreCompactA && coreCompactB ? coreLevRatio : levRatio;

  // Token overlap (Prefix-aware Jaccard + distinctive brand token match)
  const tokensA = tokenize(spellA);
  const tokensB = tokenize(spellB);
  const commonAll = countMatchedTokens(tokensA, tokensB);
  const unionAll = tokensA.length + tokensB.length - commonAll;
  const jaccardAll = unionAll > 0 ? commonAll / unionAll : 0;

  // Distinctive brand words (excluding generic business & industry category words like STONE/CRUSHER/ENGINEERING/WORKS)
  const distA = tokenize(spellA).filter((t) => !GENERIC_BUSINESS_WORDS.has(t));
  const distB = tokenize(spellB).filter((t) => !GENERIC_BUSINESS_WORDS.has(t));
  let distOverlap = 0;
  let matchedDist = 0;
  if (distA.length > 0 && distB.length > 0) {
    matchedDist = countMatchedTokens(distA, distB);
    distOverlap = matchedDist / Math.max(distA.length, distB.length);
  }

  // Containment check (e.g. "RELIANCE RETAIL" vs "RELIANCE RETAIL VENTURES")
  const shorter = coreCompactA.length <= coreCompactB.length ? coreCompactA : coreCompactB;
  const longer = coreCompactA.length <= coreCompactB.length ? coreCompactB : coreCompactA;
  const isContained = shorter.length >= 6 && longer.includes(shorter);

  let bestScore = 0;
  let reason = '';

  // Require distinctive brand overlap unless both sides have no distinctive tokens
  const hasBrandEvidence = distA.length === 0 || distB.length === 0 || matchedDist > 0;

  if (bestLevRatio >= 0.82 && Math.max(coreMaxLen, maxLen) >= 5 && (hasBrandEvidence || bestLevRatio >= 0.88)) {
    bestScore = Math.round(78 + Math.max(0, bestLevRatio - 0.82) * 100);
    reason = `${Math.round(bestLevRatio * 100)}% character similarity (minor spelling difference)`;
  }

  if (matchedDist >= 1 && distOverlap >= 0.65 && jaccardAll >= 0.55) {
    const tokenScore = Math.round(78 + Math.max(jaccardAll, distOverlap) * 18);
    if (tokenScore > bestScore) {
      bestScore = tokenScore;
      reason = `${Math.round(distOverlap * 100)}% brand word overlap`;
    }
  } else if (matchedDist >= 2 && distOverlap >= 0.50) {
    const multiTokenScore = Math.round(76 + distOverlap * 18);
    if (multiTokenScore > bestScore) {
      bestScore = multiTokenScore;
      reason = `${matchedDist} matching distinctive brand words`;
    }
  }

  // Handle brand-only match with industry word variants (e.g. "ANAND STORE - DIARY" vs "ANAND STORES")
  if (matchedDist === 1 && distOverlap === 1 && commonAll >= 1 && tokensA.length <= 4 && tokensB.length <= 4) {
    const brandWord = distA[0] || '';
    if (brandWord.length >= 4) {
      const brandScore = Math.round(82 + Math.min(12, jaccardAll * 15));
      if (brandScore > bestScore) {
        bestScore = brandScore;
        reason = `Matching brand name "${brandWord}"`;
      }
    }
  }

  if (isContained && (distOverlap >= 0.5 || shorter.length >= 9)) {
    const containScore = 82;
    if (containScore > bestScore) {
      bestScore = containScore;
      reason = 'One party name is a shorter form of the other';
    }
  }

  // Acronym + trailing business word (e.g. "KK ENTERPRISE" vs "KRISHNA KUMAR ENTERPRISE")
  if (distA.length >= 2 && distB.length === 1 && distB[0].length === distA.length) {
    const initials = distA.map((w) => w[0]).join('');
    if (initials === distB[0] && commonAll > 0) {
      bestScore = Math.max(bestScore, 80);
      reason = `Initialism "${distB[0]}" matches "${distA.join(' ')}"`;
    }
  } else if (distB.length >= 2 && distA.length === 1 && distA[0].length === distB.length) {
    const initials = distB.map((w) => w[0]).join('');
    if (initials === distA[0] && commonAll > 0) {
      bestScore = Math.max(bestScore, 80);
      reason = `Initialism "${distA[0]}" matches "${distB.join(' ')}"`;
    }
  }

  return { score: Math.min(97, bestScore), reason };
}

export function pickBestPrimaryParty(groupParties: PartySummary[]): string {
  if (groupParties.length === 0) return '';
  let best = groupParties[0];
  let bestScore = -1;

  for (const p of groupParties) {
    const validGstins = extractValidGstins(p.gstin);
    const { prCount, tbCount } = getPartySideCounts(p);
    let score = 0;
    if (validGstins.length > 0) score += 1000;
    if (tbCount > 0) score += 100; // Portal 2B usually has legal GST name
    if (prCount > 0 && tbCount > 0) score += 50;
    score += Math.min(200, p.invoices.length * 3);
    score += Math.min(40, getDisplayPartyName(p).length);

    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }

  return best.key;
}

function evaluateGroupFlags(groupParties: PartySummary[]) {
  const allPans = new Set<string>();
  const allGstins = new Set<string>();
  for (const p of groupParties) {
    for (const pan of extractPans(p.gstin)) allPans.add(pan);
    for (const g of extractValidGstins(p.gstin)) allGstins.add(g);
  }
  const hasDifferentPans = allPans.size > 1;
  const hasSamePanDifferentState = allPans.size === 1 && allGstins.size > 1;
  return { hasDifferentPans, hasSamePanDifferentState };
}

export function findLocalDuplicatePartyGroups(parties: PartySummary[]): DuplicatePartyGroup[] {
  if (!parties || parties.length < 2) return [];

  const n = parties.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };

  interface Edge {
    i: number;
    j: number;
    confidence: number;
    source: DuplicateMatchSource;
    reason: string;
  }

  const edges: Edge[] = [];
  const partyMeta = parties.map((p) => {
    const pans = extractPans(p.gstin);
    const gstins = extractValidGstins(p.gstin);
    const counts = getPartySideCounts(p);
    const name = getDisplayPartyName(p);
    return { p, pans, gstins, counts, name };
  });

  // Candidate edges
  for (let i = 0; i < n; i++) {
    const a = partyMeta[i];
    if (!a.name && a.gstins.length === 0) continue;

    for (let j = i + 1; j < n; j++) {
      const b = partyMeta[j];
      if (!b.name && b.gstins.length === 0) continue;
      if (isPartyPairDismissed(a.p, b.p)) continue;

      const sharedPan = a.pans.find((pan) => b.pans.includes(pan));
      const bothHavePans = a.pans.length > 0 && b.pans.length > 0;
      const differentPans = bothHavePans && !sharedPan;

      // Never auto-suggest merging two distinct PAN legal entities in local pass
      if (differentPans) continue;

      if (sharedPan) {
        const nameSim = scoreNameSimilarity(a.name, b.name);
        const gstinA = a.gstins[0] || '';
        const gstinB = b.gstins[0] || '';
        if (gstinA && gstinB && gstinA !== gstinB) {
          edges.push({
            i,
            j,
            confidence: nameSim.score >= 80 ? 92 : 86,
            source: 'LOCAL_PAN',
            reason: `Same PAN (${sharedPan}) with different state GSTINs (${gstinA.slice(0, 2)} vs ${gstinB.slice(0, 2)})`,
          });
          continue;
        }
        edges.push({
          i,
          j,
          confidence: 96,
          source: 'LOCAL_PAN',
          reason: `Same PAN (${sharedPan}) & matching entity`,
        });
        continue;
      }

      // At least one side lacks a valid GSTIN (typical Books "NO GSTIN" vs 2B GSTIN)
      const sim = scoreNameSimilarity(a.name, b.name);
      if (sim.score === 0) continue;

      const isComplementary =
        (a.counts.prCount > 0 && a.counts.tbCount === 0 && b.counts.tbCount > 0 && b.counts.prCount === 0) ||
        (b.counts.prCount > 0 && b.counts.tbCount === 0 && a.counts.tbCount > 0 && a.counts.prCount === 0);

      const oneMissingGstin = a.gstins.length === 0 || b.gstins.length === 0;
      const hasCancelingVariance =
        isComplementary &&
        oneMissingGstin &&
        Math.abs(a.p.totals.totalDiff) > 0 &&
        Math.abs(b.p.totals.totalDiff) > 0 &&
        Math.abs(a.p.totals.totalDiff + b.p.totals.totalDiff) <= 5;

      const varianceBoost = hasCancelingVariance ? 14 : isComplementary && oneMissingGstin ? 5 : 0;
      const boostedScore = Math.min(98, sim.score + varianceBoost);

      if (boostedScore >= 76) {
        const complementNote = hasCancelingVariance
          ? ` • Matching tax variance ₹${Math.round(Math.abs(a.p.totals.totalDiff)).toLocaleString('en-IN')}`
          : isComplementary && oneMissingGstin
          ? ' • Books-only vs 2B-only'
          : '';
        edges.push({
          i,
          j,
          confidence: boostedScore,
          source: 'LOCAL_FUZZY',
          reason: `${sim.reason}${complementNote}`,
        });
      }
    }
  }

  // Sort edges strongest-first and union while preserving PAN compatibility
  edges.sort((x, y) => y.confidence - x.confidence);

  const compPans = new Map<number, Set<string>>();
  for (let i = 0; i < n; i++) {
    compPans.set(i, new Set(partyMeta[i].pans));
  }

  const clusterEdges = new Map<number, Edge[]>();

  for (const edge of edges) {
    const ri = find(edge.i);
    const rj = find(edge.j);
    if (ri === rj) {
      const arr = clusterEdges.get(ri) || [];
      arr.push(edge);
      clusterEdges.set(ri, arr);
      continue;
    }

    const pansI = compPans.get(ri) || new Set<string>();
    const pansJ = compPans.get(rj) || new Set<string>();
    const combinedPans = new Set([...pansI, ...pansJ]);
    // Do not merge clusters that would introduce conflicting PANs
    if (combinedPans.size > 1) continue;

    parent[rj] = ri;
    compPans.set(ri, combinedPans);
    const mergedArr = [...(clusterEdges.get(ri) || []), ...(clusterEdges.get(rj) || []), edge];
    clusterEdges.set(ri, mergedArr);
    clusterEdges.delete(rj);
  }

  const components = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const list = components.get(r) || [];
    list.push(i);
    components.set(r, list);
  }

  const groups: DuplicatePartyGroup[] = [];
  for (const [root, indices] of components.entries()) {
    if (indices.length < 2) continue;
    const groupParties = indices.map((idx) => parties[idx]);
    const edgesForCluster = clusterEdges.get(root) || [];
    const topEdge = edgesForCluster[0];
    const hasPanEdge = edgesForCluster.some((e) => e.source === 'LOCAL_PAN');
    const hasFuzzyEdge = edgesForCluster.some((e) => e.source === 'LOCAL_FUZZY');
    const source: DuplicateMatchSource =
      hasPanEdge && hasFuzzyEdge ? 'HYBRID' : hasPanEdge ? 'LOCAL_PAN' : 'LOCAL_FUZZY';

    const avgConf =
      edgesForCluster.length > 0
        ? Math.round(edgesForCluster.reduce((s, e) => s + e.confidence, 0) / edgesForCluster.length)
        : 80;

    const { hasDifferentPans, hasSamePanDifferentState } = evaluateGroupFlags(groupParties);
    const suggestedPrimaryKey = pickBestPrimaryParty(groupParties);

    groups.push({
      id: `local_${groupParties.map((p) => p.key).sort().join('__')}`,
      parties: groupParties,
      suggestedPrimaryKey,
      confidence: avgConf,
      matchSource: source,
      reason: topEdge?.reason || 'Matching party attributes',
      hasDifferentPans,
      hasSamePanDifferentState,
      // Auto-check high-confidence same-entity matches; leave multi-state GSTINs unchecked for deliberate review
      defaultChecked: !hasDifferentPans && !hasSamePanDifferentState && avgConf >= 84,
    });
  }

  return groups.sort((a, b) => {
    if (a.defaultChecked !== b.defaultChecked) return a.defaultChecked ? -1 : 1;
    return b.confidence - a.confidence;
  });
}

export function mergeAiDuplicateSuggestions(
  parties: PartySummary[],
  existingGroups: DuplicatePartyGroup[],
  aiSuggestions: AiDuplicateSuggestion[]
): DuplicatePartyGroup[] {
  if (!aiSuggestions || aiSuggestions.length === 0) return existingGroups;

  const partyByKey = new Map(parties.map((p) => [p.key, p]));
  const result = [...existingGroups];

  // Track keys already paired together so we don't duplicate existing groups
  const existingPairKeys = new Set<string>();
  for (const g of existingGroups) {
    for (let i = 0; i < g.parties.length; i++) {
      for (let j = i + 1; j < g.parties.length; j++) {
        existingPairKeys.add(makePairKey(g.parties[i], g.parties[j]));
      }
    }
  }

  for (const sug of aiSuggestions) {
    const uniqueParties: PartySummary[] = [];
    const seen = new Set<string>();
    for (const k of sug.keys || []) {
      const p = partyByKey.get(k);
      if (p && !seen.has(p.key)) {
        seen.add(p.key);
        uniqueParties.push(p);
      }
    }
    if (uniqueParties.length < 2) continue;

    // Skip if all pairs are dismissed or already covered in an existing group
    let hasNewUndismissedPair = false;
    for (let i = 0; i < uniqueParties.length; i++) {
      for (let j = i + 1; j < uniqueParties.length; j++) {
        const pk = makePairKey(uniqueParties[i], uniqueParties[j]);
        if (!existingPairKeys.has(pk) && !isPartyPairDismissed(uniqueParties[i], uniqueParties[j])) {
          hasNewUndismissedPair = true;
          break;
        }
      }
      if (hasNewUndismissedPair) break;
    }
    if (!hasNewUndismissedPair) continue;

    const { hasDifferentPans, hasSamePanDifferentState } = evaluateGroupFlags(uniqueParties);
    const suggestedPrimaryKey =
      sug.primaryKey && seen.has(sug.primaryKey) ? sug.primaryKey : pickBestPrimaryParty(uniqueParties);
    const confidence = Math.max(55, Math.min(99, Math.round(sug.confidence || 82)));

    for (let i = 0; i < uniqueParties.length; i++) {
      for (let j = i + 1; j < uniqueParties.length; j++) {
        existingPairKeys.add(makePairKey(uniqueParties[i], uniqueParties[j]));
      }
    }

    result.push({
      id: `ai_${uniqueParties.map((p) => p.key).sort().join('__')}`,
      parties: uniqueParties,
      suggestedPrimaryKey,
      confidence,
      matchSource: 'GEMINI_AI',
      reason: sug.reason || 'Gemini AI detected matching Trade / Legal entity',
      hasDifferentPans,
      hasSamePanDifferentState,
      defaultChecked: !hasDifferentPans && !hasSamePanDifferentState && confidence >= 85,
    });
  }

  return result.sort((a, b) => {
    if (a.defaultChecked !== b.defaultChecked) return a.defaultChecked ? -1 : 1;
    return b.confidence - a.confidence;
  });
}

export function applyDuplicatePartyMerges(
  results: ReconciliationResult[],
  approvedMerges: ApprovedDuplicateMerge[]
): { newResults: ReconciliationResult[]; mergedGroupCount: number; mergedLedgerCount: number } {
  if (!results || results.length === 0 || !approvedMerges || approvedMerges.length === 0) {
    return { newResults: results, mergedGroupCount: 0, mergedLedgerCount: 0 };
  }

  const rawRewriteMap = new Map<ReconciliationResult, { targetName: string; targetGstin?: string }>();
  let mergedGroupCount = 0;
  let mergedLedgerCount = 0;

  for (const merge of approvedMerges) {
    if (!merge.primaryParty || merge.sourceParties.length === 0) continue;
    const targetName =
      merge.primaryParty.partyName ||
      merge.primaryParty.partyNamePR ||
      merge.primaryParty.partyName2B ||
      merge.primaryParty.key;
    const rawTargetGstin =
      extractValidGstins(merge.primaryParty.gstin)[0] ||
      merge.primaryParty.gstin ||
      merge.primaryParty.gstinPR ||
      merge.primaryParty.gstin2B ||
      '';
    const targetGstin =
      rawTargetGstin && !rawTargetGstin.toUpperCase().includes('NO GSTIN') ? rawTargetGstin : undefined;

    let groupTouched = false;
    for (const sp of merge.sourceParties) {
      if (sp.key === merge.primaryParty.key) continue;
      mergedLedgerCount++;
      groupTouched = true;
      for (const inv of sp.invoices) {
        if (inv.rawResult) {
          rawRewriteMap.set(inv.rawResult, { targetName, targetGstin });
        }
      }
    }
    if (groupTouched) mergedGroupCount++;
  }

  if (rawRewriteMap.size === 0) {
    return { newResults: results, mergedGroupCount, mergedLedgerCount };
  }

  const newResults = results.map((r) => {
    const rewrite = rawRewriteMap.get(r);
    if (!rewrite) return r;
    const updated: ReconciliationResult = { ...r };
    if (updated.prRecord) {
      updated.prRecord = {
        ...updated.prRecord,
        supplierName: rewrite.targetName,
        ...(rewrite.targetGstin ? { gstin: rewrite.targetGstin } : {}),
      };
    }
    if (updated.twoBRecord) {
      updated.twoBRecord = {
        ...updated.twoBRecord,
        supplierName: rewrite.targetName,
        ...(rewrite.targetGstin ? { gstin: rewrite.targetGstin } : {}),
      };
    }
    return updated;
  });

  return { newResults, mergedGroupCount, mergedLedgerCount };
}
