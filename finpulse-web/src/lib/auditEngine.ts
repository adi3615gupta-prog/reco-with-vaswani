import * as XLSX from 'xlsx-js-style';
import { removeAllMergesFromWorkbook } from '@/lib/excel/styles/zeroMergeGuard';
import type { TallyFinalisationData, TallyFinalisationParty } from '@/lib/tallyApi';

export interface FinalisationScrutinyObservation {
  id: string;
  partyName: string;
  category:
    | 'Cash Payment / Sec 40A(3)'
    | 'TDS Deduction Mismatch'
    | 'Transporter Sec 194C(6) Declaration'
    | 'Purchase Sec 194Q (0.1% TDS)'
    | 'Hire Charges Sec 194I(a)'
    | 'Duplicate Invoice Risk'
    | 'Payment Only (No Expense Bill)'
    | 'Vehicle Repairs Outstanding'
    | 'Small Balance Write-Off (< ₹500)'
    | 'Reclassification to Expenditure'
    | 'Double Payment / Late Credit Note';
  severity: 'High' | 'Medium' | 'Low';
  amount?: number;
  queryDescription: string;
  suggestedAction: string;
  status: 'Pending' | 'Resolved' | 'Discussed with Client';
}

// ─── Types ──────────────────────────────────────────────────────────

export interface AuditParty {
  partyName: string;
  gstin: string;
  totalOutstanding: number;
  parentGroup: 'Sundry Debtors' | 'Sundry Creditors' | 'Cash Account';
  email: string;
  phone: string;
  invoiceCount: number;
  bills?: {
    refNo: string;
    date: string;
    dueDate: string;
    amount: number;
    isDebit?: boolean;
  }[];
  isAdvancePending?: boolean;
  netBalance?: number;
  periodTxCount?: number;
}

export interface CashAuditObservation {
  date: string;
  partyName: string;
  voucherType: string;
  voucherNumber: string;
  amount: number;
  type: 'Disallowed Payment (40A(3))' | 'Loan Violation (269SS/T)' | 'Negative Cash Balance';
  severity: 'High' | 'Medium' | 'Low';
  description: string;
  recommendation: string;
  runningBalance?: number;
  /** Individual vouchers behind a grouped row, e.g. "Receipt #2". Shown on expand. */
  voucherRefs?: string[];
}

export interface ForensicObservation {
  voucherNumber?: string;
  date?: string;
  partyName?: string;
  amount?: number;
  type: 'Voucher Gap' | 'Benford Anomaly' | 'Journal Anomaly';
  severity: 'High' | 'Medium' | 'Low';
  description: string;
  recommendation: string;
}

export interface BenfordAnalysisResult {
  digit: number;
  actualCount: number;
  actualPercentage: number;
  benfordPercentage: number;
  difference: number;
  isAnomaly: boolean;
}


export interface TallyVoucherEntry {
  date: string;
  voucherType: string;
  voucherNumber: string;
  amount: number;
  isDebit: boolean;
  partyName?: string;
  counterpartyLedger?: string;
}

// ─── Calculations ───────────────────────────────────────────────────

export interface FIFOAgeingResult {
  totalOutstanding: number;
  invoiceCount: number;
  openInvoices: {
    date: string;
    voucherType: string;
    voucherNumber: string;
    amount: number;
    remaining: number;
  }[];
  netBalance: number;
  isAdvancePending: boolean;
}

/**
 * Open bills per party: charges matched against receipts/payments, oldest first (FIFO).
 * For Sundry Debtors, debits are invoices, credits are receipts/payments.
 * For Sundry Creditors, credits are invoices, debits are receipts/payments.
 */
export function computeFifoAgeing(
  vouchers: TallyVoucherEntry[],
  isDebtor: boolean
): FIFOAgeingResult {
  // Sort vouchers chronologically; charges before receipts/payments on the same day
  const sorted = [...vouchers].sort((a, b) => {
    const timeA = new Date(a.date).getTime();
    const timeB = new Date(b.date).getTime();
    if (timeA !== timeB) return timeA - timeB;
    const isChargeA = isDebtor ? a.isDebit : !a.isDebit;
    const isChargeB = isDebtor ? b.isDebit : !b.isDebit;
    if (isChargeA !== isChargeB) return isChargeA ? -1 : 1;
    return 0;
  });

  let netBalance = 0;
  let latestDate = '2025-03-31';
  let latestVchNo = 'Pending Invoice';
  let latestVchType = isDebtor ? 'Advance Receipt' : 'Advance Payment';

  if (sorted.length > 0) {
    latestDate = sorted[sorted.length - 1].date;
    latestVchNo = sorted[sorted.length - 1].voucherNumber || 'Pending Invoice';
    latestVchType = sorted[sorted.length - 1].voucherType || (isDebtor ? 'Advance Receipt' : 'Advance Payment');
  }

  sorted.forEach(v => {
    // Debits increase debtors, credits decrease. Credits increase creditors, debits decrease.
    const change = isDebtor
      ? (v.isDebit ? v.amount : -v.amount)
      : (!v.isDebit ? v.amount : -v.amount);
    netBalance += change;
  });

  const isAdvancePending = netBalance < -0.01;

  interface ChargeItem {
    date: string;
    voucherType: string;
    voucherNumber: string;
    amount: number;
    remaining: number;
  }

  const openCharges: ChargeItem[] = [];
  let paymentPool = 0;

  for (const v of sorted) {
    const isCharge = isDebtor ? v.isDebit : !v.isDebit;
    if (isCharge) {
      openCharges.push({ date: v.date, voucherType: v.voucherType, voucherNumber: v.voucherNumber, amount: v.amount, remaining: v.amount });
    } else {
      paymentPool += v.amount;
    }
  }

  // Apply receipts and payments to the oldest open invoice first
  while (paymentPool > 0.001 && openCharges.length > 0) {
    const earliest = openCharges[0];
    if (paymentPool >= earliest.remaining) {
      paymentPool -= earliest.remaining;
      openCharges.shift();
    } else {
      earliest.remaining -= paymentPool;
      paymentPool = 0;
    }
  }

  let totalOutstanding = 0;
  let openInvoices: FIFOAgeingResult['openInvoices'] = [];

  if (isAdvancePending) {
    const absOutstanding = Math.abs(netBalance);
    totalOutstanding = absOutstanding;
    openInvoices = [{
      date: latestDate,
      voucherType: latestVchType,
      voucherNumber: `${latestVchNo} (Bill Booking Pending)`,
      amount: absOutstanding,
      remaining: absOutstanding
    }];
  } else {
    openInvoices = openCharges.map(item => {
      totalOutstanding += item.remaining;
      return { ...item };
    });
  }

  return {
    totalOutstanding,
    invoiceCount: openInvoices.length,
    openInvoices,
    netBalance,
    isAdvancePending
  };
}

// ─── Mock Data Generator ────────────────────────────────────────────

export function getMockAuditData(isDebtor: boolean): AuditParty[] {
  // Demo parties show every case the screen flags: normal balances, advances, small balances, opening-only.
  const debtorDemo: AuditParty[] = [
    { partyName: "Acme Corporation Ltd", gstin: "27AAACA1234A1Z1", totalOutstanding: 2450000, parentGroup: "Sundry Debtors", email: "", phone: "", invoiceCount: 2, periodTxCount: 12, isAdvancePending: false, netBalance: 2450000,
      bills: [{ refNo: "INV-101", date: "2025-03-15", dueDate: "2025-03-15", amount: 1800000 }, { refNo: "INV-102", date: "2025-02-10", dueDate: "2025-02-10", amount: 650000 }] },
    { partyName: "Alpha Distributors", gstin: "27AAFCA5566B1Z8", totalOutstanding: -120000, parentGroup: "Sundry Debtors", email: "", phone: "", invoiceCount: 1, periodTxCount: 3, isAdvancePending: true, netBalance: -120000,
      bills: [{ refNo: "ADV-VCH-808", date: "2025-02-15", dueDate: "2025-02-15", amount: -120000 }] },
    { partyName: "Bharat Traders", gstin: "27AAECB7788C1Z2", totalOutstanding: 8500, parentGroup: "Sundry Debtors", email: "", phone: "", invoiceCount: 1, periodTxCount: 2, isAdvancePending: false, netBalance: 8500,
      bills: [{ refNo: "INV-103", date: "2025-03-01", dueDate: "2025-03-01", amount: 8500 }] },
    { partyName: "Nimbus Enterprises", gstin: "27AAGCN9900D1Z4", totalOutstanding: 250000, parentGroup: "Sundry Debtors", email: "", phone: "", invoiceCount: 1, periodTxCount: 0, isAdvancePending: false, netBalance: 250000,
      bills: [{ refNo: "Opening Bal", date: "2024-03-31", dueDate: "2024-03-31", amount: 250000 }] },
  ];
  const creditorDemo: AuditParty[] = [
    { partyName: "Sharma Steel Works", gstin: "27AAHCS1122E1Z6", totalOutstanding: 1100000, parentGroup: "Sundry Creditors", email: "", phone: "", invoiceCount: 1, periodTxCount: 9, isAdvancePending: false, netBalance: 1100000,
      bills: [{ refNo: "PUR-441", date: "2025-03-20", dueDate: "2025-03-20", amount: 1100000 }] },
    { partyName: "National Insurance Co", gstin: "27AAJCN3344F1Z0", totalOutstanding: -75000, parentGroup: "Sundry Creditors", email: "", phone: "", invoiceCount: 0, periodTxCount: 4, isAdvancePending: true, netBalance: -75000,
      bills: [] },
    { partyName: "Gupta Packaging", gstin: "27AAKCG5566G1Z8", totalOutstanding: 4200, parentGroup: "Sundry Creditors", email: "", phone: "", invoiceCount: 1, periodTxCount: 2, isAdvancePending: false, netBalance: 4200,
      bills: [{ refNo: "PUR-452", date: "2025-03-28", dueDate: "2025-03-28", amount: 4200 }] },
  ];
  return isDebtor ? debtorDemo : creditorDemo;
}

// ─── Cash Audit Engine ─────────────────────────────────────────────

/** Readable voucher reference, e.g. "Receipt #2". Tally numbers repeat across voucher types, so the type is kept. */
const voucherRef = (v: TallyVoucherEntry) => `${v.voucherType || 'Voucher'} #${v.voucherNumber || '?'}`;

