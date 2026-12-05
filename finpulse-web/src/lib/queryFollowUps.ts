/**
 * Turns open 3.12 / 3.13 queries into audit observations (this month) and pending points (carried forward).
 * One observation or pending point per expense or income ledger, not per query, so a ledger with 81
 * queries is one item. Ids are stable, so a re-sync or a second save updates the same item.
 */
import type { ExpenseAnalysis, ExpenseGroup, ExpenseSeverity } from './expenseAnalysis';
import { expenseQueryKey } from './expenseAnalysis';
import type { AuditObservationItem, AuditPendingPointItem } from './monthlyAuditEngine';

export type QueryPrefix = 'expense' | 'income';

export interface QueryLedgerSummary {
  /** Check id the queries came from: 'expenses' (3.12) or 'incomes' (3.13) */
  sectionKey: 'expenses' | 'incomes';
  sectionLabel: string;
  prefix: QueryPrefix;
  ledger: string;
  group: ExpenseGroup;
  /** Queries not yet ticked as cleared */
  openCount: number;
  /** Total of the open queries */
  openAmount: number;
  /** Highest severity among the open queries */
  worst: ExpenseSeverity;
  /** Open queries, one line each, for the observation description */
  lines: string[];
}

const SEVERITY_RANK: Record<ExpenseSeverity, number> = { High: 0, Medium: 1, Low: 2 };
const MAX_LINES = 10;
const KIND_SHORT: Record<string, string> = {
  duplicate: 'Possible duplicate',
  'large-entry': 'Large entry',
  classification: 'Group check',
  'credit-balance': 'Credit balance',
  'debit-balance': 'Debit balance',
  'year-end': 'Year-end booking',
  'bank-charges': 'Large bank charge',
  'insurance-prepaid': 'Insurance prepaid?',
  'depreciation-missing': 'Depreciation not booked',
  'possible-capex': 'Possible fixed asset',
  'rcm-check': 'Check RCM'
};
/** 2026-10-13 -> 13-10-2026 */
const dmy = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : '—');
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const slug = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');

/** Per ledger: how many of its queries are still open. Ledgers with no open query are kept, so they can resolve. */
export function summarizeQueryLedgers(
  analysis: ExpenseAnalysis | undefined,
  prefix: QueryPrefix,
  cleared: Record<string, boolean>,
  sectionKey: 'expenses' | 'incomes',
  sectionLabel: string
): QueryLedgerSummary[] {
  const byLedger = new Map<string, QueryLedgerSummary>();
  (analysis?.issues || []).forEach(i => {
    const ledger = i.ledger.trim();
    const key = `${i.group}|${ledger.toUpperCase()}`;
    const g = byLedger.get(key) || { sectionKey, sectionLabel, prefix, ledger, group: i.group, openCount: 0, openAmount: 0, worst: 'Low' as ExpenseSeverity, lines: [] };
    if (!cleared[expenseQueryKey(i, prefix)]) {
      g.openCount += 1;
      g.openAmount += i.amount;
      if (SEVERITY_RANK[i.severity] < SEVERITY_RANK[g.worst]) g.worst = i.severity;
      if (g.lines.length < MAX_LINES) {
        const where = i.voucherType ? `${i.voucherType} #${i.voucherNumber}` : 'ledger level';
        g.lines.push(`• ${dmy(i.date)} · ${where} · ${inr(i.amount)} · ${KIND_SHORT[i.kind] || i.kind}`);
      }
    }
    byLedger.set(key, g);
  });
  return Array.from(byLedger.values());
}

/** Stable id of the observation for one ledger in one monthly audit */
export const queryObservationId = (auditId: string, s: QueryLedgerSummary): string =>
  `QRY_OBS_${slug(auditId)}_${slug(s.prefix)}_${slug(s.ledger)}`;

/** Stable id of the pending point for one ledger in one client and FY, so it is carried once */
export const queryPendingPointId = (clientGstin: string, fy: string, s: QueryLedgerSummary): string =>
  `QRY_PP_${slug(clientGstin)}_${slug(fy)}_${slug(s.prefix)}_${slug(s.ledger)}`;

const titleOf = (s: QueryLedgerSummary) =>
  s.openCount > 0
    ? `${s.sectionLabel}: ${s.ledger} has ${s.openCount} uncleared query(ies)`
    : `${s.sectionLabel}: ${s.ledger} queries cleared`;

/** Short bullet lines, one per open query. Full detail stays in the 3.12 / 3.13 tab. */
const descriptionOf = (s: QueryLedgerSummary) => {
  const head = `${s.openCount} open · ${inr(s.openAmount)} · clear each in the ${s.sectionLabel} tab (remark + tick)`;
  const more = s.openCount > s.lines.length ? `• …and ${s.openCount - s.lines.length} more` : '';
  return [head, ...s.lines, more].filter(Boolean).join('\n');
};

/**
 * Observation for a ledger. While queries are open it stays Open; once all are cleared it becomes Resolved.
 * A user's own management response and status are kept, unless the queries are back to open after a resolve.
 */
export function buildQueryObservation(
  s: QueryLedgerSummary,
  ctx: { auditId: string; clientGstin: string },
  existing?: AuditObservationItem,
  now = Date.now()
): AuditObservationItem {
  const open = s.openCount > 0;
  const status: AuditObservationItem['status'] = open
    ? (existing?.status === 'Disputed' ? 'Disputed' : 'Open')
    : 'Resolved';
  return {
    id: queryObservationId(ctx.auditId, s),
    auditId: ctx.auditId,
    clientGstin: ctx.clientGstin,
    sectionKey: s.sectionKey,
    section: s.sectionLabel,
    title: titleOf(s),
    description: descriptionOf(s),
    severity: s.worst,
    riskCategory: 'Books of Accounts',
    financialExposure: Math.round(s.openAmount),
    auditorRecommendation: 'Clear every query on this ledger: add a remark, tick it, or correct the entry in Tally.',
    managementResponse: existing?.managementResponse,
    status,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };
}

/** True when the saved observation already matches what would be saved, so nothing is sent */
export function sameObservation(a: AuditObservationItem, b: AuditObservationItem): boolean {
  return a.title === b.title && a.description === b.description && a.severity === b.severity
    && a.financialExposure === b.financialExposure && a.status === b.status;
}

/** Pending point for a ledger with open queries. It is only created once; the status is then managed in the pending list. */
export function buildQueryPendingPoint(
  s: QueryLedgerSummary,
  ctx: { clientGstin: string; clientName: string; auditId: string; fy: string; month: string },
  now = Date.now()
): AuditPendingPointItem {
  return {
    id: queryPendingPointId(ctx.clientGstin, ctx.fy, s),
    clientGstin: ctx.clientGstin,
    clientName: ctx.clientName,
    originAuditId: ctx.auditId,
    originFy: ctx.fy,
    originMonth: ctx.month,
    pointTitle: `${s.sectionLabel}: ${s.ledger} queries not cleared`,
    pointDescription: descriptionOf(s),
    category: 'Books of Accounts',
    severity: s.worst,
    status: 'Pending',
    assignedTo: 'Accountant / Tax Team',
    targetDate: 'Immediate',
    createdAt: now,
    updatedAt: now
  };
}
