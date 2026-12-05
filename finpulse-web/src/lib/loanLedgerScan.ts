/**
 * Finds the loan and borrowing ledgers in Tally: everything under the "Loans (Liability)" group,
 * including its sub-groups (Secured Loans, Unsecured Loans, Bank OD A/c, and so on).
 */

export const LOANS_ROOT_GROUP = 'LOANS (LIABILITY)';

/** True when `parent` is the root group or sits anywhere below it. `groupParentMap`: group -> its parent group. */
export function isUnderLoansGroup(parent: string, groupParentMap: Map<string, string>): boolean {
  let cur = String(parent || '').trim().toUpperCase();
  for (let depth = 0; depth < 20 && cur; depth++) {
    if (cur === LOANS_ROOT_GROUP) return true;
    cur = String(groupParentMap.get(cur) || '').trim().toUpperCase();
  }
  return false;
}

/** Facility type for the 3.4.2 table, from the Tally group the ledger sits in. */
export function loanFacilityType(parent: string): 'Overdraft (OD)' | 'Cash Credit (CC)' | 'Term Loan' {
  const p = String(parent || '');
  if (/\bOD\b|OVERDRAFT/i.test(p)) return 'Overdraft (OD)';
  if (/CASH CREDIT|\bCC\b/i.test(p)) return 'Cash Credit (CC)';
  return 'Term Loan';
}