export function runCashComplianceAudit(
  cashVouchers: TallyVoucherEntry[],
  loanParties: { partyName: string; parentGroup: string }[],
  openingBalance: number,
  asOnDate: string
): CashAuditObservation[] {
  const observations: CashAuditObservation[] = [];
  const loanPartyNames = new Set(loanParties.map(p => p.partyName.toUpperCase()));
  const isContra = (v: TallyVoucherEntry) => /contra/i.test(v.voucherType || '');

  // 1. Check for Sec 40A(3): Aggregate Cash payments > ₹10,000 per party per day (bank deposits via Contra are not payments)
  const dailyCashMap = new Map<string, { partyName: string; date: string; total: number; vouchers: TallyVoucherEntry[] }>();
  cashVouchers.forEach(v => {
    if (!v.isDebit && !isContra(v)) { // Cash payment (cash credited)
      const party = v.partyName || v.counterpartyLedger || (v.voucherType && !['Payment', 'Journal', 'Contra'].includes(v.voucherType) ? v.voucherType : 'Unknown Party');
      const key = `${v.date}::${party}`;
      const entry = dailyCashMap.get(key) || { partyName: party, date: v.date, total: 0, vouchers: [] };
      entry.total += v.amount;
      entry.vouchers.push(v);
      dailyCashMap.set(key, entry);
    }
  });

  dailyCashMap.forEach(group => {
    if (group.total > 10000) {
      const refs = group.vouchers.map(voucherRef);
      observations.push({
        date: group.date,
        partyName: group.partyName,
        voucherType: group.vouchers[0].voucherType,
        voucherNumber: refs.length > 1 ? `${refs.length} vouchers` : refs[0],
        voucherRefs: refs,
        amount: group.total,
        type: 'Disallowed Payment (40A(3))',
        severity: 'High',
        description: group.vouchers.length === 1
          ? `Single cash payment of ₹${group.total.toLocaleString('en-IN')} to ${group.partyName} exceeds the ₹10,000 daily limit.`
          : `Aggregate cash payments of ₹${group.total.toLocaleString('en-IN')} across ${group.vouchers.length} vouchers to ${group.partyName} on ${group.date} exceed the ₹10,000 daily limit.`,
        recommendation: 'Verify nature of expense. If disallowed, reverse expense claim for tax purposes. Prefer digital payment methods.'
      });
    }
  });

  // 2. Check for Sec 269SS/T: Loan receipts/payments of ₹20,000 or more
  const dailyReceipts = new Map<string, { partyName: string; date: string; total: number; vouchers: TallyVoucherEntry[] }>();
  cashVouchers.forEach(v => {
    const party = v.partyName || v.counterpartyLedger || '';
    if (!party || isContra(v)) return;
    const isLoan = loanPartyNames.has(party.toUpperCase());
    if (!isLoan && v.isDebit) { // non-loan cash receipt: collect for 269ST
      const key = `${v.date}::${party}`;
      const entry = dailyReceipts.get(key) || { partyName: party, date: v.date, total: 0, vouchers: [] };
      entry.total += v.amount;
      entry.vouchers.push(v);
      dailyReceipts.set(key, entry);
    }
    if (isLoan && v.amount >= 20000) {
      const isReceipt = v.isDebit; // Debit to cash is a receipt
      observations.push({
        date: v.date,
        partyName: party,
        voucherType: v.voucherType,
        voucherNumber: voucherRef(v),
        amount: v.amount,
        type: 'Loan Violation (269SS/T)',
        severity: 'High',
        description: `Cash ${isReceipt ? 'receipt from' : 'payment to'} loan account ${party} for ₹${v.amount.toLocaleString('en-IN')} exceeds the ₹20,000 limit.`,
        recommendation: 'Immediately reverse the transaction and use banking channels. This can attract a 100% penalty.'
      });
    }
  });

  // 2b. Sec 269ST: cash received from one person in a day of ₹2,00,000 or more
  dailyReceipts.forEach(group => {
    if (group.total < 200000) return;
    observations.push({
      date: group.date,
      partyName: group.partyName,
      voucherType: group.vouchers[0].voucherType,
      voucherNumber: group.vouchers.length > 1 ? `${group.vouchers.length} vouchers` : voucherRef(group.vouchers[0]),
      voucherRefs: group.vouchers.map(voucherRef),
      amount: group.total,
      type: 'Loan Violation (269SS/T)',
      severity: 'High',
      description: `Cash received from ${group.partyName} on ${group.date} totals ₹${group.total.toLocaleString('en-IN')}, at or above the ₹2,00,000 limit of Sec 269ST.`,
      recommendation: 'Receipts of ₹2 lakh or more from one person in a day must come through banking channels. Penalty under Sec 271DA equals the amount received.'
    });
  });

  // 3. Negative Cash Balance Check
  const sortedVouchers = [...cashVouchers].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  let runningBalance = openingBalance;
  const dailyBalances: { [date: string]: number } = {};

  if (sortedVouchers.length > 0) {
    const firstDate = new Date(sortedVouchers[0].date);
    firstDate.setDate(firstDate.getDate() - 1);
    dailyBalances[firstDate.toISOString().split('T')[0]] = openingBalance;
  }

  sortedVouchers.forEach(v => {
    const change = v.isDebit ? v.amount : -v.amount;
    runningBalance += change;
    dailyBalances[v.date] = runningBalance;

    if (runningBalance < -0.01) {
      // Check if we already flagged this day to avoid duplicates
      const alreadyFlagged = observations.some(obs => obs.type === 'Negative Cash Balance' && obs.date === v.date);
      if (!alreadyFlagged) {
        observations.push({
          date: v.date,
          partyName: 'Internal Books',
          voucherType: v.voucherType,
          voucherNumber: voucherRef(v),
          amount: v.amount,
          type: 'Negative Cash Balance',
          severity: 'High',
          description: `Cash-in-hand balance turned negative on this date, indicating unrecorded cash receipts or incorrect expense booking.`,
          recommendation: 'Review all transactions on this day. Identify and account for missing cash deposits or rectify any data entry errors.',
          runningBalance: runningBalance
        });
      }
    }
  });

  // Add closing balance as the last observation for tracking
  observations.push({
    date: asOnDate,
    partyName: 'CASH BOOK SUMMARY',
    voucherType: 'SYSTEM',
    voucherNumber: 'CLOSING',
    amount: runningBalance,
    type: 'Negative Cash Balance', // Use same type for filtering
    severity: 'Low',
    description: `Opening: ${openingBalance.toLocaleString('en-IN')}, Closing: ${runningBalance.toLocaleString('en-IN')}`,
    recommendation: 'Final computed cash balance.'
  });

  return observations;
}

// ─── Forensic Audit Engine ─────────────────────────────────────────

/**
 * Detects gaps in a series of voucher numbers.
 * Handles alphanumeric prefixes and numeric suffixes.
 */
export function detectVoucherNumberGaps(
  vouchers: { voucherNumber: string; voucherType?: string; isCancelled?: boolean; isOptional?: boolean }[]
): ForensicObservation[] {
  const observations: ForensicObservation[] = [];
  if (vouchers.length < 2) return [];

  // Parse voucher numbers
  const parsedVouchers = vouchers
    .map(v => {
      // Split into prefix, sequential digits, and suffix
      const match = v.voucherNumber.match(/^(.*?)(\d+)([^\d]*)$/);
      if (match) {
        return {
          series: (v.voucherType || '').toUpperCase(), // each voucher type keeps its own numbering
          prefix: match[1].toUpperCase(),
          num: parseInt(match[2], 10),
          suffix: match[3].toUpperCase(),
          original: v.voucherNumber,
          isCancelled: !!v.isCancelled,
          isOptional: !!v.isOptional
        };
      }
      return null;
    })
    .filter(v => v !== null) as {
      series: string;
      prefix: string;
      num: number;
      suffix: string;
      original: string;
      isCancelled: boolean;
      isOptional: boolean;
    }[];

  // Group by prefix + suffix
  const groups = new Map<string, typeof parsedVouchers>();
  for (const pv of parsedVouchers) {
    const key = `${pv.series}___${pv.prefix}___${pv.suffix}`;
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key)!.push(pv);
  }

  let totalGapsGenerated = 0;
  const MAX_GLOBAL_GAPS = 300;

  for (const [key, list] of groups.entries()) {
    if (list.length < 2) continue;
    if (totalGapsGenerated >= MAX_GLOBAL_GAPS) break;

    // Sort by sequential number
    const sorted = [...list].sort((a, b) => a.num - b.num);
    const min = sorted[0].num;
    const max = sorted[sorted.length - 1].num;

    const [, prefix, suffix] = key.split('___');

    const rangeSize = max - min;

    // SAFETY CHECK: If the gap range is suspiciously large (e.g. > 1000), 
    // do not loop to avoid browser crash/out-of-memory!
    if (rangeSize > 1000) {
      observations.push({
        type: 'Voucher Gap',
        severity: 'Medium',
        description: `Voucher series "${prefix}...${suffix}" has a wide numbering range (${min} to ${max}). There are potentially ${rangeSize - sorted.length} missing numbers. This usually indicates manual numbering, supplier invoice formatting, or date/numeric typos.`,
        recommendation: `Check if voucher numbering for "${prefix}...${suffix}" is set to Manual. If it is automatic, verify if there was a reset or jump in numbering.`
      });
      continue;
    }

    const activeNumbers = new Set(sorted.filter(v => !v.isCancelled).map(v => v.num));
    const cancelledNumbers = new Set(sorted.filter(v => v.isCancelled).map(v => v.num));

    for (let i = min + 1; i < max; i++) {
      if (!activeNumbers.has(i)) {
        if (totalGapsGenerated >= MAX_GLOBAL_GAPS) {
          observations.push({
            type: 'Voucher Gap',
            severity: 'Low',
            description: `Maximum display limit of ${MAX_GLOBAL_GAPS} voucher gaps reached. Skipping remaining individual gap listings.`,
            recommendation: 'Check the voucher register in Tally for numbering gaps beyond the listed items.'
          });
          break;
        }

        const isCancelled = cancelledNumbers.has(i);
        const originalNumber = `${prefix}${String(i).padStart(4, '0')}${suffix}`;

        observations.push({
          voucherNumber: originalNumber,
          type: 'Voucher Gap',
          severity: isCancelled ? 'Low' : 'High',
          description: isCancelled
            ? `Voucher number ${i} in series "${prefix}...${suffix}" is cancelled.`
            : `Missing voucher number detected in series "${prefix}...${suffix}". Number ${i} is missing between ${i - 1} and the next active voucher.`,
          recommendation: isCancelled
            ? `Legitimately cancelled voucher. Check cancelled voucher records for authorization.`
            : `Investigate why voucher ${prefix}${i}${suffix} is missing. Check for deleted, unrecorded, or skipped transactions.`,
        });
        totalGapsGenerated++;
      }
    }
  }

  return observations;
}

/**
 * Applies Benford's Law to a list of transaction amounts.
 */
export function applyBenfordsLaw(
  amounts: number[],
  maxAmountThreshold = 0
): { results: BenfordAnalysisResult[]; mad: number; conformity: string } {
  const BENFORD_DIST = [0, 30.1, 17.6, 12.5, 9.7, 7.9, 6.7, 5.8, 5.1, 4.6];
  
  // Filter out capped or invalid amounts
  let filteredAmounts = amounts.filter(a => a >= 1);
  if (maxAmountThreshold > 0) {
    filteredAmounts = filteredAmounts.filter(a => a < maxAmountThreshold);
  }

  const totalCount = filteredAmounts.length;
  const firstDigitCounts = new Array(10).fill(0);
  
  filteredAmounts.forEach(amount => {
    const str = String(amount).replace(/[^0-9]/g, '');
    const firstDigit = parseInt(str[0], 10);
    if (firstDigit > 0 && firstDigit <= 9) {
      firstDigitCounts[firstDigit]++;
    }
  });

  const results: BenfordAnalysisResult[] = [];
  let absoluteDeviationSum = 0;

  for (let i = 1; i <= 9; i++) {
    const actualPercentage = totalCount > 0 ? (firstDigitCounts[i] / totalCount) * 100 : 0;
    const benfordPercentage = BENFORD_DIST[i];
    const difference = actualPercentage - benfordPercentage;
    
    const isAnomaly = Math.abs(difference) > 2.0 && Math.abs(difference / benfordPercentage) > 0.4;
    
    results.push({
      digit: i,
      actualCount: firstDigitCounts[i],
      actualPercentage: parseFloat(actualPercentage.toFixed(2)),
      benfordPercentage,
      difference: parseFloat(difference.toFixed(2)),
      isAnomaly
    });

    absoluteDeviationSum += Math.abs((actualPercentage / 100) - (benfordPercentage / 100));
  }

  const mad = totalCount > 0 ? absoluteDeviationSum / 9 : 0;
  
  let conformity = 'Statistically Insignificant (< 500 records)';
  if (totalCount >= 500) {
    if (mad < 0.006) {
      conformity = 'Close Conformity';
    } else if (mad >= 0.006 && mad <= 0.012) {
      conformity = 'Acceptable Conformity';
    } else if (mad > 0.012 && mad <= 0.015) {
      conformity = 'Marginally Acceptable';
    } else {
      conformity = 'Nonconformity';
    }
  }

  return {
    results,
    mad: parseFloat(mad.toFixed(5)),
    conformity
  };
}

/**
 * Analyzes journal entries for unusual activity.
 */
