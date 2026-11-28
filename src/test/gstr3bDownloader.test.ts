import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import sqlite3 from 'sqlite3';
import {
  classifyGstr3bResponseUrl,
  normalizeGstr3bSummary,
  monthPeriod,
  sortFyMonths,
  runGstr3bDownload
} from '../../gstr3b/downloader.js';
import { ensureStorageTables } from '../../gstr2b/storage.js';

const GSTIN = '27AAGCD4105L1ZO';
const BASE = 'https://return.gst.gov.in/returns/auth/api/gstr3b';
const open = () => new sqlite3.Database(':memory:');
const all = (db: sqlite3.Database, sql: string, params: any[] = []) =>
  new Promise<any[]>((resolve, reject) => db.all(sql, params, (e, rows) => (e ? reject(e) : resolve(rows))));

/** Minimal stand-in for a Playwright page: records 'response' listeners and lets a fake navigation emit responses. */
function fakePage() {
  const listeners: Array<(r: any) => any> = [];
  return {
    on(_: string, fn: any) { listeners.push(fn); },
    off(_: string, fn: any) { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); },
    emit(url: string, body: any) {
      return Promise.all(listeners.map(fn => fn({ url: () => url, json: async () => body })));
    },
    listenerCount: () => listeners.length
  };
}

describe('portal response classification', () => {
  it('recognises the summary and tax-payable responses only', () => {
    expect(classifyGstr3bResponseUrl(`${BASE}/summary?rtn_prd=042026&gstin=${GSTIN}`)).toBe('SUMMARY');
    expect(classifyGstr3bResponseUrl(`${BASE}/taxpayble?rtn_prd=042026`)).toBe('TAX_PAYABLE');
    expect(classifyGstr3bResponseUrl('https://return.gst.gov.in/returns/auth/api/gstr1/summary?rtn_prd=042026')).toBeNull();
  });
});

describe('summary normalisation', () => {
  it('accepts a normal payload and unwraps data', () => {
    const r = normalizeGstr3bSummary({ status: 'success', data: { gstin: GSTIN, tax: 10 } });
    expect(r).toEqual({ ok: true, summary: { gstin: GSTIN, tax: 10 } });
  });

  it('reports portal errors', () => {
    expect(normalizeGstr3bSummary({ status: 'ERROR', error: { message: 'Server down' } })).toEqual({ ok: false, error: 'Server down' });
    expect(normalizeGstr3bSummary(null).ok).toBe(false);
  });
});

describe('FY month helpers', () => {
  it('maps FY months to calendar periods', () => {
    expect(monthPeriod('April', '2026-27')).toBe('April 2026');
    expect(monthPeriod('December', '2026-27')).toBe('December 2026');
    expect(monthPeriod('January', '2026-27')).toBe('January 2027');
    expect(monthPeriod('March', '2026-27')).toBe('March 2027');
  });

  it('returns months in FY order, unique, and rejects unknown names', () => {
    expect(sortFyMonths(['March', 'April', 'March'])).toEqual(['April', 'March']);
    expect(() => sortFyMonths(['Smarch'])).toThrow(/Unknown month/);
  });
});

describe('runGstr3bDownload', () => {
  let db: sqlite3.Database;
  beforeEach(async () => { db = open(); await ensureStorageTables(db); });
  afterEach(() => db.close());

  it('saves summary and tax payable per month and logs each result', async () => {
    const page = fakePage();
    const navigate = async (p: any, { month }: any) => {
      await p.emit(`${BASE}/summary?rtn_prd=${month}`, { status: 'success', data: { tax: month } });
      await p.emit(`${BASE}/taxpayble?rtn_prd=${month}`, { total: 100 });
    };
    const out = await runGstr3bDownload({ db, gstin: GSTIN, financialYear: '2026-27', months: ['May', 'April'], page, navigate, backToSearch: async () => {}, waitMs: 2000 });
    expect(out.ok).toBe(2);
    expect(out.results.map(r => r.period)).toEqual(['April 2026', 'May 2026']);
    const rows = await all(db, `SELECT period_key, status, summary_json, tax_payable_json FROM gstr3b_portal_summary ORDER BY period_key`);
    expect(rows.map(r => r.period_key)).toEqual(['202604', '202605']);
    expect(JSON.parse(rows[0].summary_json)).toEqual({ tax: 'April' });
    expect(JSON.parse(rows[1].tax_payable_json)).toEqual({ total: 100 });
    const logs = await all(db, `SELECT form_type, action, status FROM portal_download_log ORDER BY period_key`);
    expect(logs.map(l => l.status)).toEqual(['OK', 'OK']);
    expect(page.listenerCount()).toBe(0);
  });

  it('a failed month is logged as an error, keeps earlier stored data, and the run continues', async () => {
    // Existing stored data for April
    await runGstr3bDownload({
      db, gstin: GSTIN, financialYear: '2026-27', months: ['April'], page: fakePage(), waitMs: 500, backToSearch: async () => {},
      navigate: async (p: any) => { await p.emit(`${BASE}/summary?rtn_prd=x`, { data: { keep: true } }); await p.emit(`${BASE}/taxpayble?rtn_prd=x`, { t: 1 }); }
    });
    const out = await runGstr3bDownload({
      db, gstin: GSTIN, financialYear: '2026-27', months: ['April', 'May'], page: fakePage(), waitMs: 500, backToSearch: async () => {},
      navigate: async (p: any, { month }: any) => {
        if (month === 'April') throw new Error('portal timeout');
        await p.emit(`${BASE}/summary?rtn_prd=y`, { data: { may: true } });
      }
    });
    expect(out.results.map(r => r.status)).toEqual(['ERROR', 'OK']);
    const april = (await all(db, `SELECT summary_json FROM gstr3b_portal_summary WHERE period_key = '202604'`))[0];
    expect(JSON.parse(april.summary_json)).toEqual({ keep: true });
    const errs = await all(db, `SELECT message FROM portal_download_log WHERE status = 'ERROR'`);
    expect(errs[0].message).toBe('portal timeout');
  });

  it('an empty fetch does not overwrite a stored summary', async () => {
    await runGstr3bDownload({
      db, gstin: GSTIN, financialYear: '2026-27', months: ['April'], page: fakePage(), waitMs: 500, backToSearch: async () => {},
      navigate: async (p: any) => { await p.emit(`${BASE}/summary?rtn_prd=x`, { data: { first: 1 } }); await p.emit(`${BASE}/taxpayble?rtn_prd=x`, { t: 1 }); }
    });
    const out = await runGstr3bDownload({
      db, gstin: GSTIN, financialYear: '2026-27', months: ['April'], page: fakePage(), waitMs: 500, backToSearch: async () => {},
      navigate: async (p: any) => { await p.emit(`${BASE}/summary?rtn_prd=x`, { status: 'ERROR', error: 'busy' }); }
    });
    expect(out.results[0].status).toBe('ERROR');
    const row = (await all(db, `SELECT summary_json FROM gstr3b_portal_summary`))[0];
    expect(JSON.parse(row.summary_json)).toEqual({ first: 1 });
  });

  it('refuses to run without a logged-in portal page or a valid GSTIN', async () => {
    await expect(runGstr3bDownload({ db, gstin: 'BAD', financialYear: '2026-27', months: ['April'], page: fakePage() })).rejects.toThrow(/GSTIN/);
    await expect(runGstr3bDownload({ db, gstin: GSTIN, financialYear: '2026-27', months: ['April'], page: null })).rejects.toThrow(/portal login/);
  });
});
