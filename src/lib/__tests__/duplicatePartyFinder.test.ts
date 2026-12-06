import { describe, it, expect, beforeEach } from 'vitest';
import {
  findLocalDuplicatePartyGroups,
  mergeAiDuplicateSuggestions,
  applyDuplicatePartyMerges,
  saveDismissedPartyGroup,
  clearDismissedPartyPairs,
} from '../duplicatePartyFinder';
import { aggregateByParty, type PartySummary } from '../partyWise';
import type { ReconciliationResult } from '../reconciliation';
import {
  extractTallyGstinFixesFromMerges,
  buildTallyGstinFixWorkbook,
} from '../tallyGstinFixExport';

function makeParty(overrides: Partial<PartySummary> & { key: string; partyName: string }): PartySummary {
  return {
    partyNamePR: '',
    partyName2B: '',
    gstin: '',
    gstinPR: '',
    gstin2B: '',
    invoices: [],
    totals: {
      count: 0,
      perfectMatch: 0,
      valueMismatch: 0,
      invoiceMissing: 0,
      unmatchedVendor: 0,
      missingInPR: 0,
      igstPR: 0,
      cgstPR: 0,
      sgstPR: 0,
      igst2B: 0,
      cgst2B: 0,
      sgst2B: 0,
      igstDiff: 0,
      cgstDiff: 0,
      sgstDiff: 0,
      totalDiff: 0,
    },
    overall: 'Has Missing',
    ...overrides,
  };
}