export function analyzeJournalEntries(
  vouchers: { voucherNumber: string; date: string; narration: string; partyName: string; amount?: number; isDebit?: boolean }[],
  revenueLedgers: string[],
  expenseLedgers: string[]
): ForensicObservation[] {
  const observations: ForensicObservation[] = [];
  const revenueSet = new Set(revenueLedgers.map(l => l.toUpperCase().trim()));
  const expenseSet = new Set(expenseLedgers.map(l => l.toUpperCase().trim()));

  const HOLIDAYS = new Set([
    '01-01', // New Year
    '01-26', // Republic Day
    '05-01', // Labour Day
    '08-15', // Independence Day
    '10-02', // Gandhi Jayanti
    '12-25'  // Christmas
  ]);

  const duplicatesMap = new Map<string, typeof vouchers>();

  vouchers.forEach(v => {
    const entryDate = new Date(v.date);
    const dayOfWeek = entryDate.getDay();
    const monthDay = v.date.slice(5, 10);

    // 1. Weekend/Holiday Postings
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const isHoliday = HOLIDAYS.has(monthDay);
    if (isWeekend || isHoliday) {
      observations.push({
        voucherNumber: v.voucherNumber,
        date: v.date,
        partyName: v.partyName,
        amount: v.amount,
        type: 'Journal Anomaly',
        severity: 'Medium',
        description: `Journal entry posted on a ${isHoliday ? 'public holiday' : isWeekend ? (dayOfWeek === 0 ? 'Sunday' : 'Saturday') : 'non-working day'} (${v.date}).`,
        recommendation: 'Verify the business justification for weekend/holiday accounting entries. Ensure it is not intended to bypass weekday review processes.',
      });
    }

    // 2. Vague Narrations
    const narration = v.narration.toLowerCase();
    const vagueKeywords = [
      'being entry made', 'as per details', 'to adjust', 'entry passed for',
      'adjustment', 'as per discussion', 'error', 'difference', 'suspense'
    ];
    if (vagueKeywords.some(kw => narration.includes(kw)) && narration.length < 50) {
      observations.push({
        voucherNumber: v.voucherNumber,
        date: v.date,
        partyName: v.partyName,
        amount: v.amount,
        type: 'Journal Anomaly',
        severity: 'Low',
        description: `Vague narration found: "${v.narration}".`,
        recommendation: 'Review supporting documents for this entry. Enforce policy for detailed and specific narrations.',
      });
    }

    // 3. Unusual Revenue/Expense Debits/Credits
    if (v.amount !== undefined && v.isDebit !== undefined) {
      const partyUpper = v.partyName.toUpperCase().trim();
      const isDebit = v.isDebit;

      if (revenueSet.has(partyUpper) && isDebit) {
        observations.push({
          voucherNumber: v.voucherNumber,
          date: v.date,
          partyName: v.partyName,
          amount: v.amount,
          type: 'Journal Anomaly',
          severity: 'High',
          description: `Journal entry debited a revenue ledger '${v.partyName}' for ₹${v.amount.toLocaleString('en-IN')}. Revenue accounts should typically be credited.`,
          recommendation: 'Scrutinize this entry. Debits to revenue accounts are unusual and could indicate reversals, corrections, or manipulation.',
        });
      }

      if (expenseSet.has(partyUpper) && !isDebit) {
        observations.push({
          voucherNumber: v.voucherNumber,
          date: v.date,
          partyName: v.partyName,
          amount: v.amount,
          type: 'Journal Anomaly',
          severity: 'High',
          description: `Journal entry credited an expense ledger '${v.partyName}' for ₹${v.amount.toLocaleString('en-IN')}. Expense accounts should typically be debited.`,
          recommendation: 'Scrutinize this entry. Credits to expense accounts are abnormal and should be matched to specific credits/reversals.',
        });
      }
    }

    // 4. Round Number Transactions
    if (v.amount !== undefined && v.amount >= 1000) {
      const isRound = v.amount % 1000 === 0;
      if (isRound) {
        const legitimateKeywords = /(depreciation|provision|reserve|written|accrual|depr|amort|interest|salary|wage|tax)/i;
        if (!legitimateKeywords.test(narration)) {
          observations.push({
            voucherNumber: v.voucherNumber,
            date: v.date,
            partyName: v.partyName,
            amount: v.amount,
            type: 'Journal Anomaly',
            severity: 'Medium',
            description: `Round number transaction (₹${v.amount.toLocaleString('en-IN')}) posted with no depreciation/accrual keywords in narration.`,
            recommendation: 'Verify the calculation details for this entry. Ensure it is backed by actual invoices rather than estimates or arbitrary journals.',
          });
        }
      }
    }

    // 5. Grouping for Duplicates Check
    if (v.amount !== undefined) {
      const dupKey = `${v.date}___${v.amount}___${v.partyName.toUpperCase().trim()}`;
      if (!duplicatesMap.has(dupKey)) {
        duplicatesMap.set(dupKey, []);
      }
      duplicatesMap.get(dupKey)!.push(v);
    }
  });

  // Process Duplicates Map
  for (const [key, list] of duplicatesMap.entries()) {
    if (list.length > 1) {
      const parts = key.split('___');
      const party = list[0].partyName;
      const amt = parseFloat(parts[1]);

      list.forEach(v => {
        observations.push({
          voucherNumber: v.voucherNumber,
          date: v.date,
          partyName: v.partyName,
          amount: v.amount,
          type: 'Journal Anomaly',
          severity: 'High',
          description: `Possible duplicate entry: Same date (${v.date}), amount (₹${amt.toLocaleString('en-IN')}), and party ledger ('${party}') posted multiple times (${list.length} times).`,
          recommendation: 'Audit these vouchers to check if the transaction was recorded multiple times by error or if it was split into multiple vouchers.',
        });
      });
    }
  }

  return observations;
}

// ─── Excel Styling and Export ───────────────────────────────────────

export function exportAuditToExcel(
  debtors: AuditParty[],
  creditors: AuditParty[],
  companyName: string,
  fyEnd: string
) {
  const wb = XLSX.utils.book_new();
  const SMALL_LIMIT = 10000;

  // Balance side: positive is the normal side for both debtors (Dr) and creditors (Cr)
  const sideOf = (p: AuditParty, isDebtor: boolean) => {
    const normal = p.totalOutstanding >= 0;
    if (isDebtor) return normal ? 'Dr' : 'Cr';
    return normal ? 'Cr' : 'Dr';
  };
  const noteOf = (p: AuditParty, isDebtor: boolean) => {
    const notes: string[] = [];
    if (p.totalOutstanding < 0) notes.push(isDebtor ? 'Advance received, book pending' : 'Advance given, bill booking pending');
    if (p.totalOutstanding !== 0 && Math.abs(p.totalOutstanding) < SMALL_LIMIT) notes.push('Small balance');
    if ((p.periodTxCount ?? 0) === 0 && p.totalOutstanding !== 0) notes.push('Opening only, no transactions');
    return notes.join('; ');
  };

  const balanceSheet = (list: AuditParty[], isDebtor: boolean) => {
    const title = isDebtor ? 'Sundry Debtors' : 'Sundry Creditors';
    const aoa: (string | number)[][] = [
      [`${companyName} · ${title} · as on ${fyEnd}`],
      [],
      ['Party', 'GSTIN', 'Balance (₹)', 'Dr / Cr', 'Note'],
    ];
    list.forEach(p => aoa.push([p.partyName, p.gstin || '', Math.round(Math.abs(p.totalOutstanding)), sideOf(p, isDebtor), noteOf(p, isDebtor)]));
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 36 }, { wch: 18 }, { wch: 16 }, { wch: 10 }, { wch: 44 }];
    return ws;
  };

  const billsSheet = () => {
    const aoa: (string | number)[][] = [
      [`${companyName} · Open bills · as on ${fyEnd}`],
      [],
      ['Side', 'Party', 'Bill / Ref', 'Date', 'Amount (₹)'],
    ];
    const add = (list: AuditParty[], isDebtor: boolean) => list.forEach(p => (p.bills || []).forEach(b =>
      aoa.push([isDebtor ? 'Debtor' : 'Creditor', p.partyName, b.refNo, b.date, Math.round(b.amount)])));
    add(debtors, true);
    add(creditors, false);
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 10 }, { wch: 36 }, { wch: 24 }, { wch: 12 }, { wch: 16 }];
    return ws;
  };

  XLSX.utils.book_append_sheet(wb, balanceSheet(debtors, true), 'Debtors');
  XLSX.utils.book_append_sheet(wb, balanceSheet(creditors, false), 'Creditors');
  XLSX.utils.book_append_sheet(wb, billsSheet(), 'Open Bills');

  const filename = `${companyName.replace(/\s+/g, '_')}_Debtors_Creditors.xlsx`;
  XLSX.writeFile(wb, filename);
}

// ─── Dedicated Debtors Module Exporter ──────────────────────────────
export function exportCashComplianceToExcel(
  cashObservations: CashAuditObservation[],
  companyName: string,
  fyEnd: string,
  openingBalance: number = 0
) {
  const wb = XLSX.utils.book_new();

  const colors = {
    brandBlue: "0F172A",
    accentBlue: "0284C7",
    headerBg: "1E293B",
    totalBg: "E2E8F0",
    highRisk: "FEE2E2",
    highRiskText: "B91C1C",
    medRisk: "FEF9C3",
    medRiskText: "A16207",
    lowRisk: "DCFCE7",
    lowRiskText: "15803D"
  };

  const headerStyle = {
    fill: { fgColor: { rgb: colors.headerBg } },
    font: { name: "Inter", sz: 10, bold: true, color: { rgb: "FFFFFF" } },
    alignment: { horizontal: "center", vertical: "center" }
  };

  const titleStyle = { font: { name: "Inter", sz: 16, bold: true, color: { rgb: colors.brandBlue } } };
  const subTitleStyle = { font: { name: "Inter", sz: 10, italic: true, color: { rgb: "475569" } } };

  // Executive Dashboard
  const sec40A3Count = cashObservations.filter(o => o.type === 'Disallowed Payment (40A(3))').length;
  const sec40A3Amt = cashObservations.filter(o => o.type === 'Disallowed Payment (40A(3))').reduce((s, o) => s + o.amount, 0);
  const sec269Count = cashObservations.filter(o => o.type === 'Loan Violation (269SS/T)').length;
  const sec269Amt = cashObservations.filter(o => o.type === 'Loan Violation (269SS/T)').reduce((s, o) => s + o.amount, 0);
  const negCashCount = cashObservations.filter(o => o.type === 'Negative Cash Balance' && o.voucherNumber !== 'CLOSING').length;

  const dashboardRows = [
    [`CASH COMPLIANCE AUDIT SUMMARY — ${companyName.toUpperCase()}`],
    [`Statutory Cash Limits & Negative Cash Checks as of ${fyEnd}`],
    [],
    ["STATUTORY CASH AUDIT SUMMARY", null, null, null],
    ["Compliance Parameter", "Count / Value", "Unit", "Statutory Provision & Risk Assessment"],
    ["Sec 40A(3) Disallowed Cash Payments (>₹10k)", sec40A3Amt, "INR", `${sec40A3Count} instances flagged. Tax disallowance u/s 40A(3)`],
    ["Sec 269SS/269T Cash Loan Violations (>₹20k)", sec269Amt, "INR", `${sec269Count} instances flagged. Attracts 100% penalty u/s 271D/E`],
    ["Negative Cash Balance Days", negCashCount, "Days Flagged", negCashCount > 0 ? "CRITICAL: Cash-in-hand went negative!" : "No negative cash days detected"],
    ["Opening Cash-in-Hand Balance", openingBalance, "INR", "Starting cash book balance"]
  ];

  const wsDash = XLSX.utils.aoa_to_sheet(dashboardRows);
  wsDash["!cols"] = [{ wch: 38 }, { wch: 22 }, { wch: 18 }, { wch: 45 }];
  wsDash["A1"].s = titleStyle;
  wsDash["A2"].s = subTitleStyle;
  for (let c = 0; c < 4; c++) {
    const colChar = String.fromCharCode(65 + c);
    wsDash[`${colChar}5`].s = headerStyle;
  }

  // 40A3 Sheet
  const sec40A3Rows: any[][] = [
    [`SECTION 40A(3) CASH DISALLOWANCE LOG (> ₹10,000 DAILY LIMIT)`],
    [`Company: ${companyName} | Audit Date: ${fyEnd}`],
    [],
    ["Date", "Party / Ledger Name", "Voucher Type", "Voucher No", "Cash Amount (INR)", "Severity", "Audit Risk Note", "Recommended Action"]
  ];

  cashObservations.filter(o => o.type === 'Disallowed Payment (40A(3))').forEach(o => {
    sec40A3Rows.push([o.date, o.partyName, o.voucherType, o.voucherRefs?.join(', ') || o.voucherNumber, o.amount, o.severity, o.description, o.recommendation]);
  });

  const ws40A3 = XLSX.utils.aoa_to_sheet(sec40A3Rows);
  ws40A3["!cols"] = [{ wch: 12 }, { wch: 30 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 12 }, { wch: 50 }, { wch: 50 }];
  ws40A3["A1"].s = titleStyle;
  ws40A3["A2"].s = subTitleStyle;
  for (let c = 0; c < 8; c++) {
    ws40A3[`${String.fromCharCode(65 + c)}4`].s = headerStyle;
  }

  // Sec 269SS/T Sheet
  const sec269Rows: any[][] = [
    [`SECTION 269SS / 269T CASH LOAN VIOLATIONS LOG (> ₹20,000 LIMIT)`],
    [`Company: ${companyName} | Audit Date: ${fyEnd}`],
    [],
    ["Date", "Loan Account Name", "Voucher Type", "Voucher No", "Transaction Amount", "Severity", "Statutory Impact", "Auditor Advice"]
  ];

  cashObservations.filter(o => o.type === 'Loan Violation (269SS/T)').forEach(o => {
    sec269Rows.push([o.date, o.partyName, o.voucherType, o.voucherRefs?.join(', ') || o.voucherNumber, o.amount, o.severity, o.description, o.recommendation]);
  });

  const ws269 = XLSX.utils.aoa_to_sheet(sec269Rows);
  ws269["!cols"] = [{ wch: 12 }, { wch: 30 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 12 }, { wch: 50 }, { wch: 50 }];
  ws269["A1"].s = titleStyle;
  ws269["A2"].s = subTitleStyle;
  for (let c = 0; c < 8; c++) {
    ws269[`${String.fromCharCode(65 + c)}4`].s = headerStyle;
  }

  // Negative Cash Sheet
  const negCashRows: any[][] = [
    [`CHRONOLOGICAL CASH BALANCE & NEGATIVE CASH AUDIT LOG`],
    [`Company: ${companyName} | Audit Date: ${fyEnd}`],
    [],
    ["Date", "Voucher Type", "Voucher No", "Voucher Amount", "Running Cash Balance", "Audit Finding", "Recommendation"]
  ];

  cashObservations.filter(o => o.type === 'Negative Cash Balance').forEach(o => {
    negCashRows.push([o.date, o.voucherType, o.voucherNumber, o.amount, o.runningBalance, o.description, o.recommendation]);
  });

  const wsNeg = XLSX.utils.aoa_to_sheet(negCashRows);
  wsNeg["!cols"] = [{ wch: 12 }, { wch: 20 }, { wch: 18 }, { wch: 16 }, { wch: 20 }, { wch: 50 }, { wch: 50 }];
  wsNeg["A1"].s = titleStyle;
  wsNeg["A2"].s = subTitleStyle;
  for (let c = 0; c < 7; c++) {
    wsNeg[`${String.fromCharCode(65 + c)}4`].s = headerStyle;
  }

  XLSX.utils.book_append_sheet(wb, wsDash, "Cash Executive Dashboard");
  XLSX.utils.book_append_sheet(wb, ws40A3, "Sec 40A(3) Disallowances");
  XLSX.utils.book_append_sheet(wb, ws269, "Sec 269SS-269T Loan Violations");
  XLSX.utils.book_append_sheet(wb, wsNeg, "Negative Cash Walk Log");

  XLSX.writeFile(wb, `${companyName.replace(/\s+/g, '_')}_Cash_Compliance_Audit.xlsx`);
}

