/**
 * Rules for the report: glance cards, one-line crux text, status labels and the open-High count.
 * Everything here reads data that already exists. Nothing is calculated that the audit does not hold.
 */
import { CHECK_DEFS, type CheckId } from '../components/monthly-audit/checkDefs.ts';
import type { AuditWorkflowStatus, FullAuditVerificationSnapshot } from './monthlyAuditEngine';
import { expenseQueryKey, type ExpenseAnalysis, type ExpenseIssue } from './expenseAnalysis.ts';

export type ReportStatusLabel = 'Draft' | 'Under Review' | 'Sent back' | 'Senior approved' | 'Released';

export const REPORT_STATUS_LABEL: Record<AuditWorkflowStatus, ReportStatusLabel> = {
  DRAFT: 'Draft',
  SUBMITTED_FOR_REVIEW: 'Under Review',
  REVISION_REQUESTED: 'Sent back',
  APPROVED: 'Senior approved',
  RELEASED: 'Released'
};

export type CheckRag = 'Clear' | 'Needs attention' | 'Open High' | 'Not started';

const NOT_STARTED_CRUX = 'Not started yet. Open the check to begin.';

export interface GlanceCard {
  checkId: CheckId;
  title: string;
  rag: CheckRag;
  /** Open amount for the check, or null (shown as "—") */
  keyFigure: number | null;
  crux: string;
}

// ─── Check status (moved from MonthlyAuditSuite.tsx, behaviour unchanged) ────

export type CheckStatus = 'todo' | 'started' | 'issue';

/** Inputs the page holds outside the verification snapshot */
export interface CheckStatusExtras {
  /** Vouching samples picked */
  vouchingStarted?: boolean;
  /** Any TDS section row has data */
  tdsStarted?: boolean;
  /** Any TDS section row shows a warning */
  tdsIssue?: boolean;
  /** Cash book loaded */
  cashLoaded?: boolean;
  /** Cash observations found */
  cashIssue?: boolean;
}

const pick = (started: boolean, issue: boolean): CheckStatus => (issue ? 'issue' : started ? 'started' : 'todo');

/** Status of each verification check, from data already entered. Default bank and ROC rows are not counted as entered data. */
export function computeCheckStatus(
  verification: FullAuditVerificationSnapshot | undefined,
  extras: CheckStatusExtras = {}
): Record<CheckId, CheckStatus> {
  const sales = verification?.sales?.monthlyMatrix || [];
  const salesStarted = sales.some(r => (r.books?.taxable || 0) > 0 || (r.gstr1?.taxable || 0) > 0);
  const bankRows = (verification?.bankLoans?.facilities || []) as any[];
  const bankStarted = bankRows.some(f => (f.balance || 0) !== 0 || f.status === 'Not Matched' || f.status === 'Self Comment');
  const bankIssue = bankRows.some(f => f.status === 'Not Matched');
  const cleared = verification?.cashCompliance?.queryCleared || {};
  return {
    vouching: extras.vouchingStarted ? 'started' : 'todo',
    gst: pick(salesStarted, !!verification?.sales?.isDrc01bTriggered || !!verification?.purchase?.isDrc01cTriggered),
    journal: pick(!!extras.tdsStarted, !!extras.tdsIssue),
    bank_stmt: pick(bankStarted, bankIssue),
    bank_loans: pick(bankStarted, bankIssue),
    bank_26as: pick((verification?.bankLoans?.form26AS_TdsCreditBooks || 0) > 0, (verification?.bankLoans?.form26AS_MismatchAmount || 0) > 0),
    roc: pick(false, (verification?.rocLoans?.formCHG1_PendingCount || 0) > 0 || (verification?.rocLoans?.cashLoansSec269SS_Count || 0) > 0),
    fixed: pick((verification?.cashCompliance?.fixedAssetAdditionsTotal || 0) > 0, !!verification?.cashCompliance?.faDoubleDepreciationRisk),
    provisions: pick((verification?.cashCompliance?.provisionLedgers?.length || 0) > 0, false),
    capital: pick((verification?.cashCompliance?.capitalLedgers?.length || 0) > 0, (verification?.cashCompliance?.capitalLedgers || []).some((x: any) => (x.exceptions || []).length > 0)),
    debtors: pick((verification?.cashCompliance?.partyLedgers?.length || 0) > 0, (verification?.cashCompliance?.partyLedgers || []).some((x: any) => x.abnormal || (x.queries?.length || 0) > 0)),
    // Cleared queries do not count, same as the glance cards and the release check
    expenses: pick((verification?.cashCompliance?.expenseAnalysis?.ledgers?.length || 0) > 0, openIssues(verification?.cashCompliance?.expenseAnalysis, 'expense', cleared).some(i => i.severity === 'High')),
    incomes: pick((verification?.cashCompliance?.incomeAnalysis?.ledgers?.length || 0) > 0, openIssues(verification?.cashCompliance?.incomeAnalysis, 'income', cleared).some(i => i.severity === 'High')),
    cash: pick(!!extras.cashLoaded, !!extras.cashIssue),
    labor: pick((verification?.labor?.grossWages || 0) > 0, !!verification?.labor?.isPfDelayedSec36_1_va || !!verification?.labor?.isEsicDelayedSec36_1_va)
  };
}