describe('duplicatePartyFinder', () => {
  beforeEach(() => {
    clearDismissedPartyPairs();
  });

  it('matches missing-GSTIN Books party with 2B GSTIN spelling variant and selects valid GSTIN as primary', () => {
    const pBooks = makeParty({
      key: 'NAME::SHREE GANESH TRADERS',
      partyName: 'SHREE GANESH TRADERS',
      partyNamePR: 'SHREE GANESH TRADERS',
      invoices: [
        {
          financialYear: '2025-2026',
          invoiceNoPR: 'INV-01',
          invoiceNo2B: '',
          invoiceDatePR: '01/05/2025',
          invoiceDate2B: '',
          taxablePR: 10000,
          taxable2B: 0,
          igstPR: 0,
          igst2B: 0,
          cgstPR: 900,
          cgst2B: 0,
          sgstPR: 900,
          sgst2B: 0,
          invoiceValuePR: 11800,
          invoiceValue2B: 0,
          status: 'Not in 2B',
        },
      ],
    });

    const p2B = makeParty({
      key: '27ABCDE1234F1Z5',
      partyName: 'SHRI GANESH TRADING CO.',
      partyName2B: 'SHRI GANESH TRADING CO.',
      gstin: '27ABCDE1234F1Z5',
      gstin2B: '27ABCDE1234F1Z5',
      invoices: [
        {
          financialYear: '2025-2026',
          invoiceNoPR: '',
          invoiceNo2B: 'INV-01',
          invoiceDatePR: '',
          invoiceDate2B: '01/05/2025',
          taxablePR: 0,
          taxable2B: 10000,
          igstPR: 0,
          igst2B: 0,
          cgstPR: 0,
          cgst2B: 900,
          sgstPR: 0,
          sgst2B: 900,
          invoiceValuePR: 0,
          invoiceValue2B: 11800,
          status: 'Not in Books',
        },
      ],
    });

    const groups = findLocalDuplicatePartyGroups([pBooks, p2B]);
    expect(groups).toHaveLength(1);
    expect(groups[0].suggestedPrimaryKey).toBe('27ABCDE1234F1Z5');
    expect(groups[0].defaultChecked).toBe(true);
    expect(groups[0].hasDifferentPans).toBe(false);
    expect(groups[0].confidence).toBeGreaterThanOrEqual(85);
  });

  it('never locally groups two parties with different PANs', () => {
    const p1 = makeParty({
      key: '27ABCDE1234F1Z5',
      partyName: 'ALPHA TRADERS PVT LTD',
      gstin: '27ABCDE1234F1Z5',
    });
    const p2 = makeParty({
      key: '27XYZAB9999K1Z2',
      partyName: 'ALPHA TRADERS PVT LTD',
      gstin: '27XYZAB9999K1Z2',
    });

    const groups = findLocalDuplicatePartyGroups([p1, p2]);
    expect(groups).toHaveLength(0);

    // Even if AI suggests them, PAN guardrail marks warning and keeps unchecked
    const withAi = mergeAiDuplicateSuggestions([p1, p2], groups, [
      { keys: [p1.key, p2.key], confidence: 91, reason: 'Same name' },
    ]);
    expect(withAi).toHaveLength(1);
    expect(withAi[0].hasDifferentPans).toBe(true);
    expect(withAi[0].defaultChecked).toBe(false);
  });

  it('flags same-PAN different-state GSTINs as unchecked by default for deliberate review', () => {
    const pMh = makeParty({
      key: '27ABCDE1234F1Z5',
      partyName: 'ACME LOGISTICS INDIA',
      gstin: '27ABCDE1234F1Z5',
    });
    const pGj = makeParty({
      key: '24ABCDE1234F1Z1',
      partyName: 'ACME LOGISTICS INDIA',
      gstin: '24ABCDE1234F1Z1',
    });

    const groups = findLocalDuplicatePartyGroups([pMh, pGj]);
    expect(groups).toHaveLength(1);
    expect(groups[0].matchSource).toBe('LOCAL_PAN');
    expect(groups[0].hasSamePanDifferentState).toBe(true);
    expect(groups[0].defaultChecked).toBe(false);
  });

  it('remembers dismissed Not-Duplicate groups across scans', () => {
    const p1 = makeParty({ key: 'NAME::OM ENTERPRISES', partyName: 'OM ENTERPRISES' });
    const p2 = makeParty({ key: '27OMENT1234A1Z5', partyName: 'OM ENTERPRISE', gstin: '27OMENT1234A1Z5' });

    const before = findLocalDuplicatePartyGroups([p1, p2]);
    expect(before).toHaveLength(1);

    saveDismissedPartyGroup([p1, p2]);
    const after = findLocalDuplicatePartyGroups([p1, p2]);
    expect(after).toHaveLength(0);
  });

  it('merges approved groups into ReconciliationResult[] and consolidates aggregateByParty', () => {
    const rawPr: ReconciliationResult = {
      status: 'Not in 2B',
      prRecord: {
        source: 'PR',
        gstin: '',
        supplierName: 'ZOMATO',
        invoiceNo: 'Z-101',
        invoiceDate: '10/06/2025',
        taxableValue: 5000,
        igst: 0,
        cgst: 450,
        sgst: 450,
      },
      gstDiff: 900,
      taxableDiff: 5000,
    };

    const raw2B: ReconciliationResult = {
      status: 'Not in Books',
      twoBRecord: {
        source: '2B',
        gstin: '07AAACZ1234C1Z9',
        supplierName: 'ETERNAL LIMITED',
        invoiceNo: 'Z-101',
        invoiceDate: '10/06/2025',
        taxableValue: 5000,
        igst: 0,
        cgst: 450,
        sgst: 450,
      },
      gstDiff: -900,
      taxableDiff: -5000,
    };

    const results = [rawPr, raw2B];
    const partiesBefore = aggregateByParty(results, null, 'input', 'gstin');
    expect(partiesBefore).toHaveLength(2);

    const pBooks = partiesBefore.find((p) => p.key.startsWith('NAME::'))!;
    const p2B = partiesBefore.find((p) => p.key === '07AAACZ1234C1Z9')!;

    const { newResults, mergedGroupCount, mergedLedgerCount } = applyDuplicatePartyMerges(results, [
      { primaryParty: p2B, sourceParties: [pBooks] },
    ]);

    expect(mergedGroupCount).toBe(1);
    expect(mergedLedgerCount).toBe(1);

    const partiesAfter = aggregateByParty(newResults, null, 'input', 'gstin');
    expect(partiesAfter).toHaveLength(1);
    expect(partiesAfter[0].gstin).toBe('07AAACZ1234C1Z9');
    expect(partiesAfter[0].invoices).toHaveLength(2);
  });

  it('matches TATA AIG GEN INSURANCE COM LTD (NO GSTIN) with TATA AIG GENERAL INSURANCE CO. LTD. (27AABCT3518Q1ZW)', () => {
    const pBooks = makeParty({
      key: 'NAME::TATAAIGGENINSURANCECOM',
      partyName: 'TATA AIG GEN INSURANCE COM LTD',
      partyNamePR: 'TATA AIG GEN INSURANCE COM LTD',
      totals: {
        count: 1,
        perfectMatch: 0,
        valueMismatch: 0,
        invoiceMissing: 1,
        unmatchedVendor: 0,
        missingInPR: 0,
        igstPR: 0,
        cgstPR: 4899,
        sgstPR: 4899,
        igst2B: 0,
        cgst2B: 0,
        sgst2B: 0,
        igstDiff: 0,
        cgstDiff: 4899,
        sgstDiff: 4899,
        totalDiff: 9798,
      },
      invoices: [
        {
          financialYear: '2025-2026',
          invoiceNoPR: 'POL-991',
          invoiceNo2B: '',
          invoiceDatePR: '15/06/2025',
          invoiceDate2B: '',
          taxablePR: 54433,
          taxable2B: 0,
          igstPR: 0,
          igst2B: 0,
          cgstPR: 4899,
          cgst2B: 0,
          sgstPR: 4899,
          sgst2B: 0,
          invoiceValuePR: 64231,
          invoiceValue2B: 0,
          status: 'Not in 2B',
        },
      ],
    });

    const p2B = makeParty({
      key: '27AABCT3518Q1ZW',
      partyName: 'TATA AIG GENERAL INSURANCE CO. LTD.',
      partyName2B: 'TATA AIG GENERAL INSURANCE CO. LTD.',
      gstin: '27AABCT3518Q1ZW',
      gstin2B: '27AABCT3518Q1ZW',
      totals: {
        count: 1,
        perfectMatch: 0,
        valueMismatch: 0,
        invoiceMissing: 0,
        unmatchedVendor: 0,
        missingInPR: 1,
        igstPR: 0,
        cgstPR: 0,
        sgstPR: 0,
        igst2B: 0,
        cgst2B: 4899,
        sgst2B: 4899,
        igstDiff: 0,
        cgstDiff: -4899,
        sgstDiff: -4899,
        totalDiff: -9798,
      },
      invoices: [
        {
          financialYear: '2025-2026',
          invoiceNoPR: '',
          invoiceNo2B: 'POL-991',
          invoiceDatePR: '',
          invoiceDate2B: '15/06/2025',
          taxablePR: 0,
          taxable2B: 54433,
          igstPR: 0,
          igst2B: 0,
          cgstPR: 0,
          cgst2B: 4899,
          sgstPR: 0,
          sgst2B: 4899,
          invoiceValuePR: 0,
          invoiceValue2B: 64231,
          status: 'Not in Books',
        },
      ],
    });

    const groups = findLocalDuplicatePartyGroups([pBooks, p2B]);
    expect(groups).toHaveLength(1);
    expect(groups[0].suggestedPrimaryKey).toBe('27AABCT3518Q1ZW');
    expect(groups[0].defaultChecked).toBe(true);
    expect(groups[0].confidence).toBeGreaterThanOrEqual(90);

    // Also verify Tally GSTIN Fix extraction & Zero-Merge Excel generation
    const fixes = extractTallyGstinFixesFromMerges([
      { primaryParty: p2B, sourceParties: [pBooks], matchInfo: '96% (LOCAL_FUZZY)' },
    ]);
    expect(fixes).toHaveLength(1);
    expect(fixes[0].sourceLedgerName).toBe('TATA AIG GEN INSURANCE COM LTD');
    expect(fixes[0].targetGstin).toBe('27AABCT3518Q1ZW');
    expect(fixes[0].stateName).toBe('27 - Maharashtra');
    expect(fixes[0].prInvoiceCount).toBe(1);
    expect(fixes[0].taxImpact).toBe(9798);

    const wb = buildTallyGstinFixWorkbook(fixes, 'Demo Pvt Ltd');
    expect(wb.SheetNames).toEqual(['Tally GSTIN Fix List', 'Tally Update Steps']);
    for (const sName of wb.SheetNames) {
      expect(wb.Sheets[sName]['!merges']).toBeUndefined();
    }
  });

  it('matches real true positives (ANAND STORES, SGH HANDLER) and rejects generic-word false positives (STONE CRUSHER, ENGINEERING WORKS, ENTERPRISES)', () => {
    const anandBooks = makeParty({ key: 'NAME::ANANDSTOREDIARY', partyName: 'ANAND STORE - DIARY', invoices: [{ financialYear: '2025-26', invoiceNoPR: '1', invoiceNo2B: '', invoiceDatePR: '', invoiceDate2B: '', taxablePR: 1000, taxable2B: 0, igstPR: 0, igst2B: 0, cgstPR: 314, cgst2B: 0, sgstPR: 314, sgst2B: 0, invoiceValuePR: 1628, invoiceValue2B: 0, status: 'Not in 2B' }], totals: { ...makeParty({ key: 'x', partyName: 'x' }).totals, totalDiff: 628 } });
    const anand2B = makeParty({ key: '27AAVPP4355N1ZQ', partyName: 'ANAND STORES', gstin: '27AAVPP4355N1ZQ', invoices: [{ financialYear: '2025-26', invoiceNoPR: '', invoiceNo2B: '1', invoiceDatePR: '', invoiceDate2B: '', taxablePR: 0, taxable2B: 1000, igstPR: 0, igst2B: 0, cgstPR: 0, cgst2B: 314, sgstPR: 0, sgst2B: 314, invoiceValuePR: 0, invoiceValue2B: 1628, status: 'Not in Books' }], totals: { ...makeParty({ key: 'x', partyName: 'x' }).totals, totalDiff: -628 } });

    const sgh2B = makeParty({ key: '29AKIPH1290H1Z3', partyName: 'S. G. H. HANDLER', gstin: '29AKIPH1290H1Z3' });
    const sghBooks = makeParty({ key: 'NAME::SGHHANDIER', partyName: 'SGH HANDIER' });

    // False positives reported from real data:
    const stoneBooks = makeParty({ key: 'NAME::JAYSHREESTONE', partyName: 'JAY SHREE STONE CRUSHER SHEREWADI' });
    const stone2B = makeParty({ key: '27ABEFK1630K1ZD', partyName: 'KRUSHNAI STONE CRUSHER', gstin: '27ABEFK1630K1ZD' });

    const fabro = makeParty({ key: '29AHDPP8741M1ZM', partyName: 'FABRO- TECH ENGINEERING WORKS', gstin: '29AHDPP8741M1ZM' });
    const nsPrec = makeParty({ key: 'NAME::NSPRECISION', partyName: 'NS Precision Engineering Works' });

    const nath = makeParty({ key: '27AQUPP0396C1ZG', partyName: 'NATH ENTERPRISES', gstin: '27AQUPP0396C1ZG' });
    const patil = makeParty({ key: 'NAME::PATILENTERPRISES', partyName: 'PATIL ENTERPRISES' });

    expect(findLocalDuplicatePartyGroups([anandBooks, anand2B])).toHaveLength(1);
    expect(findLocalDuplicatePartyGroups([sgh2B, sghBooks])).toHaveLength(1);

    expect(findLocalDuplicatePartyGroups([stoneBooks, stone2B])).toHaveLength(0);
    expect(findLocalDuplicatePartyGroups([fabro, nsPrec])).toHaveLength(0);
    expect(findLocalDuplicatePartyGroups([nath, patil])).toHaveLength(0);
  });
});