// ─── Dedicated Forensic Audit Exporter ───────────────────────────────
export function exportForensicAuditToExcel(
  benfordResults: BenfordAnalysisResult[],
  gapObservations: ForensicObservation[],
  journalAnomalies: ForensicObservation[],
  companyName: string,
  fyEnd: string
) {
  const wb = XLSX.utils.book_new();

  const colors = {
    brandBlue: "0F172A",
    headerBg: "1E293B",
    highRisk: "FEE2E2",
    highRiskText: "B91C1C",
    medRisk: "FEF9C3",
    lowRisk: "DCFCE7"
  };

  const headerStyle = {
    fill: { fgColor: { rgb: colors.headerBg } },
    font: { name: "Inter", sz: 10, bold: true, color: { rgb: "FFFFFF" } },
    alignment: { horizontal: "center", vertical: "center" }
  };

  const titleStyle = { font: { name: "Inter", sz: 16, bold: true, color: { rgb: colors.brandBlue } } };
  const subTitleStyle = { font: { name: "Inter", sz: 10, italic: true, color: { rgb: "475569" } } };

  // 1. Summary Sheet
  const summaryRows = [
    [`FORENSIC AUDIT & FRAUD DETECTION SUMMARY — ${companyName.toUpperCase()}`],
    [`Benford's Law, Sequence Gap & Journal Anomaly Scan as of ${fyEnd}`],
    [],
    ["FORENSIC INDICATORS OVERVIEW", null, null, null],
    ["Analysis Module", "Flagged Count", "Primary Anomaly Category", "Auditor Action Summary"],
    ["Benford's First-Digit Test", benfordResults.filter(b => b.isAnomaly).length, "Statistical Digit Spike", "Examine flagged leading digits for split vouchers or round totals"],
    ["Voucher Sequence Gap Scan", gapObservations.length, "Missing / Jumped Voucher Nos", "Verify potential deleted transactions or unrecorded sales/purchases"],
    ["Journal Entry Anomalies", journalAnomalies.length, "High Risk Postings", "Review round sum journals, holiday postings, or direct equity debits"]
  ];

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary["!cols"] = [{ wch: 30 }, { wch: 16 }, { wch: 28 }, { wch: 55 }];
  wsSummary["A1"].s = titleStyle;
  wsSummary["A2"].s = subTitleStyle;
  for (let c = 0; c < 4; c++) {
    wsSummary[`${String.fromCharCode(65 + c)}5`].s = headerStyle;
  }

  // 2. Benford Sheet
  const benfordRows: any[][] = [
    [`BENFORD'S LAW FIRST-DIGIT DISTRIBUTION AUDIT`],
    [`Company: ${companyName} | Target Curve vs Actual Frequency`],
    [],
    ["Leading Digit (1-9)", "Actual Count", "Actual %", "Benford Target %", "Variance %", "Anomaly Status"]
  ];

  benfordResults.forEach(b => {
    benfordRows.push([
      b.digit,
      b.actualCount,
      (b.actualPercentage / 100).toLocaleString(undefined, { style: 'percent', minimumFractionDigits: 1 }),
      (b.benfordPercentage / 100).toLocaleString(undefined, { style: 'percent', minimumFractionDigits: 1 }),
      (b.difference / 100).toLocaleString(undefined, { style: 'percent', minimumFractionDigits: 1 }),
      b.isAnomaly ? "STATISTICAL ANOMALY DETECTED" : "Normal Distribution"
    ]);
  });

  const wsBenford = XLSX.utils.aoa_to_sheet(benfordRows);
  wsBenford["!cols"] = [{ wch: 20 }, { wch: 16 }, { wch: 16 }, { wch: 18 }, { wch: 16 }, { wch: 30 }];
  wsBenford["A1"].s = titleStyle;
  wsBenford["A2"].s = subTitleStyle;
  for (let c = 0; c < 6; c++) {
    wsBenford[`${String.fromCharCode(65 + c)}4`].s = headerStyle;
  }

  // 3. Voucher Gaps Sheet
  const gapRows: any[][] = [
    [`VOUCHER NUMBER SEQUENCE GAP LOG`],
    [`Company: ${companyName}`],
    [],
    ["Missing Voucher / Gap Ref", "Severity", "Audit Risk Finding", "Auditor Recommendation"]
  ];

  gapObservations.forEach(g => {
    gapRows.push([
      g.description,
      g.severity,
      g.description,
      g.recommendation
    ]);
  });

  const wsGaps = XLSX.utils.aoa_to_sheet(gapRows);
  wsGaps["!cols"] = [{ wch: 35 }, { wch: 12 }, { wch: 50 }, { wch: 50 }];
  wsGaps["A1"].s = titleStyle;
  wsGaps["A2"].s = subTitleStyle;
  for (let c = 0; c < 4; c++) {
    wsGaps[`${String.fromCharCode(65 + c)}4`].s = headerStyle;
  }

  // 4. Journal Anomalies Sheet
  const journalRows: any[][] = [
    [`JOURNAL ENTRY HIGH-RISK ANOMALY LOG`],
    [`Company: ${companyName}`],
    [],
    ["Date", "Voucher Number", "Account / Ledger", "Amount (INR)", "Severity", "Anomaly Finding", "Recommended Auditor Verification"]
  ];

  journalAnomalies.forEach(j => {
    journalRows.push([
      j.date || '-',
      j.voucherNumber || '-',
      j.partyName || '-',
      j.amount || 0,
      j.severity,
      j.description,
      j.recommendation
    ]);
  });

  const wsJournal = XLSX.utils.aoa_to_sheet(journalRows);
  wsJournal["!cols"] = [{ wch: 12 }, { wch: 18 }, { wch: 28 }, { wch: 18 }, { wch: 12 }, { wch: 50 }, { wch: 50 }];
  wsJournal["A1"].s = titleStyle;
  wsJournal["A2"].s = subTitleStyle;
  for (let c = 0; c < 7; c++) {
    wsJournal[`${String.fromCharCode(65 + c)}4`].s = headerStyle;
  }

  XLSX.utils.book_append_sheet(wb, wsSummary, "Forensic Executive Summary");
  XLSX.utils.book_append_sheet(wb, wsBenford, "Benford First-Digit Test");
  XLSX.utils.book_append_sheet(wb, wsGaps, "Voucher Sequence Gaps");
  XLSX.utils.book_append_sheet(wb, wsJournal, "Journal Entry Anomalies");

  XLSX.writeFile(wb, `${companyName.replace(/\s+/g, '_')}_Forensic_Fraud_Audit.xlsx`);
}

// ─── Excel File Upload Parser ───────────────────────────────────────

export function parseExcelOutstandingReport(sheetData: any[][]): AuditParty[] {
  // Attempt to find column indexes from headers
  let headerRowIndex = -1;
  let nameCol = -1;
  let gstinCol = -1;
  let outstandingCol = -1;

  for (let r = 0; r < Math.min(sheetData.length, 15); r++) {
    const row = sheetData[r] || [];
    const normalized = row.map(cell => String(cell || '').toUpperCase().trim());

    const hasParty = normalized.some(c => c.includes("PARTY") || c.includes("LEDGER") || c.includes("CUSTOMER") || c.includes("VENDOR") || c.includes("NAME"));
    const hasBalance = normalized.some(c => c.includes("BALANCE") || c.includes("OUTSTANDING") || c.includes("AMOUNT") || c.includes("CL. BAL"));

    if (hasParty && hasBalance) {
      headerRowIndex = r;
      row.forEach((cell, idx) => {
        const text = String(cell || '').toUpperCase().trim();
        if (text.includes("PARTY") || text.includes("LEDGER") || text.includes("CUSTOMER") || text.includes("VENDOR") || text.includes("NAME")) {
          nameCol = idx;
        } else if (text.includes("GSTIN") || text.includes("GST ID")) {
          gstinCol = idx;
        } else if (text.includes("OUTSTANDING") || text.includes("BALANCE") || text.includes("AMOUNT") || text.includes("CL. BAL")) {
          outstandingCol = idx;
        }
      });
      break;
    }
  }

  // If we couldn't identify the columns, fallback to column index guessing:
  if (nameCol === -1) nameCol = 0;
  if (outstandingCol === -1) outstandingCol = 2;

  const results: AuditParty[] = [];

  const safeVal = (v: any): number => {
    if (v === null || v === undefined) return 0;
    if (typeof v === 'number') return v;
    const clean = String(v).replace(/[₹,\s]/g, '').trim();
    const num = parseFloat(clean);
    return isNaN(num) ? 0 : num;
  };

  const startRow = headerRowIndex !== -1 ? headerRowIndex + 1 : 1;

  for (let r = startRow; r < sheetData.length; r++) {
    const row = sheetData[r] || [];
    const partyName = String(row[nameCol] || '').trim();
    if (!partyName || partyName.toLowerCase() === 'total' || partyName.toLowerCase().includes('grand total') || partyName.toUpperCase() === 'PARTY NAME') {
      continue;
    }

    const gstin = gstinCol !== -1 ? String(row[gstinCol] || '').trim().toUpperCase() : '';
    const totalOutstanding = safeVal(row[outstandingCol]);
    if (totalOutstanding === 0 && !row.some((val, idx) => idx > nameCol && typeof val === 'number' && val > 0)) {
      continue;
    }

    results.push({
      partyName,
      gstin,
      totalOutstanding,
      parentGroup: "Sundry Debtors", // Default
      email: "",
      phone: "",
      invoiceCount: 0
    });
  }

  return results;
}

