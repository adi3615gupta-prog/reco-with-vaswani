// The nine verification checks, shared by the Checks list and the parent screen.
// `id` must match a verificationSubTab value; it is also the itemKey saved for "Mark as done".

export type CheckId = 'vouching' | 'gst' | 'journal' | 'bank_stmt' | 'bank_loans' | 'bank_26as' | 'roc' | 'cash' | 'fixed' | 'provisions' | 'capital' | 'labor' | 'debtors' | 'expenses' | 'incomes';

export type CheckGroupTitle = 'Books, GST and TDS' | 'Bank, loans and ROC' | 'Cash and staff';

export interface CheckDef {
  id: CheckId;
  title: string;
  summary: string;
  whatToDo: string;
  group: CheckGroupTitle;
}

export const CHECK_GROUP_TITLES: CheckGroupTitle[] = ['Books, GST and TDS', 'Bank, loans and ROC', 'Cash and staff'];

export const CHECK_DEFS: CheckDef[] = [
  {
    id: 'vouching',
    title: '3.0 Vouching scope',
    summary: 'Sample vouchers from each register',
    whatToDo: 'Pick sample vouchers from each register, check each one against its bill, and record the result.',
    group: 'Books, GST and TDS',
  },
  {
    id: 'gst',
    title: '3.1 & 3.2 GST workings',
    summary: 'Sales vs GSTR-1 and purchases vs GSTR-2B',
    whatToDo: 'Load the saved reco report, then check sales against GSTR-1 and GSTR-3B, and purchases against GSTR-2B.',
    group: 'Books, GST and TDS',
  },
  {
    id: 'journal',
    title: '3.3 TDS working',
    summary: 'TDS by section vs books and Form 26Q',
    whatToDo: 'Check each TDS section against books and Form 26Q. Fix every row that shows a warning.',
    group: 'Books, GST and TDS',
  },
  {
    id: 'bank_stmt',
    title: '3.4.1 Bank statements',
    summary: 'Bank and FD balances vs statements',
    whatToDo: 'Enter each bank and FD balance, match it with the bank statement, and note any difference.',
    group: 'Bank, loans and ROC',
  },
  {
    id: 'bank_loans',
    title: '3.4.2 Loan interest & borrowings',
    summary: 'CC, OD and term loans vs interest schedule',
    whatToDo: 'Enter each loan and limit. Check the interest charged against the EMI or interest schedule.',
    group: 'Bank, loans and ROC',
  },
  {
    id: 'bank_26as',
    title: '3.4.3 Form 26AS / AIS',
    summary: 'Books TDS credit vs Form 26AS',
    whatToDo: 'Enter the books TDS credit and the Form 26AS TDS credit. The mismatch should be zero, or explained.',
    group: 'Bank, loans and ROC',
  },
  {
    id: 'roc',
    title: '3.5 ROC charges',
    summary: 'New loans and charge registration with MCA',
    whatToDo: 'List new loans and charges. Confirm each charge is registered with MCA within 30 days.',
    group: 'Bank, loans and ROC',
  },
  {
    id: 'cash',
    title: '3.6 Cash',
    summary: 'Cash limits under 40A(3) and 269ST',
    whatToDo: 'Load the cash book. Check single-day payments above ₹10,000 and any negative cash days.',
    group: 'Cash and staff',
  },
  {
    id: 'fixed',
    title: '3.7 Fixed assets',
    summary: 'Additions, ITC blocked u/s 17(5), double depreciation',
    whatToDo: 'Enter the year\'s fixed asset additions and any ITC blocked under section 17(5). Confirm depreciation is not claimed twice.',
    group: 'Cash and staff',
  },
  {
    id: 'provisions',
    title: '3.8 Provisions',
    summary: 'Opening and closing provision balances from Tally',
    whatToDo: 'Connect Tally and sync the provision ledgers. Confirm opening provisions are reversed and closing provisions are supported.',
    group: 'Cash and staff',
  },
  {
    id: 'capital',
    title: '3.9 Capital account',
    summary: 'Only Profit & Loss entries should move the capital',
    whatToDo: 'Sync the capital accounts from Tally. Review every entry that is not a Profit & Loss transfer.',
    group: 'Cash and staff',
  },
  {
    id: 'labor',
    title: '3.10 Labour compliances',
    summary: 'PF, ESIC and PT deposit dates',
    whatToDo: 'Enter the PF, ESIC and PT deposit dates. Deposits made after the 15th are disallowed.',
    group: 'Cash and staff',
  },
  {
    id: 'debtors',
    title: '3.11 Debtors & creditors',
    summary: 'Sundry Debtors and Creditors from Tally, balances on the wrong side',
    whatToDo: 'Sync debtors and creditors from Tally. Explain every debtor with a credit balance and every creditor with a debit balance.',
    group: 'Cash and staff',
  },
  {
    id: 'expenses',
    title: '3.12 Direct & indirect expenses',
    summary: 'Direct vs indirect split, month-wise trend, group and journal queries',
    whatToDo: 'Sync from Tally. Check each expense ledger sits under the right group, clear every query, and check the salary payments listed below.',
    group: 'Books, GST and TDS',
  },
  {
    id: 'incomes',
    title: '3.13 Direct & Indirect Incomes',
    summary: 'Direct vs indirect income split, group check, debit balances and large receipts',
    whatToDo: 'Sync from Tally. Check each income ledger sits under the right group, look at every debit balance and large receipt, and clear every query.',
    group: 'Books, GST and TDS',
  },
];
