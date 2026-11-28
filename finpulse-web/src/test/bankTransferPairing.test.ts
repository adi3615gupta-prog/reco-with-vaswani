import { describe, it, expect } from 'vitest';
import { findTransferPairs, referenceTokens, TransferRow } from '@/lib/bankTransferPairing';

const row = (over: Partial<TransferRow>): TransferRow => ({
  key: 'k',
  account: 'Canara Bank 0221',
  date: '2025-04-02',
  dr: 0,
  cr: 0,
  narration: '',
  ...over,
});

describe('transfer pairing between own accounts', () => {
  it('pairs the same UTR across two accounts into one transfer', () => {
    const rows: TransferRow[] = [
      row({ key: 'canara-out', account: 'Canara Bank 0221', dr: 100000, narration: 'IB-IMPS-DR//IDFB/**1287//02/04/2025 16:24:04/509216070757' }),
      row({ key: 'idfc-in', account: 'IDFC Bank 1287', date: '2025-04-02', cr: 100000, narration: 'IMPS/509216070757/BALAJISINDUS TRI/CNRB0002431/0221/IMPS' }),
    ];
    const pairs = findTransferPairs(rows);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ amount: 100000, ref: '509216070757' });
    expect(pairs[0].out.key).toBe('canara-out');
    expect(pairs[0].in.key).toBe('idfc-in');
  });

  it('does not pair on IFSC or name words alone', () => {
    const rows: TransferRow[] = [
      row({ key: 'a', account: 'Canara Bank 0221', dr: 5000, narration: 'NEFT TO CNRB0002431 BALAJIS INDUSTRIES' }),
      row({ key: 'b', account: 'IDFC Bank 1287', cr: 5000, narration: 'NEFT FROM CNRB0002431 BALAJIS INDUSTRIES' }),
    ];
    expect(findTransferPairs(rows)).toHaveLength(0);
  });

  it('needs the same amount and a date within one day', () => {
    const base = { narration: 'IMPS/509216070757/TEST' };
    const far = findTransferPairs([
      row({ key: 'a', account: 'Canara Bank 0221', dr: 100000, date: '2025-04-02', ...base }),
      row({ key: 'b', account: 'IDFC Bank 1287', cr: 100000, date: '2025-04-10', ...base }),
    ]);
    const diffAmount = findTransferPairs([
      row({ key: 'a', account: 'Canara Bank 0221', dr: 100000, ...base }),
      row({ key: 'b', account: 'IDFC Bank 1287', cr: 99000, ...base }),
    ]);
    expect(far).toHaveLength(0);
    expect(diffAmount).toHaveLength(0);
  });

  it('never pairs a row with the same account', () => {
    const rows: TransferRow[] = [
      row({ key: 'a', account: 'IDFC Bank 1287', dr: 500, narration: 'UPI REF 123456789012' }),
      row({ key: 'b', account: 'IDFC Bank 1287', cr: 500, narration: 'UPI REF 123456789012' }),
    ];
    expect(findTransferPairs(rows)).toHaveLength(0);
  });

  it('extracts reference numbers but skips IFSC codes', () => {
    expect(referenceTokens('NEFT CNRBH00037117363 CNRB0002431')).toEqual(['CNRBH00037117363']);
  });
});