// ─── Direct Expense Auditor Engine ─────────────────────────────────

export interface DirectExpenseObservation {
  date: string;
  ledgerName: string;
  voucherType: string;
  voucherNumber: string;
  paymentLedger: string;
  amount: number;
  riskLevel: 'High' | 'Medium' | 'Low';
  description: string;
  recommendation: string;
}

export interface DirectExpenseLedgerSummary {
  ledgerName: string;
  parentGroup: string;
  directPaymentAmount: number;
  transactionCount: number;
  riskProfile: 'Low' | 'Medium' | 'High';
}

export interface DirectExpenseAuditResult {
  observations: DirectExpenseObservation[];
  ledgerSummaries: DirectExpenseLedgerSummary[];
  totalAuditedExpenses: number;
  totalBypassedAmount: number;
  bypassedPercentage: number;
  highRiskCount: number;
}

export function runDirectExpenseAudit(
  allVouchersList: { ledgerName: string; date: string; voucherType: string; voucherNumber: string; amount: number; isDebit: boolean }[],
  ledgerParentMap: Map<string, string>,
  groupParentMap: Map<string, string>
): DirectExpenseAuditResult {
  // Helper to trace parent group hierarchy
  const getLedgerHierarchy = (ledgerName: string): string[] => {
    const ledgerKey = ledgerName.toUpperCase().trim();
    const parentGroup = ledgerParentMap.get(ledgerKey);
    if (!parentGroup) return [];

    const path: string[] = [parentGroup.toUpperCase()];
    const visited = new Set<string>([parentGroup.toUpperCase()]);
    let current = parentGroup.toUpperCase();

    while (current) {
      const parent = groupParentMap.get(current);
      if (!parent) break;
      const parentUpper = parent.toUpperCase();
      if (visited.has(parentUpper)) break;
      path.push(parentUpper);
      visited.add(parentUpper);
      current = parentUpper;
    }
    return path;
  };

  const belongsToGroup = (ledgerName: string, targetGroups: string[]): boolean => {
    const hierarchy = getLedgerHierarchy(ledgerName);
    const upperTargets = targetGroups.map(g => g.toUpperCase().trim());
    return hierarchy.some(g => upperTargets.includes(g));
  };

  // Group ledger entries by Voucher. Key: date + "_" + voucherType + "_" + voucherNumber
  const vchGroups = new Map<string, {
    date: string;
    voucherType: string;
    voucherNumber: string;
    entries: { ledgerName: string; amount: number; isDebit: boolean }[];
  }>();

  allVouchersList.forEach(entry => {
    const key = `${entry.date}_${entry.voucherType}_${entry.voucherNumber || 'AUTO'}`;
    if (!vchGroups.has(key)) {
      vchGroups.set(key, {
        date: entry.date,
        voucherType: entry.voucherType,
        voucherNumber: entry.voucherNumber,
        entries: []
      });
    }
    vchGroups.get(key)!.entries.push({
      ledgerName: entry.ledgerName,
      amount: entry.amount,
      isDebit: entry.isDebit
    });
  });

  const observations: DirectExpenseObservation[] = [];
  const ledgerSummaryMap = new Map<string, {
    ledgerName: string;
    parentGroup: string;
    directPaymentAmount: number;
    transactionCount: number;
    highCount: number;
    medCount: number;
  }>();

  let totalAuditedExpenses = 0;
  let totalBypassedAmount = 0;

  const expenseGroups = ['DIRECT EXPENSES', 'INDIRECT EXPENSES', 'DIRECT EXPENSE', 'INDIRECT EXPENSE', 'EXPENSES (DIRECT)', 'EXPENSES (INDIRECT)', 'EXPENSE'];
  const cashBankGroups = ['BANK ACCOUNTS', 'CASH-IN-HAND', 'BANK ACCOUNT', 'CASH IN HAND', 'CASH', 'BANK'];
  const creditorGroups = ['SUNDRY CREDITORS', 'SUNDRY CREDITOR', 'CREDITORS'];

  vchGroups.forEach(vch => {
    let hasExpenseDebit = false;
    let hasCashBankCredit = false;
    let hasCreditorEntry = false;

    const expenseDebits: { ledgerName: string; amount: number }[] = [];
    const cashBankCredits: { ledgerName: string; amount: number }[] = [];

    vch.entries.forEach(entry => {
      const isExpense = belongsToGroup(entry.ledgerName, expenseGroups);
      const isCashBank = belongsToGroup(entry.ledgerName, cashBankGroups);
      const isCreditor = belongsToGroup(entry.ledgerName, creditorGroups);

      if (isExpense && entry.isDebit) {
        hasExpenseDebit = true;
        expenseDebits.push({ ledgerName: entry.ledgerName, amount: entry.amount });
        totalAuditedExpenses += entry.amount;
      }
      if (isCashBank && !entry.isDebit) {
        hasCashBankCredit = true;
        cashBankCredits.push({ ledgerName: entry.ledgerName, amount: entry.amount });
      }
      if (isCreditor) {
        hasCreditorEntry = true;
      }
    });

    if (hasExpenseDebit && hasCashBankCredit && !hasCreditorEntry) {
      expenseDebits.forEach(exp => {
        totalBypassedAmount += exp.amount;

        const payLedger = cashBankCredits.map(c => c.ledgerName).join(', ') || 'Cash/Bank A/c';
        const isCash = cashBankCredits.some(c => belongsToGroup(c.ledgerName, ['CASH-IN-HAND', 'CASH']));

        let riskLevel: 'High' | 'Medium' | 'Low' = 'Low';
        let description = '';
        let recommendation = '';

        if (isCash && exp.amount > 10000) {
          riskLevel = 'High';
          description = `Direct Cash payment of ₹${exp.amount.toLocaleString('en-IN')} debited directly to ${exp.ledgerName} without creating a creditor. Exceeds the statutory limit of ₹10,000 u/s 40A(3).`;
          recommendation = `Deduction disallowance risk! Review transaction details. Retrospectively adjust expense or file disallowance in tax audit report. Prefer bank transfers.`;
        } else if (exp.amount > 50000) {
          riskLevel = 'High';
          description = `Direct payment of ₹${exp.amount.toLocaleString('en-IN')} to ${exp.ledgerName} bypassing Creditors. High value transaction exceeds ₹50,000 threshold without ledger audit tracking.`;
          recommendation = `Internal control gap. Establish credit register details for this vendor to ensure proper MSME classification and TDS calculations u/s 194C / 194J.`;
        } else if (exp.amount >= 10000) {
          riskLevel = 'Medium';
          description = `Direct payment of ₹${exp.amount.toLocaleString('en-IN')} to ${exp.ledgerName} bypassing Creditors. Substantial amount paid directly.`;
          recommendation = `Ensure invoice documentation matches payment voucher. Verify if TDS or MSME disclosures apply.`;
        } else {
          riskLevel = 'Low';
          description = `Direct micro-payment of ₹${exp.amount.toLocaleString('en-IN')} to ${exp.ledgerName} bypassing Creditors. Small value expenditure.`;
          recommendation = `Acceptable micro-payment. Verify standard bill receipts exist.`;
        }

        observations.push({
          date: vch.date,
          ledgerName: exp.ledgerName,
          voucherType: vch.voucherType,
          voucherNumber: vch.voucherNumber || 'AUTO',
          paymentLedger: payLedger,
          amount: exp.amount,
          riskLevel,
          description,
          recommendation
        });

        const ledgerKey = exp.ledgerName.toUpperCase().trim();
        if (!ledgerSummaryMap.has(ledgerKey)) {
          const parentGroup = ledgerParentMap.get(ledgerKey) || 'Indirect Expenses';
          ledgerSummaryMap.set(ledgerKey, {
            ledgerName: exp.ledgerName,
            parentGroup,
            directPaymentAmount: 0,
            transactionCount: 0,
            highCount: 0,
            medCount: 0
          });
        }
        const summ = ledgerSummaryMap.get(ledgerKey)!;
        summ.directPaymentAmount += exp.amount;
        summ.transactionCount += 1;
        if (riskLevel === 'High') summ.highCount += 1;
        if (riskLevel === 'Medium') summ.medCount += 1;
      });
    }
  });

  const ledgerSummaries: DirectExpenseLedgerSummary[] = Array.from(ledgerSummaryMap.values()).map(s => {
    let riskProfile: 'Low' | 'Medium' | 'High' = 'Low';
    if (s.highCount > 0) {
      riskProfile = 'High';
    } else if (s.medCount > 0) {
      riskProfile = 'Medium';
    }
    return {
      ledgerName: s.ledgerName,
      parentGroup: s.parentGroup,
      directPaymentAmount: s.directPaymentAmount,
      transactionCount: s.transactionCount,
      riskProfile
    };
  }).sort((a, b) => b.directPaymentAmount - a.directPaymentAmount);

  const highRiskCount = observations.filter(o => o.riskLevel === 'High').length;
  const bypassedPercentage = totalAuditedExpenses > 0 ? (totalBypassedAmount / totalAuditedExpenses) * 100 : 0;

  return {
    observations,
    ledgerSummaries,
    totalAuditedExpenses,
    totalBypassedAmount,
    bypassedPercentage,
    highRiskCount
  };
}

