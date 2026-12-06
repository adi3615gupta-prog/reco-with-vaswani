import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import officecrypto from 'officecrypto-tool';
import { parseStatementText, parseStatementBuffer, checkChain, detectAccount } from '../../bank-statement-parser.cjs';

const sampleXlsx = () => {
  const ws = XLSX.utils.aoa_to_sheet([
    ['Date', 'Narration', 'Withdrawal Amount', 'Deposit Amount', 'Closing Balance'],
    ['2025-04-01', 'UPI-TEST', 0, 1000, 1000],
    ['2025-04-02', 'UPI-TEST 2', 250, 0, 750],
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
};

describe('bank statement parser', () => {
  it('reads wrapped PDF rows: narration on one line, amounts on the next', () => {
    const text = [
      'Opening Balance 43,411.99',
      '02-Apr-2025 02-Apr-2025 IMPS/509216070757/BALAJISINDUS',
      'TRI/CNRB0002431/0221/IMPS',
      '1,00,000.00 1,43,411.99',
      '03-Apr-2025 03-Apr-2025 EMI DEBIT 106176657 66,740.00 76,671.99',
    ].join('\n');
    const { tx } = parseStatementText(text);
    expect(tx).toHaveLength(2);
    expect(tx[0]).toMatchObject({ date: '2025-04-02', cr: 100000, dr: 0, balance: 143411.99, status: 'ok' });
    expect(tx[1]).toMatchObject({ date: '2025-04-03', dr: 66740, cr: 0, balance: 76671.99, status: 'ok' });
  });

  it('reads three-column rows (withdraw, deposit, balance) and skips the B/F line', () => {
    const text = [
      '01-APR-25 01-APR-25 0 B/F ... 0.00 6,442.84 6,442.84',
      '03-APR-25 03-APR-25 2431 SWEEPIN DR - LOCKER RENT',
      '2,360.00 0.00 4,082.84',
    ].join('\n');
    const { tx, opening } = parseStatementText(text);
    expect(opening).toBe(6442.84);
    expect(tx).toHaveLength(1);
    expect(tx[0]).toMatchObject({ dr: 2360, cr: 0, balance: 4082.84, status: 'ok' });
  });

  it('reads HDFC rows where the date is on its own line and narration follows', () => {
    const text = [
      'Opening Balance 7840.22',
      '01/04/2025',
      'UPI-DINESH SUDAM RATHOD-SUDAMDINESH3@YBL',
      '-PUNB0450800-102406230462-TAXI 102406230462 01/04/2025 251.00 0.00 7,589.22',
      '02/04/2025 NEFT CR-CNRB0002431-BALAJIS INDUSTRIES-M',
      'ITHUN R KUMAR-CNRBN52025040237064829 CNRBN52025040237064829 02/04/2025 0.00 50,000.00 7,589.22',
    ].join('\n');
    const { tx } = parseStatementText(text);
    expect(tx).toHaveLength(2);
    expect(tx[0]).toMatchObject({ date: '2025-04-01', dr: 251, cr: 0, balance: 7589.22, status: 'ok' });
    expect(tx[0].narration).toContain('UPI-DINESH SUDAM RATHOD');
    expect(tx[1].narration).not.toContain('TAXI');
  });

  it('flags rows that do not reconcile instead of guessing', () => {
    const tx = checkChain(
      [
        { date: '2025-04-02', narration: 'a', dr: 0, cr: 0, amount: 100, balance: 1100, status: 'unclassified' },
        { date: '2025-04-03', narration: 'b', dr: 0, cr: 0, amount: 50, balance: 999, status: 'unclassified' },
      ],
      1000
    );
    expect(tx[0].status).toBe('ok');
    expect(tx[1].status).toBe('mismatch');
  });

  it('asks for a password for encrypted Excel and opens it with the right one', async () => {
    const enc = await officecrypto.encrypt(sampleXlsx(), { password: 'test-pass-123' });
    await expect(parseStatementBuffer(enc, 'stmt.xlsx', 'stmt')).rejects.toMatchObject({ code: 'PASSWORD_REQUIRED' });
    await expect(parseStatementBuffer(enc, 'stmt.xlsx', 'stmt', 'wrong')).rejects.toMatchObject({ code: 'PASSWORD_INCORRECT' });
    const r = await parseStatementBuffer(enc, 'stmt.xlsx', 'stmt', 'test-pass-123');
    expect(r.transactions).toHaveLength(2);
    expect(r.counts.ok).toBe(2);
  }, 30000); // three password-protected decrypts; slow under a full parallel run

  it('maps file names to Tally bank ledgers', () => {
    expect(detectAccount('Canara bank 0221.xlsx')).toBe('Canara Bank 0221');
    expect(detectAccount('HDFC/UNLOCKED PDF.xlsx')).toBe('HDFC Bank 4522');
    expect(detectAccount('2329072 (1).xlsx')).toBeNull();
  });
});
