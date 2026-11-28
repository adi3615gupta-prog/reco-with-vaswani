import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import sqlite3 from 'sqlite3';
import {
  bulkSaveGstr2bInvoices,
  initGstr2bDatabase
} from '../../gstr2b/db.js';
import {
  periodKeyOf,
  roundPaise,
  ensureStorageTables,
  saveRawPayload,
  logPortalDownload,
  savePortal3bSummary
} from '../../gstr2b/storage.js';

const open = () => new sqlite3.Database(':memory:');
const all = (db: sqlite3.Database, sql: string, params: any[] = []) =>
  new Promise<any[]>((resolve, reject) => db.all(sql, params, (e, rows) => (e ? reject(e) : resolve(rows))));

describe('period key (YYYYMM)', () => {
  it('maps every period spelling to the same key', () => {
    expect(periodKeyOf('April 2026')).toBe('202604');
    expect(periodKeyOf('April,2026')).toBe('202604');
    expect(periodKeyOf('042026')).toBe('202604');
    expect(periodKeyOf('2026-04')).toBe('202604');
    expect(periodKeyOf("Apr'26")).toBe('202604');
    expect(periodKeyOf('March 2027')).toBe('202703');
  });

  it('returns null for things that are not months', () => {
    expect(periodKeyOf('')).toBeNull();
    expect(periodKeyOf('FY 2026-27')).toBeNull();
    expect(periodKeyOf('132026')).toBeNull();
  });
});

describe('money rounding', () => {
  it('rounds to paise and treats bad input as zero', () => {
    expect(roundPaise(0.1 + 0.2)).toBe(0.3);
    expect(roundPaise('1234.567')).toBe(1234.57);
    expect(roundPaise(undefined)).toBe(0);
    expect(roundPaise('abc')).toBe(0);
  });
});

describe('storage tables', () => {
  let db: sqlite3.Database;
  beforeEach(async () => { db = open(); await ensureStorageTables(db); });
  afterEach(() => db.close());

  it('creates the tables and is safe to run twice', async () => {
    await ensureStorageTables(db);
    const names = (await all(db, `SELECT name FROM sqlite_master WHERE type='table'`)).map(r => r.name);
    expect(names).toEqual(expect.arrayContaining(['gstr2b_raw_payloads', 'portal_download_log', 'gstr3b_portal_summary']));
  });

  it('stores a raw payload once per content and keeps the original text', async () => {
    const json = '{"data":{"gstin":"27AAGCD4105L1ZO"}}';
    const first = await saveRawPayload(db, { gstin: '27aagcd4105l1zo', formType: 'gstr2b', period: 'April 2026', source: 'TEST', payload: json });
    const again = await saveRawPayload(db, { gstin: '27AAGCD4105L1ZO', formType: 'GSTR2B', period: '042026', source: 'TEST', payload: json });
    expect(first.stored).toBe(true);
    expect(again.duplicate).toBe(true);
    const rows = await all(db, `SELECT period_key, payload, form_type FROM gstr2b_raw_payloads`);
    expect(rows).toHaveLength(1);
    expect(rows[0].payload).toBe(json);
    expect(rows[0].period_key).toBe('202604');
    expect(rows[0].form_type).toBe('GSTR2B');
  });

  it('keeps a second, different payload for the same month as history', async () => {
    await saveRawPayload(db, { gstin: '27AAGCD4105L1ZO', formType: 'GSTR2B', period: 'April 2026', payload: '{"v":1}' });
    await saveRawPayload(db, { gstin: '27AAGCD4105L1ZO', formType: 'GSTR2B', period: 'April 2026', payload: '{"v":2}' });
    expect(await all(db, `SELECT id FROM gstr2b_raw_payloads`)).toHaveLength(2);
  });

  it('rejects a payload with no period', async () => {
    await expect(saveRawPayload(db, { gstin: '27AAGCD4105L1ZO', formType: 'GSTR2B', period: 'bad', payload: '{}' }))
      .rejects.toThrow();
  });

  it('writes download log rows with the period key', async () => {
    await logPortalDownload(db, { gstin: '27aagcd4105l1zo', formType: 'gstr2b', period: 'August 2026', action: 'DOWNLOAD', status: 'OK', message: 'json saved' });
    const rows = await all(db, `SELECT client_gstin, form_type, period_key, action, status FROM portal_download_log`);
    expect(rows).toEqual([{ client_gstin: '27AAGCD4105L1ZO', form_type: 'GSTR2B', period_key: '202608', action: 'DOWNLOAD', status: 'OK' }]);
  });

  it('never overwrites a stored 3B summary with an empty fetch', async () => {
    await savePortal3bSummary(db, { gstin: '27AAGCD4105L1ZO', fy: '2026-27', period: 'April 2026', status: 'FETCHED', summary: { tax: 100 }, taxPayable: { total: 50 } });
    const empty = await savePortal3bSummary(db, { gstin: '27AAGCD4105L1ZO', fy: '2026-27', period: 'April 2026', status: 'EMPTY' });
    expect(empty.stored).toBe(false);
    const row = (await all(db, `SELECT summary_json, tax_payable_json, status FROM gstr3b_portal_summary`))[0];
    expect(JSON.parse(row.summary_json)).toEqual({ tax: 100 });
    expect(JSON.parse(row.tax_payable_json)).toEqual({ total: 50 });
    expect(row.status).toBe('FETCHED');
  });

  it('updates the 3B summary for the same month when new data arrives', async () => {
    await savePortal3bSummary(db, { gstin: '27AAGCD4105L1ZO', period: '042026', summary: { tax: 100 } });
    await savePortal3bSummary(db, { gstin: '27AAGCD4105L1ZO', period: 'April 2026', summary: { tax: 120 } });
    const rows = await all(db, `SELECT summary_json FROM gstr3b_portal_summary`);
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0].summary_json)).toEqual({ tax: 120 });
  });
});

describe('invoice save uses paise and the period key', () => {
  it('rounds amounts to paise and stores the YYYYMM period key on each invoice', async () => {
    const db = open();
    initGstr2bDatabase(db);
    await new Promise(resolve => setTimeout(resolve, 50)); // schema statements run asynchronously
    await bulkSaveGstr2bInvoices(db, '27AAGCD4105L1ZO', 'April 2026', [{
      section: 'B2B', return_period: 'April 2026', ctin: '27AAACR8220N1Z4', supplier_name: 'X', inum: 'INV/1',
      idt: '10-04-2026', inv_typ: 'Regular', pos: '27', rchrg: 'N', itc_available: 'Y',
      txval: 1000.005, igst: 0, cgst: 90.004, sgst: 90.004, cess: 0, total_val: 1180.013,
      source_period: '042026', filing_date: '11/05/2026'
    }], null, null, {});
    const row = (await all(db, `SELECT txval, cgst, sgst, total_val, period_key FROM gstr2b_invoices`))[0];
    expect(row.txval).toBe(1000.01);
    expect(row.cgst).toBe(90);
    expect(row.total_val).toBe(1180.01);
    expect(row.period_key).toBe('202604');
    db.close();
  });
});