export function exportDirectExpensesToExcel(
  observations: DirectExpenseObservation[],
  ledgerSummaries: DirectExpenseLedgerSummary[],
  totalAuditedExpenses: number,
  totalBypassedAmount: number,
  bypassedPercentage: number,
  companyName: string,
  fyPeriod: string
) {
  const wb = XLSX.utils.book_new();

  const colors = {
    brandBlue: "0F172A",
    accentBlue: "0284C7",
    headerBg: "1E293B",
    zebraBg: "F8FAFC",
    totalBg: "E2E8F0",
    lowRisk: "DCFCE7",
    lowRiskText: "15803D",
    medRisk: "FEF9C3",
    medRiskText: "A16207",
    highRisk: "FEE2E2",
    highRiskText: "B91C1C",
  };

  const borderThin = {
    top: { style: "thin", color: { rgb: "E2E8F0" } },
    bottom: { style: "thin", color: { rgb: "E2E8F0" } },
    left: { style: "thin", color: { rgb: "E2E8F0" } },
    right: { style: "thin", color: { rgb: "E2E8F0" } },
  };

  const headerStyle = {
    fill: { fgColor: { rgb: colors.headerBg } },
    font: { name: "Inter", sz: 10, bold: true, color: { rgb: "FFFFFF" } },
    alignment: { horizontal: "center", vertical: "center", wrapText: true },
    border: borderThin,
  };

  const cellStyle = {
    font: { name: "Inter", sz: 9 },
    border: borderThin,
    alignment: { vertical: "center" }
  };

  const currencyStyle = {
    ...cellStyle,
    alignment: { horizontal: "right", vertical: "center" },
    numFmt: "₹#,##,##0"
  };

  const titleStyle = {
    font: { name: "Inter", sz: 16, bold: true, color: { rgb: colors.brandBlue } },
    alignment: { horizontal: "left" },
  };

  const subTitleStyle = {
    font: { name: "Inter", sz: 10, italic: true, color: { rgb: "475569" } },
    alignment: { horizontal: "left" },
  };

  // 1. Dashboard Tab
  const buildDashboardSheet = () => {
    const data: any[][] = [
      [companyName.toUpperCase() + " - DIRECT EXPENSE AUDIT SUMMARY", null, null, null],
      [`Bypassed Creditors & Internal Controls Audit - Period: ${fyPeriod}`, null, null, null],
      [],
      ["AUDIT KEY PERFORMANCE INDICATORS", null, null, null],
      ["Metric Description", "Value", "Benchmark / Status", "Auditor Assessment Note"],
      ["Total Audited Expenses", totalAuditedExpenses, "INR", "Total Direct & Indirect Expense debits audited"],
      ["Creditor-Bypassed Expense Payments", totalBypassedAmount, "INR", "Expenses paid directly to Cash/Bank without vendor ledgers"],
      ["Internal Control Bypass Ratio", bypassedPercentage / 100, "Percentage", "Percentage of expense volume bypassing creditor ledger (Target < 15%)"],
      ["Total Flagged Vouchers", observations.length, "Count", "Total individual voucher instances flagged"],
      ["High-Risk Statutory Violations", observations.filter(o => o.riskLevel === 'High').length, "Count", "Vouchers violating Sec 40A(3) or > ₹50,000 threshold"],
      [],
      ["STATUTORY COMPLIANCE RECOMMENDATIONS", null, null, null],
      ["Risk Category", "Audit Recommendation", "Statutory Provisions", "Action Urgency"],
      ["Section 40A(3) Cash Violations", "Avoid cash payments exceeding ₹10,000 daily to a single person. All such expenses will be disallowed in tax computations.", "Sec 40A(3) of IT Act, 1961", "CRITICAL - Adjust Disallowance"],
      ["MSME & Vendor Compliance", "High-value direct payments bypass vendor ledger setups, risking MSME dues reporting compliance and outstanding disclosures.", "MSMED Act, 2006", "HIGH - Review Ledgers"],
      ["TDS Statutory Deduction", "Direct bank debits for Professional/Contractor charges risk escaping TDS auditing. Ensure TDS u/s 194C/J is deducted correctly.", "Chapter XVII-B of IT Act", "HIGH - Run TDS Reconciliation"]
    ];

    const ws = XLSX.utils.aoa_to_sheet(data);

    ws["A1"].s = titleStyle;
    ws["A2"].s = subTitleStyle;
    ws["A4"].s = { font: { name: "Inter", sz: 11, bold: true, color: { rgb: colors.accentBlue } } };
    ws["A12"].s = { font: { name: "Inter", sz: 11, bold: true, color: { rgb: colors.accentBlue } } };

    for (let c = 0; c < 4; c++) {
      const colChar = String.fromCharCode(65 + c);
      ws[`${colChar}5`].s = headerStyle;
      ws[`${colChar}13`].s = headerStyle;
    }

    for (let r = 6; r <= 10; r++) {
      ws[`A${r}`].s = { ...cellStyle, font: { name: "Inter", sz: 9, bold: true } };
      ws[`B${r}`].s = r === 8 ? { ...cellStyle, numFmt: "0.0%" } : (r === 9 || r === 10 ? { ...cellStyle, numFmt: "#,##0" } : currencyStyle);
      ws[`C${r}`].s = cellStyle;
      ws[`D${r}`].s = cellStyle;
    }

    for (let r = 14; r <= 16; r++) {
      ws[`A${r}`].s = { ...cellStyle, font: { name: "Inter", sz: 9, bold: true }, fill: { fgColor: { rgb: r === 14 ? colors.highRisk : colors.medRisk } } };
      ws[`B${r}`].s = { ...cellStyle, alignment: { wrapText: true } };
      ws[`C${r}`].s = cellStyle;
      ws[`D${r}`].s = { ...cellStyle, font: { name: "Inter", sz: 9, bold: true, color: { rgb: r === 14 ? colors.highRiskText : colors.medRiskText } } };
    }

    ws["!cols"] = [{ wch: 35 }, { wch: 20 }, { wch: 25 }, { wch: 60 }];
    return ws;
  };

  const buildLedgerSheet = () => {
    const data: any[][] = [
      [companyName.toUpperCase() + " - LEDGER-WISE DIRECT PAYMENT SUMMARY", null, null, null, null],
      ["Summarized analysis of expense accounts debited directly without sundry creditors", null, null, null, null],
      [],
      ["Expense Ledger Name", "Account Group", "Direct Paid Amount (INR)", "Voucher Count", "Risk Level"]
    ];

    ledgerSummaries.forEach(s => {
      data.push([
        s.ledgerName,
        s.parentGroup,
        s.directPaymentAmount,
        s.transactionCount,
        s.riskProfile
      ]);
    });

    const totRow = ledgerSummaries.length + 5;
    data.push([
      "GRAND TOTAL",
      "",
      { f: `=SUM(C5:C${totRow - 1})` },
      { f: `=SUM(D5:D${totRow - 1})` },
      ""
    ]);

    const ws = XLSX.utils.aoa_to_sheet(data);

    ws["A1"].s = titleStyle;
    ws["A2"].s = subTitleStyle;

    for (let c = 0; c < 5; c++) {
      const colChar = String.fromCharCode(65 + c);
      ws[`${colChar}4`].s = headerStyle;
    }

    for (let i = 0; i < ledgerSummaries.length; i++) {
      const r = i + 5;
      ws[`A${r}`].s = { ...cellStyle, font: { name: "Inter", sz: 9, bold: true } };
      ws[`B${r}`].s = cellStyle;
      ws[`C${r}`].s = currencyStyle;
      ws[`D${r}`].s = { ...cellStyle, alignment: { horizontal: "right" } };

      const risk = ledgerSummaries[i].riskProfile;
      const isHigh = risk === 'High';
      const isMed = risk === 'Medium';
      ws[`E${r}`].s = {
        ...cellStyle,
        font: { name: "Inter", sz: 9, bold: true, color: { rgb: isHigh ? colors.highRiskText : (isMed ? colors.medRiskText : colors.lowRiskText) } },
        fill: { fgColor: { rgb: isHigh ? colors.highRisk : (isMed ? colors.medRisk : colors.lowRisk) } },
        alignment: { horizontal: "center" }
      };
    }

    ws[`A${totRow}`].s = { ...cellStyle, font: { name: "Inter", sz: 9, bold: true }, fill: { fgColor: { rgb: colors.totalBg } } };
    ws[`B${totRow}`].s = { ...cellStyle, fill: { fgColor: { rgb: colors.totalBg } } };
    ws[`C${totRow}`].s = { ...currencyStyle, font: { name: "Inter", sz: 9, bold: true }, fill: { fgColor: { rgb: colors.totalBg } } };
    ws[`D${totRow}`].s = { ...cellStyle, alignment: { horizontal: "right" }, font: { name: "Inter", sz: 9, bold: true }, fill: { fgColor: { rgb: colors.totalBg } } };
    ws[`E${totRow}`].s = { ...cellStyle, fill: { fgColor: { rgb: colors.totalBg } } };

    ws["!cols"] = [{ wch: 30 }, { wch: 22 }, { wch: 22 }, { wch: 15 }, { wch: 15 }];
    return ws;
  };

  const buildDetailSheet = () => {
    const data: any[][] = [
      [companyName.toUpperCase() + " - FLAGGED DIRECT PAYMENT AUDIT LEDGER", null, null, null, null, null, null, null, null],
      ["Chronological ledger list of all expenses direct paid bypassing Sundry Creditors", null, null, null, null, null, null, null, null],
      [],
      ["Date", "Expense Ledger", "Voucher Type", "Voucher Number", "Bank/Cash Ledger", "Paid Amount (INR)", "Risk Level", "Audit Issue", "Auditor Recommendation"]
    ];

    observations.forEach(o => {
      data.push([
        o.date,
        o.ledgerName,
        o.voucherType,
        o.voucherNumber,
        o.paymentLedger,
        o.amount,
        o.riskLevel,
        o.description,
        o.recommendation
      ]);
    });

    const ws = XLSX.utils.aoa_to_sheet(data);

    ws["A1"].s = titleStyle;
    ws["A2"].s = subTitleStyle;

    for (let c = 0; c < 9; c++) {
      const colChar = String.fromCharCode(65 + c);
      ws[`${colChar}4`].s = headerStyle;
    }

    for (let i = 0; i < observations.length; i++) {
      const r = i + 5;
      ws[`A${r}`].s = { ...cellStyle, alignment: { horizontal: "center" } };
      ws[`B${r}`].s = { ...cellStyle, font: { name: "Inter", sz: 9, bold: true } };
      ws[`C${r}`].s = cellStyle;
      ws[`D${r}`].s = cellStyle;
      ws[`E${r}`].s = cellStyle;
      ws[`F${r}`].s = currencyStyle;

      const risk = observations[i].riskLevel;
      const isHigh = risk === 'High';
      const isMed = risk === 'Medium';
      ws[`G${r}`].s = {
        ...cellStyle,
        font: { name: "Inter", sz: 9, bold: true, color: { rgb: isHigh ? colors.highRiskText : (isMed ? colors.medRiskText : colors.lowRiskText) } },
        fill: { fgColor: { rgb: isHigh ? colors.highRisk : (isMed ? colors.medRisk : colors.lowRisk) } },
        alignment: { horizontal: "center" }
      };

      ws[`H${r}`].s = { ...cellStyle, alignment: { wrapText: true } };
      ws[`I${r}`].s = { ...cellStyle, alignment: { wrapText: true } };
    }

    ws["!cols"] = [
      { wch: 12 },
      { wch: 25 },
      { wch: 15 },
      { wch: 18 },
      { wch: 20 },
      { wch: 20 },
      { wch: 12 },
      { wch: 50 },
      { wch: 50 }
    ];

    return ws;
  };

  XLSX.utils.book_append_sheet(wb, buildDashboardSheet(), "Executive Dashboard");
  XLSX.utils.book_append_sheet(wb, buildLedgerSheet(), "Ledger Summary");
  XLSX.utils.book_append_sheet(wb, buildDetailSheet(), "Audit Log");

  XLSX.writeFile(wb, `${companyName.replace(/[^a-zA-Z0-9]/g, '_')}_Direct_Expense_Audit.xlsx`);
}

// ============================================================================
// --- SA 530 AUDIT SAMPLING & VOUCHER WORKING PAPERS ---
// ============================================================================

export interface SampleItem {
  id: string; // unique transaction key
  date: string;
  voucherType: string;
  voucherNumber: string;
  ledgerName: string;
  amount: number;
  isDebit: boolean;
  stratum?: string; // High / Medium / Low
}

export interface SamplingConfig {
  method: 'high-value' | 'random' | 'systematic' | 'stratified';
  highValueThreshold?: number;
  randomCount?: number;
  systematicInterval?: number;
  stratifiedPercentHigh?: number; // e.g. 50%
  stratifiedPercentMedium?: number; // e.g. 15%
  stratifiedPercentLow?: number; // e.g. 5%
}

export interface AuditVoucherWorkingPaper {
  sampleId: string;
  verificationStatus: 'Unverified' | 'Verified' | 'Document Missing' | 'Query Raised';
  auditorRemarks: string;
  verifiedBy?: string;
  verificationDate?: string;
}

/**
 * Filter and extract vouchers matching the sampling parameters
 */