// ─── Crux lines ──────────────────────────────────────────────────────────────

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
/** 2026-10-13 -> 13-10-2026 */
/** 2026-11-05 -> 05-11-2026; empty when no date is stored */
export const formatAsOnDate = (d?: string): string => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : '');
const dmy = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : 'an unknown date');
const shortName = (s: string, max = 40) => {
  const t = s.trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** One line, from a fixed template per kind, ending with the action to take */
export function cruxLine(issue: ExpenseIssue): string {
  const amt = inr(issue.amount);
  const ledger = shortName(issue.ledger);
  const group = shortName(issue.group, 20);
  const where = issue.voucherType ? `${issue.voucherType} #${issue.voucherNumber}` : '';
  switch (issue.kind) {
    case 'duplicate': {
      const vouchers = [issue.earlierVoucher, where].filter(Boolean).join(', ');
      return `Same ${amt} booked twice on ${dmy(issue.date)}${vouchers ? ` (${vouchers})` : ''}. Check and reverse one.`;
    }
    case 'large-entry': {
      const share = issue.sharePct !== undefined ? `${Math.round(issue.sharePct)}% of ${group}` : `large for ${group}`;
      return `Single entry ${amt} is ${share}. Verify the bill.`;
    }
    case 'year-end': {
      const late = issue.latePct !== undefined ? ` (${Math.round(issue.latePct)}% of the ledger)` : '';
      return `${amt} booked in the last 15 days of the year${late}. Check the cut-off.`;
    }
    case 'classification':
      return `${ledger} is under ${group} but the name points elsewhere. Move the ledger.`;
    case 'debit-balance':
      return `${ledger} has a net debit of ${amt}. Check for a reversal.`;
    case 'credit-balance':
      return `${ledger} has a credit balance of ${amt}. Check the entries.`;
    case 'rcm-check':
      return `Rent bill ${dmy(issue.date)} has no GST. Check RCM.`;
    case 'bank-charges':
      return `Bank charge ${amt} is high. Check the statement.`;
    case 'insurance-prepaid':
      return `${amt} insurance may cover next year. Check prepaid.`;
    case 'depreciation-missing':
      return `Fixed asset ${amt} has no depreciation. Check the register.`;
    case 'possible-capex':
      return `${amt} looks like a fixed asset expensed. Check the capital entry.`;
    default:
      return `Query of ${amt} on ${ledger}. Check the entry.`;
  }
}

// ─── Glance cards ────────────────────────────────────────────────────────────

const SEVERITY_RANK = { High: 0, Medium: 1, Low: 2 } as const;

function openIssues(analysis: ExpenseAnalysis | undefined, prefix: 'expense' | 'income', cleared: Record<string, boolean>): ExpenseIssue[] {
  return (analysis?.issues || []).filter(i => !cleared[expenseQueryKey(i, prefix)]);
}

function queryCard(checkId: CheckId, title: string, open: ExpenseIssue[], started: boolean): GlanceCard {
  if (open.length === 0) {
    return started
      ? { checkId, title, rag: 'Clear', keyFigure: null, crux: 'All clear.' }
      : { checkId, title, rag: 'Not started', keyFigure: null, crux: NOT_STARTED_CRUX };
  }
  const rag: CheckRag = open.some(i => i.severity === 'High') ? 'Open High' : 'Needs attention';
  const total = open.reduce((s, i) => s + i.amount, 0);
  const top = [...open].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.amount - a.amount)[0];
  return { checkId, title, rag, keyFigure: total > 0 ? total : null, crux: cruxLine(top) };
}

/**
 * Always one card per check, in CHECK_DEFS order.
 * `extras` is required: the caller must pass the same page-held inputs the page passes to computeCheckStatus
 * (voucher samples, TDS matrix, cash scan), or those checks show as not started.
 */
export function buildGlanceCards(verification: FullAuditVerificationSnapshot, extras: CheckStatusExtras): GlanceCard[] {
  const cc = verification?.cashCompliance;
  const cleared = cc?.queryCleared || {};
  const status = computeCheckStatus(verification, extras);
  return CHECK_DEFS.map(def => {
    if (def.id === 'expenses') return queryCard(def.id, def.title, openIssues(cc?.expenseAnalysis, 'expense', cleared), status.expenses !== 'todo');
    if (def.id === 'incomes') return queryCard(def.id, def.title, openIssues(cc?.incomeAnalysis, 'income', cleared), status.incomes !== 'todo');
    // No data entered yet: never show a clear tick for a check nobody has started
    if (status[def.id] === 'todo') return { checkId: def.id, title: def.title, rag: 'Not started', keyFigure: null, crux: NOT_STARTED_CRUX };
    if (status[def.id] === 'issue') {
      const mismatch = def.id === 'bank_26as' ? verification?.bankLoans?.form26AS_MismatchAmount || 0 : 0;
      return { checkId: def.id, title: def.title, rag: 'Needs attention', keyFigure: mismatch > 0 ? mismatch : null, crux: 'Flagged rows need review. Open the check.' };
    }
    return { checkId: def.id, title: def.title, rag: 'Clear', keyFigure: null, crux: 'All clear.' };
  });
}

/** Open High queries across 3.12 and 3.13 */
export function openHighQueryCount(verification: FullAuditVerificationSnapshot): number {
  const cc = verification?.cashCompliance;
  const cleared = cc?.queryCleared || {};
  return [
    ...openIssues(cc?.expenseAnalysis, 'expense', cleared),
    ...openIssues(cc?.incomeAnalysis, 'income', cleared)
  ].filter(i => i.severity === 'High').length;
}
