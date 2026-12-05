import { describe, it, expect } from 'vitest';
import { runCreditorFinalisationScrutiny } from '../lib/auditEngine';
import type { TallyFinalisationData } from '../lib/tallyApi';

describe('Creditor & Debtor Finalisation Scrutiny Engine', () => {
  it('should flag cash payments > 10,000 u/s 40A(3)', () => {
    const mockData: TallyFinalisationData = {
      parties: new Map([
        [
          'JAI GANESH ENTERPRISES',
          {
            partyName: 'Jai Ganesh Enterprises',
            parentGroup: 'Sundry Creditors',
            openingBalance: 0,
            closingBalance: 15000,
            vouchers: [
              {
                date: '2024-05-10',
                voucherType: 'Payment',
                voucherNumber: 'PAY-101',
                amount: 15000,
                isDebit: true,
                counterpartyLedger: 'Cash',
                narration: 'Cash payment for supplies'
              }
            ]
          }
        ]
      ]),
      allVouchers: []
    };

    const observations = runCreditorFinalisationScrutiny(mockData);
    const cashObs = observations.find(o => o.category === 'Cash Payment / Sec 40A(3)' && o.severity === 'High');
    expect(cashObs).toBeDefined();
    expect(cashObs?.partyName).toBe('Jai Ganesh Enterprises');
    expect(cashObs?.queryDescription).toContain('Single Cash payment of ₹15,000');
  });

  it('should flag Transporter 194C(6) declaration requirements', () => {
    const mockData: TallyFinalisationData = {
      parties: new Map([
        [
          'ATUL TRANSPORT PVT LTD',
          {
            partyName: 'Atul Transport Pvt Ltd',
            parentGroup: 'Sundry Creditors',
            openingBalance: 0,
            closingBalance: 45000,
            vouchers: [
              {
                date: '2024-06-12',
                voucherType: 'Purchase',
                voucherNumber: 'PUR-88',
                amount: 45000,
                isDebit: false,
                counterpartyLedger: 'Freight Expenses',
                narration: 'Freight charges'
              }
            ]
          }
        ]
      ]),
      allVouchers: []
    };

    const observations = runCreditorFinalisationScrutiny(mockData);
    const transObs = observations.find(o => o.category === 'Transporter Sec 194C(6) Declaration');
    expect(transObs).toBeDefined();
    expect(transObs?.suggestedAction).toContain('Check if Transporter Declaration');
  });

  it('should flag residual small balances under 500 for discount write-off', () => {
    const mockData: TallyFinalisationData = {
      parties: new Map([
        [
          'SHEETAL ENTERPRISES',
          {
            partyName: 'Sheetal Enterprises',
            parentGroup: 'Sundry Creditors',
            openingBalance: 0,
            closingBalance: 484,
            vouchers: []
          }
        ]
      ]),
      allVouchers: []
    };

    const observations = runCreditorFinalisationScrutiny(mockData);
    const writeOffObs = observations.find(o => o.category === 'Small Balance Write-Off (< ₹500)');
    expect(writeOffObs).toBeDefined();
    expect(writeOffObs?.amount).toBe(484);
  });

  it('should flag duplicate bills booked on consecutive dates', () => {
    const mockData: TallyFinalisationData = {
      parties: new Map([
        [
          'SHARANYA ENTERPRISES',
          {
            partyName: 'Sharanya Enterprises',
            parentGroup: 'Sundry Creditors',
            openingBalance: 0,
            closingBalance: 50000,
            vouchers: [
              {
                date: '2024-12-24',
                voucherType: 'Purchase',
                voucherNumber: 'PUR-101',
                amount: 25000,
                isDebit: false,
                counterpartyLedger: 'Purchase',
                narration: 'Bill 101'
              },
              {
                date: '2024-12-25',
                voucherType: 'Purchase',
                voucherNumber: 'PUR-102',
                amount: 25000,
                isDebit: false,
                counterpartyLedger: 'Purchase',
                narration: 'Bill 102'
              }
            ]
          }
        ]
      ]),
      allVouchers: []
    };

    const observations = runCreditorFinalisationScrutiny(mockData);
    const dupObs = observations.find(o => o.category === 'Duplicate Invoice Risk');
    expect(dupObs).toBeDefined();
    expect(dupObs?.severity).toBe('High');
  });

  it('should not flag same amount and date when the supplier invoice numbers differ', () => {
    const mockData: TallyFinalisationData = {
      parties: new Map([
        [
          'AADIT GLOBAL INFRAPROJECTS PVT. LTD.',
          {
            partyName: 'AADIT GLOBAL INFRAPROJECTS PVT. LTD.',
            parentGroup: 'Sundry Creditors',
            openingBalance: 0,
            closingBalance: 82300,
            vouchers: [
              { date: '2026-04-08', voucherType: 'Purchase', voucherNumber: 'GST/PUR/024', reference: '32159', amount: 41300, isDebit: false, counterpartyLedger: 'Purchase - RMC 18%', narration: '' },
              { date: '2026-04-08', voucherType: 'Purchase', voucherNumber: 'GST/PUR/025', reference: '32160', amount: 41300, isDebit: false, counterpartyLedger: 'Purchase - RMC 18%', narration: '' }
            ]
          }
        ]
      ]),
      allVouchers: []
    };

    const observations = runCreditorFinalisationScrutiny(mockData);
    expect(observations.find(o => o.category === 'Duplicate Invoice Risk')).toBeUndefined();
  });

  it('should not flag a nursery supplier whose bills are booked to a Purchase ledger as reclassification', () => {
    const mockData: TallyFinalisationData = {
      parties: new Map([
        [
          'ATHARVA LAWNS & NURSERY',
          {
            partyName: 'ATHARVA LAWNS & NURSERY',
            parentGroup: 'Sundry Creditors',
            openingBalance: 0,
            closingBalance: 92640,
            vouchers: [
              { date: '2026-07-01', voucherType: 'Journal', voucherNumber: '535', amount: 78400, isDebit: false, counterpartyLedger: 'Purchase - TREES', narration: '' }
            ]
          }
        ]
      ]),
      allVouchers: []
    };

    const observations = runCreditorFinalisationScrutiny(mockData);
    expect(observations.find(o => o.category === 'Reclassification to Expenditure')).toBeUndefined();
  });

  it('should not flag payments that settle an opening creditor balance as payment-only', () => {
    const mockData: TallyFinalisationData = {
      parties: new Map([
        [
          'ATHARV ASSOCIATES AND SURVEYOUR',
          {
            partyName: 'ATHARV ASSOCIATES AND SURVEYOUR',
            parentGroup: 'Sundry Creditors',
            openingBalance: -11800,
            closingBalance: 2400,
            vouchers: [
              { date: '2026-06-29', voucherType: 'Payment', voucherNumber: '1213', amount: 8000, isDebit: true, counterpartyLedger: 'ICICI BANK LTD', narration: '' },
              { date: '2026-07-13', voucherType: 'Payment', voucherNumber: '1443', amount: 6200, isDebit: true, counterpartyLedger: 'ICICI BANK LTD', narration: '' }
            ]
          }
        ]
      ]),
      allVouchers: []
    };

    const observations = runCreditorFinalisationScrutiny(mockData);
    expect(observations.find(o => o.category === 'Payment Only (No Expense Bill)')).toBeUndefined();
  });

  it('should still flag a payment with no bill and no opening creditor balance', () => {
    const mockData: TallyFinalisationData = {
      parties: new Map([
        [
          'AQUARIUS INDIA',
          {
            partyName: 'AQUARIUS INDIA',
            parentGroup: 'Sundry Creditors',
            openingBalance: 0,
            closingBalance: 466200,
            vouchers: [
              { date: '2026-11-17', voucherType: 'Payment', voucherNumber: '3358', amount: 466200, isDebit: true, counterpartyLedger: 'ICICI BANK LTD', narration: '' }
            ]
          }
        ]
      ]),
      allVouchers: []
    };

    const observations = runCreditorFinalisationScrutiny(mockData);
    expect(observations.find(o => o.category === 'Payment Only (No Expense Bill)')).toBeDefined();
  });

  it('should still flag the same supplier invoice number booked twice', () => {
    const mockData: TallyFinalisationData = {
      parties: new Map([
        [
          'AADIT GLOBAL INFRAPROJECTS PVT. LTD.',
          {
            partyName: 'AADIT GLOBAL INFRAPROJECTS PVT. LTD.',
            parentGroup: 'Sundry Creditors',
            openingBalance: 0,
            closingBalance: 82300,
            vouchers: [
              { date: '2026-04-08', voucherType: 'Purchase', voucherNumber: 'GST/PUR/024', reference: '32159', amount: 41300, isDebit: false, counterpartyLedger: 'Purchase - RMC 18%', narration: '' },
              { date: '2026-04-08', voucherType: 'Purchase', voucherNumber: 'GST/PUR/025', reference: '032159', amount: 41300, isDebit: false, counterpartyLedger: 'Purchase - RMC 18%', narration: '' }
            ]
          }
        ]
      ]),
      allVouchers: []
    };

    const observations = runCreditorFinalisationScrutiny(mockData);
    expect(observations.find(o => o.category === 'Duplicate Invoice Risk')).toBeDefined();
  });
});