export function runAuditSampling(vouchers: { ledgerName: string; date: string; voucherType: string; voucherNumber: string; amount: number; isDebit: boolean }[], config: SamplingConfig): SampleItem[] {
  if (!vouchers || vouchers.length === 0) return [];

  // Population = vouchers, not ledger lines: lines of one voucher share date + type + number.
  // Voucher value = its debit total (or its biggest line when only one side is given); ledger shown = biggest line.
  const byVoucher = new Map<string, SampleItem & { top: number }>();
  vouchers.forEach(v => {
    const key = `${v.date}_${v.voucherType}_${v.voucherNumber}`;
    const amt = Math.abs(v.amount);
    let item = byVoucher.get(key);
    if (!item) {
      item = { id: key, date: v.date, voucherType: v.voucherType, voucherNumber: v.voucherNumber, ledgerName: v.ledgerName, amount: 0, isDebit: v.isDebit, top: -1 };
      byVoucher.set(key, item);
    }
    if (v.isDebit) item.amount += amt;
    if (amt > item.top) { item.top = amt; item.ledgerName = v.ledgerName; item.isDebit = v.isDebit; }
  });
  const pool: SampleItem[] = [...byVoucher.values()].map(({ top, ...item }) => ({ ...item, amount: Math.max(item.amount, top) }));

  switch (config.method) {
    case 'high-value': {
      const threshold = config.highValueThreshold ?? 100000;
      return pool.filter(item => item.amount >= threshold);
    }

    case 'random': {
      const count = config.randomCount ?? 30;
      if (pool.length <= count) return [...pool];
      // Seeded shuffle (mulberry32): a real random draw, and the same pool gives the same sample for saved papers
      const sorted = [...pool].sort((a, b) => a.id.localeCompare(b.id));
      let seed = sorted.length * 2654435761;
      const rand = () => {
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      for (let i = sorted.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
      }
      return sorted.slice(0, count);
    }

    case 'systematic': {
      const interval = config.systematicInterval ?? 10;
      const sorted = [...pool].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
      const sampled: SampleItem[] = [];
      const startOffset = Math.floor(interval / 2) % sorted.length;
      for (let i = startOffset; i < sorted.length; i += interval) {
        sampled.push(sorted[i]);
      }
      return sampled;
    }

    case 'stratified': {
      const highStrata = pool.filter(item => item.amount >= 100000).map(item => ({ ...item, stratum: 'High Value (>=1L)' }));
      const medStrata = pool.filter(item => item.amount >= 20000 && item.amount < 100000).map(item => ({ ...item, stratum: 'Medium Value (20k-1L)' }));
      const lowStrata = pool.filter(item => item.amount < 20000).map(item => ({ ...item, stratum: 'Low Value (<20k)' }));

      const pctHigh = (config.stratifiedPercentHigh ?? 50) / 100;
      const pctMed = (config.stratifiedPercentMedium ?? 15) / 100;
      const pctLow = (config.stratifiedPercentLow ?? 5) / 100;

      const selectCount = (arr: any[], pct: number) => {
        const count = Math.max(1, Math.round(arr.length * pct));
        if (arr.length <= count) return [...arr];
        const sampled: any[] = [];
        const step = arr.length / count;
        for (let i = 0; i < count; i++) {
          sampled.push(arr[Math.floor(i * step)]);
        }
        return sampled;
      };

      return [
        ...selectCount(highStrata, pctHigh),
        ...selectCount(medStrata, pctMed),
        ...selectCount(lowStrata, pctLow)
      ];
    }

    default:
      return [];
  }
}

/**
 * Generate a professional Excel workbook for SA 530 Audit Sampling Working Papers
 */
export function exportSamplingToExcel(
  samples: SampleItem[],
  workingPapers: Record<string, AuditVoucherWorkingPaper>,
  companyName: string,
  periodText: string
): void {
  // @ts-ignore
  const wb = XLSX.utils.book_new();

  const colors = {
    headerBg: "1E293B", // slate-800
    headerText: "FFFFFF",
    border: "E2E8F0", // slate-200
    high: "FEF2F2", // red-50
    highText: "EF4444",
    med: "FFFBEB", // amber-50
    medText: "F59E0B",
    low: "ECFDF5", // emerald-50
    lowText: "10B981"
  };

  const fontName = "Inter";

  const titleStyle = {
    font: { name: fontName, sz: 14, bold: true, color: { rgb: "FFFFFF" } },
    fill: { fgColor: { rgb: "0EA5E9" } }, // cyan-500
    alignment: { horizontal: "center", vertical: "center" }
  };

  const summaryHeaderStyle = {
    font: { name: fontName, sz: 10, bold: true, color: { rgb: "FFFFFF" } },
    fill: { fgColor: { rgb: "334155" } }, // slate-700
    alignment: { horizontal: "left" }
  };

  const headerStyle = {
    font: { name: fontName, sz: 10, bold: true, color: { rgb: colors.headerText } },
    fill: { fgColor: { rgb: colors.headerBg } },
    border: {
      bottom: { style: "medium", color: { rgb: "000000" } }
    },
    alignment: { horizontal: "left", vertical: "center" }
  };

  const cellStyle = {
    font: { name: fontName, sz: 9 },
    border: {
      bottom: { style: "thin", color: { rgb: colors.border } }
    },
    alignment: { vertical: "center" }
  };

  const currencyStyle = {
    ...cellStyle,
    font: { name: fontName, sz: 9, fontBold: true },
    alignment: { horizontal: "right", vertical: "center" },
    numFmt: "₹#,##,##0.00"
  };

  // 1. Build Summary Dashboard Sheet
  const buildSummarySheet = () => {
    // @ts-ignore
    const ws = XLSX.utils.aoa_to_sheet([
      ["SA 530 COMPLIANT AUDIT SAMPLING WORKING PAPERS"],
      [],
      ["Entity Details", "", "Audit Parameters"],
      ["Company Name", companyName, "Audit Period", periodText],
      ["Total Sample Size", `${samples.length} Vouchers`, "Total Sample Value", 0],
      [],
      ["Audit Progress & Compliance Summary"],
      ["Status Category", "Voucher Count", "Percentage (%)", "Auditor Guidance / Notes"],
      ["Verified & Approved", 0, "0%", "Voucher verified against physical bills with no discrepancies."],
      ["Document Missing", 0, "0%", "Physical invoice or proof of payment not found. Action required."],
      ["Query Raised", 0, "0%", "Transaction flagged for explanation or clarification from client."],
      ["Unverified", 0, "0%", "Vouchers in sample pool remaining to be checked."]
    ]);

    // Count statistics
    let verifiedCount = 0;
    let missingCount = 0;
    let queryCount = 0;
    let unverifiedCount = 0;

    samples.forEach(s => {
      const wp = workingPapers[s.id];
      const status = wp?.verificationStatus || 'Unverified';
      if (status === 'Verified') verifiedCount++;
      else if (status === 'Document Missing') missingCount++;
      else if (status === 'Query Raised') queryCount++;
      else unverifiedCount++;
    });

    const totalVal = samples.reduce((acc, curr) => acc + curr.amount, 0);

    // Update data cells
    ws["D5"] = { v: totalVal, t: "n", z: "₹#,##,##0.00" };
    ws["B9"] = { v: verifiedCount, t: "n" };
    ws["B10"] = { v: missingCount, t: "n" };
    ws["B11"] = { v: queryCount, t: "n" };
    ws["B12"] = { v: unverifiedCount, t: "n" };

    const totalCount = samples.length || 1;
    ws["C9"] = { v: verifiedCount / totalCount, t: "n", z: "0.0%" };
    ws["C10"] = { v: missingCount / totalCount, t: "n", z: "0.0%" };
    ws["C11"] = { v: queryCount / totalCount, t: "n", z: "0.0%" };
    ws["C12"] = { v: unverifiedCount / totalCount, t: "n", z: "0.0%" };

    // Apply styles
    ws["A1"].s = titleStyle;
    // @ts-ignore
    ws['!merges'] = [];

    ws["A3"].s = summaryHeaderStyle;
    ws["C3"].s = summaryHeaderStyle;
    ws["A7"].s = summaryHeaderStyle;

    for (let r = 7; r <= 11; r++) {
      ws[`A${r + 1}`].s = cellStyle;
      ws[`B${r + 1}`].s = { ...cellStyle, alignment: { horizontal: "right" } };
      ws[`C${r + 1}`].s = { ...cellStyle, alignment: { horizontal: "right" } };
      ws[`D${r + 1}`].s = cellStyle;
    }

    ws["!cols"] = [{ wch: 25 }, { wch: 20 }, { wch: 18 }, { wch: 60 }];
    return ws;
  };

  // 2. Build Detailed Samples Sheet
  const buildSamplesSheet = () => {
    const rows = [
      ["Date", "Voucher Type", "Voucher Number", "Account / Ledger Name", "Amount", "Stratum", "Verification Status", "Auditor Remarks / Notes"]
    ];

    samples.forEach(s => {
      const wp = workingPapers[s.id];
      rows.push([
        s.date,
        s.voucherType,
        s.voucherNumber,
        s.ledgerName,
        s.amount as any,
        s.stratum || "N/A",
        wp?.verificationStatus || "Unverified",
        wp?.auditorRemarks || ""
      ]);
    });

    // @ts-ignore
    const ws = XLSX.utils.aoa_to_sheet(rows);

    // Apply header style
    for (let c = 0; c < 8; c++) {
      const colLetter = String.fromCharCode(65 + c);
      ws[`${colLetter}1`].s = headerStyle;
    }

    // Apply cell style and conditional formatting for statuses
    for (let i = 0; i < samples.length; i++) {
      const r = i + 2;
      const s = samples[i];
      const wp = workingPapers[s.id];
      const status = wp?.verificationStatus || "Unverified";

      ws[`A${r}`].s = cellStyle;
      ws[`B${r}`].s = cellStyle;
      ws[`C${r}`].s = cellStyle;
      ws[`D${r}`].s = { ...cellStyle, font: { name: fontName, sz: 9, bold: true } };
      ws[`E${r}`].s = currencyStyle;
      ws[`F${r}`].s = cellStyle;

      // Status cell formatting
      let statusColor = "94A3B8"; // Slate-400
      let statusBg = "F1F5F9"; // Slate-100
      if (status === 'Verified') {
        statusColor = "059669"; // Emerald-600
        statusBg = "ECFDF5"; // Emerald-50
      } else if (status === 'Document Missing') {
        statusColor = "DC2626"; // Red-600
        statusBg = "FEF2F2"; // Red-50
      } else if (status === 'Query Raised') {
        statusColor = "D97706"; // Amber-600
        statusBg = "FFFBEB"; // Amber-50
      }

      ws[`G${r}`].s = {
        ...cellStyle,
        font: { name: fontName, sz: 9, bold: true, color: { rgb: statusColor } },
        fill: { fgColor: { rgb: statusBg } },
        alignment: { horizontal: "center", vertical: "center" }
      };

      ws[`H${r}`].s = { ...cellStyle, alignment: { wrapText: true } };
    }

    ws["!cols"] = [
      { wch: 12 },
      { wch: 15 },
      { wch: 15 },
      { wch: 30 },
      { wch: 18 },
      { wch: 18 },
      { wch: 20 },
      { wch: 50 }
    ];

    return ws;
  };

  XLSX.utils.book_append_sheet(wb, buildSummarySheet(), "Sampling Summary");
  XLSX.utils.book_append_sheet(wb, buildSamplesSheet(), "Voucher Verification Log");

  XLSX.writeFile(wb, `${companyName.replace(/[^a-zA-Z0-9]/g, '_')}_SA_530_Sampling_Audit.xlsx`);
}

// ─── Direct Tally Creditor Finalisation Scrutiny Engine ──────

/**
 * CREDITOR & DEBTOR FINALISATION SCRUTINY ENGINE:
 * Evaluates live Tally data or imported vouchers against 12 CA Audit Finalisation Rules.
 * Modeled after `Queries for Finalisation 1.xlsx`.
 */
/** Supplier invoice no. for comparison: trimmed, case-insensitive, leading zeros ignored. */
const normRef = (r?: string) => String(r || '').trim().toUpperCase().replace(/^0+(?=.)/, '');

export function runCreditorFinalisationScrutiny(
  tallyData: TallyFinalisationData
): FinalisationScrutinyObservation[] {
  const observations: FinalisationScrutinyObservation[] = [];
  let obsId = 1;

  const addObs = (
    partyName: string,
    category: FinalisationScrutinyObservation['category'],
    severity: FinalisationScrutinyObservation['severity'],
    queryDescription: string,
    suggestedAction: string,
    amount?: number
  ) => {
    observations.push({
      id: `scrutiny-${obsId++}`,
      partyName,
      category,
      severity,
      amount: amount !== undefined ? Math.round(amount) : undefined,
      queryDescription,
      suggestedAction,
      status: 'Pending'
    });
  };

  const { parties, allVouchers } = tallyData;

  for (const [, party] of parties.entries()) {
    const partyName = party.partyName;
    const nameUpper = partyName.toUpperCase();
    const isCreditor = party.parentGroup.includes('Creditor') || !party.parentGroup.includes('Debtor');

    let totalExpenses = 0;
    let totalPayments = 0;
    let cashPaymentsTotal = 0;
    let maxSingleCashPayment = 0;

    let hasPurchaseVouchers = false;
    let hasPaymentVouchers = false;

    const invoiceDates: { date: string; amount: number; vNo: string; ref: string }[] = [];

    const dailyCashByDate = new Map<string, { total: number; vouchers: typeof party.vouchers }>();
    for (const v of party.vouchers) {
      const isCash = v.counterpartyLedger.toUpperCase().includes('CASH');
      if (v.isDebit) {
        totalPayments += v.amount;
        hasPaymentVouchers = true;
        if (isCash) {
          cashPaymentsTotal += v.amount;
          if (v.amount > maxSingleCashPayment) maxSingleCashPayment = v.amount;
          const existing = dailyCashByDate.get(v.date) || { total: 0, vouchers: [] };
          existing.total += v.amount;
          existing.vouchers.push(v);
          dailyCashByDate.set(v.date, existing);
        }
      } else {
        totalExpenses += v.amount;
        hasPurchaseVouchers = true;
        invoiceDates.push({ date: v.date, amount: v.amount, vNo: v.voucherNumber, ref: normRef(v.reference) });
      }
    }

    // Rule 1: Aggregate Cash Payment > ₹10,000 in a day (Sec 40A(3))
    for (const [date, daily] of dailyCashByDate.entries()) {
      if (daily.total > 10000) {
        const vNos = daily.vouchers.map(v => `#${v.voucherNumber}`).join(', ');
        addObs(
          partyName,
          'Cash Payment / Sec 40A(3)',
          'High',
          daily.vouchers.length === 1
            ? `Single Cash payment of ₹${daily.total.toLocaleString('en-IN')} on ${date} (Vch ${vNos}). Risk u/s 40A(3).`
            : `Aggregate Cash payments of ₹${daily.total.toLocaleString('en-IN')} on ${date} across ${daily.vouchers.length} vouchers (${vNos}) exceed ₹10,000 daily limit. Risk u/s 40A(3).`,
          'Disallowed u/s 40A(3) unless covered under Rule 6DD exceptions. Verify cash voucher.',
          daily.total
        );
      }
    }

    // Rule 1b: Small Cash Balance Settlement Risk (< ₹10,000)
    if (cashPaymentsTotal > 0 && maxSingleCashPayment <= 10000 && maxSingleCashPayment > 0) {
      addObs(
        partyName,
        'Cash Payment / Sec 40A(3)',
        'Low',
        `Cash payments totalling ₹${cashPaymentsTotal.toLocaleString('en-IN')} made during the year.`,
        'Verify if balance of ₹' + Math.abs(party.closingBalance).toLocaleString('en-IN') + ' is to be paid in cash.',
        cashPaymentsTotal
      );
    }

    // Rule 3: Transporter TDS Declaration u/s 194C(6)
    const isTransporter =
      nameUpper.includes('LOGISTICS') ||
      nameUpper.includes('TRANSPORT') ||
      nameUpper.includes('FREIGHT') ||
      nameUpper.includes('CARGO') ||
      nameUpper.includes('TRUCK') ||
      nameUpper.includes('VRL');
    if (isTransporter && totalExpenses > 30000) {
      addObs(
        partyName,
        'Transporter Sec 194C(6) Declaration',
        'Medium',
        `TDS on Transport/Logistics charges of ₹${totalExpenses.toLocaleString('en-IN')}. Check Form 194C(6) declaration.`,
        'Check if Transporter Declaration (with PAN & <= 10 carriages) is available. If yes, do not deduct TDS.',
        totalExpenses
      );
    }

    // Rule 4: Goods Purchase 0.1% TDS u/s 194Q (> ₹50 Lakhs)
    if (totalExpenses > 5000000) {
      addObs(
        partyName,
        'Purchase Sec 194Q (0.1% TDS)',
        'High',
        `Goods Purchase ₹${totalExpenses.toLocaleString('en-IN')} exceeds ₹50 Lakhs. Section 194Q applies.`,
        'Deduct 0.1% TDS u/s 194Q on purchase amount exceeding ₹50 Lakhs.',
        totalExpenses
      );
    }

    // Rule 5: Equipment / Land Hire Charges TDS u/s 194I(a)
    const isHireParty =
      nameUpper.includes('HIRE') ||
      nameUpper.includes('CRANE') ||
      nameUpper.includes('EARTHMOVER') ||
      nameUpper.includes('DEVELOPER') ||
      nameUpper.includes('WATER SUPPLIER') ||
      nameUpper.includes('GENERATOR');
    if (isHireParty && totalExpenses > 0) {
      addObs(
        partyName,
        'Hire Charges Sec 194I(a)',
        'Medium',
        `Equipment/Plant hire charges ₹${totalExpenses.toLocaleString('en-IN')} booked. Check TDS u/s 194I(a).`,
        'Verify if total annual hire charges breach threshold before deducting 194I(a) TDS.',
        totalExpenses
      );
    }

    // Rule 8: Only Payment Entry (No Expense Bill).
    // Not when the party opened the year as a creditor: those payments settle last year's bills.
    const openingCredit = Math.max(0, -party.openingBalance);
    if (hasPaymentVouchers && !hasPurchaseVouchers && totalPayments > 0 && openingCredit === 0) {
      addObs(
        partyName,
        'Payment Only (No Expense Bill)',
        'High',
        `Only Payment entry of ₹${totalPayments.toLocaleString('en-IN')} found. No purchase/expense bill booked.`,
        'Check nature of payment, obtain vendor invoice, and book expense entry.',
        totalPayments
      );
    }

    // Rule 9: Vehicle Repairs Outstanding Anomaly
    const isVehicleRepairParty =
      nameUpper.includes('AUTOMOBILE') ||
      nameUpper.includes('MOTORS') ||
      nameUpper.includes('AUTO SERVICE') ||
      nameUpper.includes('CAR') ||
      nameUpper.includes('GARAGE');
    if (isVehicleRepairParty && party.closingBalance !== 0) {
      addObs(
        partyName,
        'Vehicle Repairs Outstanding',
        'Medium',
        `Vehicle repairs balance of ₹${Math.abs(party.closingBalance).toLocaleString('en-IN')} sitting as outstanding creditor.`,
        'Repairs to vehicles are normally settled immediately. Verify cash/bank disbursement source.',
        Math.abs(party.closingBalance)
      );
    }

    // Rule 10: Small Balance Write-Off (< ₹500)
    const absBal = Math.abs(party.closingBalance);
    if (absBal > 0 && absBal < 500) {
      addObs(
        partyName,
        'Small Balance Write-Off (< ₹500)',
        'Low',
        `Residual closing balance of ₹${absBal.toLocaleString('en-IN')} pending in ledger.`,
        'Settle balance or write off to Discount Received/Allowed to close ledger.',
        absBal
      );
    }

    // Rule 11: Reclassification to Expenditure
    const isReclassRequired =
      nameUpper.includes('LIC OF INDIA') ||
      nameUpper.includes('SURVEYOR') ||
      nameUpper.includes('ARCHITECT') ||
      nameUpper.includes('NURSERY') ||
      nameUpper.includes('CONSULTANT');
    // A supplier whose bills are booked to a Purchase ledger is a trade creditor, not an expense posted to Creditors.
    const bookedToPurchase = party.vouchers.some(v => /PURCHASE/i.test(v.counterpartyLedger || ''));
    if (isReclassRequired && isCreditor && absBal > 0 && !bookedToPurchase) {
      addObs(
        partyName,
        'Reclassification to Expenditure',
        'Medium',
        `Ledger sitting under Creditors/Liability with balance ₹${absBal.toLocaleString('en-IN')}.`,
        'Transfer ledger balance to Expenditure account and check TDS applicability.',
        absBal
      );
    }

    // Rule 7 & 12: Duplicate Invoice Risk & Late Credit Note Risk
    invoiceDates.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    for (let i = 0; i < invoiceDates.length - 1; i++) {
      const inv1 = invoiceDates[i];
      const inv2 = invoiceDates[i + 1];
      const timeDiffDays = Math.abs(new Date(inv2.date).getTime() - new Date(inv1.date).getTime()) / (1000 * 3600 * 24);
      // Different supplier invoice numbers are different bills, even with the same amount and date.
      const differentInvoice = inv1.ref && inv2.ref && inv1.ref !== inv2.ref;
      if (inv1.amount === inv2.amount && timeDiffDays <= 2 && !differentInvoice) {
        addObs(
          partyName,
          'Duplicate Invoice Risk',
          'High',
          `Same bill amount ₹${inv1.amount.toLocaleString('en-IN')} booked twice on ${inv1.date} (Vch #${inv1.vNo}) and ${inv2.date} (Vch #${inv2.vNo}).`,
          'Verify against GSTR-2B. If single invoice was booked twice, reverse the duplicate entry.',
          inv1.amount
        );
      }
    }
  }

  // Also scan all vouchers for year-end Credit Notes (Rule 12)
  for (const vch of allVouchers) {
    if (vch.voucherType.toUpperCase().includes('CREDIT NOTE')) {
      const vchDate = new Date(vch.date);
      if (vchDate.getMonth() === 2 && (vchDate.getDate() === 30 || vchDate.getDate() === 31)) {
        const partyEntry = vch.entries[0];
        if (partyEntry) {
          addObs(
            partyEntry.ledgerName,
            'Double Payment / Late Credit Note',
            'Medium',
            `Credit Note of ₹${partyEntry.amount.toLocaleString('en-IN')} booked on last day of Financial Year (${vch.date}).`,
            'Verify why credit note was booked on final day and match with vendor statement.',
            partyEntry.amount
          );
        }
      }
    }
  }

  return observations;
}

/**
 * EXPORT SERVICE: Exports Finalisation Scrutiny findings to an Excel file matching `Queries for Finalisation 1.xlsx`
 */
export function exportFinalisationScrutinyToExcel(
  observations: FinalisationScrutinyObservation[],
  companyName: string = 'Company'
) {
  const wb = XLSX.utils.book_new();

  const headers = [
    'Sr.no',
    'Ledger Name',
    'Category',
    'Particulars / Audit Query',
    'Suggested Action',
    'Risk Severity',
    'Auditor Status'
  ];

  const data = observations.map((obs, idx) => [
    idx + 1,
    obs.partyName,
    obs.category,
    obs.queryDescription,
    obs.suggestedAction,
    obs.severity,
    obs.status
  ]);

  const aoa = [
    [`CREDITORS & DEBTORS FINALISATION SCRUTINY REPORT - ${companyName.toUpperCase()}`],
    [`Generated on: ${new Date().toLocaleString('en-IN')} | Compliance & Finalisation Audit`],
    [],
    headers,
    ...data
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  ws['!merges'] = [];

  ws['!cols'] = [
    { wch: 8 },  // Sr.no
    { wch: 32 }, // Ledger Name
    { wch: 30 }, // Category
    { wch: 55 }, // Particulars / Audit Query
    { wch: 55 }, // Suggested Action
    { wch: 14 }, // Risk Severity
    { wch: 18 }  // Auditor Status
  ];

  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1:G10');

  for (let R = 0; R <= range.e.r; R++) {
    for (let C = 0; C <= range.e.c; C++) {
      const cellAddress = XLSX.utils.encode_cell({ r: R, c: C });
      if (!ws[cellAddress]) ws[cellAddress] = { t: 's', v: '' };

      if (R === 0) {
        ws[cellAddress].s = {
          font: { bold: true, sz: 14, color: { rgb: 'FFFFFF' } },
          fill: { fgColor: { rgb: '0F172A' } },
          alignment: { horizontal: 'center', vertical: 'center' }
        };
      } else if (R === 1) {
        ws[cellAddress].s = {
          font: { italic: true, sz: 10, color: { rgb: '94A3B8' } },
          fill: { fgColor: { rgb: '1E293B' } },
          alignment: { horizontal: 'center', vertical: 'center' }
        };
      } else if (R === 3) {
        ws[cellAddress].s = {
          font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 10 },
          fill: { fgColor: { rgb: '1E3A8A' } },
          alignment: { horizontal: 'center', vertical: 'center' }
        };
      } else if (R > 3) {
        ws[cellAddress].s = {
          font: { sz: 9, color: { rgb: '0F172A' } },
          fill: { fgColor: { rgb: R % 2 === 0 ? 'F8FAFC' : 'FFFFFF' } },
          alignment: { horizontal: C === 0 || C === 5 || C === 6 ? 'center' : 'left', vertical: 'center' }
        };

        if (C === 5) {
          const sev = String(ws[cellAddress].v);
          if (sev === 'High') {
            ws[cellAddress].s.fill = { fgColor: { rgb: 'FEE2E2' } };
            ws[cellAddress].s.font = { sz: 9, bold: true, color: { rgb: '991B1B' } };
          } else if (sev === 'Medium') {
            ws[cellAddress].s.fill = { fgColor: { rgb: 'FEF3C7' } };
            ws[cellAddress].s.font = { sz: 9, bold: true, color: { rgb: '92400E' } };
          } else if (sev === 'Low') {
            ws[cellAddress].s.fill = { fgColor: { rgb: 'F1F5F9' } };
            ws[cellAddress].s.font = { sz: 9, bold: true, color: { rgb: '475569' } };
          }
        }
      }
    }
  }

  XLSX.utils.book_append_sheet(wb, ws, 'Finalisation Scrutiny Queries');
  XLSX.writeFile(wb, `Queries_for_Finalisation_${new Date().getTime()}.xlsx`);
}

