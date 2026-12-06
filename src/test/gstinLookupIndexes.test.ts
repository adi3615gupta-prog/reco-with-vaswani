import { describe, it, expect } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import sqlite3 from 'sqlite3';
// Real schema code: the test checks that the GSTIN lookups use an index, not a table scan
import { initGstr1Database } from '../../gstr1/db.js';
import { initGstr2bDatabase } from '../../gstr2b/db.js';

function openSchema(): Promise<any> {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gstinidx-')), 'g.db');
  return new Promise((resolve, reject) => {
    const db: any = new sqlite3.Database(file, async (err) => {
      if (err) return reject(err);
      try {
        initGstr1Database(db);
        initGstr2bDatabase(db);
        await new Promise((r) => setTimeout(r, 500));
        resolve(db);
      } catch (e) {
        reject(e);
      }
    });
  });
}

const plan = (db: any, sql: string) =>
  new Promise<string>((resolve, reject) =>
    db.all(`EXPLAIN QUERY PLAN ${sql}`, sql.match(/\?/g)!.length === 2 ? ['X', '042026'] : ['X'], (e: any, rows: any[]) =>
      e ? reject(e) : resolve(rows.map((r) => r.detail).join(' | ')),
    ),
  );

const queries = [
  'SELECT * FROM gstr2b_invoices WHERE UPPER(TRIM(client_gstin)) = ? AND return_period = ?',
  'SELECT * FROM gstr2b_invoices WHERE UPPER(TRIM(client_gstin)) = ?',
  'SELECT status FROM gstr2b_batches WHERE UPPER(TRIM(client_gstin)) = ? AND return_period = ?',
  'SELECT * FROM tally_2b_posted_entries WHERE UPPER(TRIM(client_gstin)) = ?',
  'SELECT * FROM tally_2b_rejections WHERE UPPER(TRIM(client_gstin)) = ?',
  'SELECT * FROM gstr1_invoices WHERE UPPER(client_gstin) = ? AND return_period = ?',
  'SELECT * FROM gstr1_invoices WHERE UPPER(TRIM(client_gstin)) = ? AND return_period = ?',
  'SELECT * FROM gstr1_batches WHERE UPPER(client_gstin) = ? AND return_period = ?',
  'SELECT * FROM gstr1_summaries WHERE UPPER(client_gstin) = ?',
  'SELECT * FROM gstr1_summaries WHERE UPPER(TRIM(client_gstin)) = ?',
];

describe('the item-column migration keeps the GSTIN indexes', () => {
  it('a gstr2b_invoices table from before the item columns is rebuilt with the expression index', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gstinmig-')), 'g.db');
    const db: any = await new Promise((resolve, reject) => {
      const d: any = new sqlite3.Database(file, (err) => (err ? reject(err) : resolve(d)));
    });
    const run = (sql: string) => new Promise<void>((res, rej) => db.run(sql, (e: any) => (e ? rej(e) : res())));
    await run('CREATE TABLE gstr2b_invoices (id TEXT PRIMARY KEY, batch_id TEXT, client_gstin TEXT, return_period TEXT, section TEXT, ctin TEXT, inum TEXT, idt TEXT)');
    await run('CREATE TABLE gstr2b_batches (id TEXT PRIMARY KEY, client_gstin TEXT, return_period TEXT)');
    initGstr2bDatabase(db);
    await new Promise((r) => setTimeout(r, 800));
    const cols = await new Promise<any[]>((res) => db.all('PRAGMA table_info(gstr2b_invoices)', (_e: any, r: any[]) => res(r)));
    expect(cols.some((c) => c.name === 'item_no')).toBe(true);
    const idx = await new Promise<any[]>((res) => db.all("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'gstr2b_invoices'", (_e: any, r: any[]) => res(r)));
    expect(idx.map((i) => i.name)).toContain('idx_gstr2b_invoices_gstin_expr');
    const p = await plan(db, 'SELECT * FROM gstr2b_invoices WHERE UPPER(TRIM(client_gstin)) = ? AND return_period = ?');
    expect(p).toMatch(/USING (COVERING )?INDEX/);
    db.close();
  });
});

describe('GSTIN lookups use an index', () => {
  it.each(queries)('%s', async (sql) => {
    const db = await openSchema();
    try {
      const p = await plan(db, sql);
      expect(p).toMatch(/USING (COVERING )?INDEX/);
      expect(p).not.toMatch(/^SCAN /);
    } finally {
      db.close();
    }
  });
});
