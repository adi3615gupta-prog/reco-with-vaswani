import { describe, it, expect } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import sqlite3 from 'sqlite3';
import { deleteNotice } from '../../notices/db.js';
import { guardConnection } from '../../dbTxQueue.js';

function openDb(): Promise<any> {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'noticedel-')), 'n.db');
  return new Promise((resolve, reject) => {
    const db: any = new sqlite3.Database(file, (err) => {
      if (err) return reject(err);
      guardConnection(db);
      db.run('CREATE TABLE gst_notices (id TEXT PRIMARY KEY)', () =>
        db.run('CREATE TABLE gst_notice_attachments (id TEXT PRIMARY KEY, notice_id TEXT)', () =>
          db.run('CREATE TABLE gst_notice_replies (id TEXT PRIMARY KEY, notice_id TEXT)', () => resolve(db))));
    });
  });
}
const exec = (db: any, sql: string, p: any[] = []) => new Promise<void>((res, rej) => db.run(sql, p, (e: any) => (e ? rej(e) : res())));
const count = (db: any, table: string) => new Promise<number>((res, rej) =>
  db.get(`SELECT COUNT(*) n FROM ${table}`, (e: any, r: any) => (e ? rej(e) : res(r.n))));

describe('notice delete is one transaction', () => {
  it('removes the notice with its attachments and replies', async () => {
    const db = await openDb();
    await exec(db, `INSERT INTO gst_notices (id) VALUES ('n1')`);
    await exec(db, `INSERT INTO gst_notice_attachments (id, notice_id) VALUES ('a1', 'n1'), ('a2', 'n1')`);
    await exec(db, `INSERT INTO gst_notice_replies (id, notice_id) VALUES ('r1', 'n1')`);
    expect(await deleteNotice(db, 'n1')).toEqual({ deleted: true });
    expect(await count(db, 'gst_notices')).toBe(0);
    expect(await count(db, 'gst_notice_attachments')).toBe(0);
    expect(await count(db, 'gst_notice_replies')).toBe(0);
  });

  it('when the final delete fails, the attachments and replies are put back', async () => {
    const db = await openDb();
    await exec(db, `INSERT INTO gst_notices (id) VALUES ('n2')`);
    await exec(db, `INSERT INTO gst_notice_attachments (id, notice_id) VALUES ('a1', 'n2')`);
    await exec(db, `INSERT INTO gst_notice_replies (id, notice_id) VALUES ('r1', 'n2')`);
    await exec(db, `CREATE TRIGGER block_notice_delete BEFORE DELETE ON gst_notices BEGIN SELECT RAISE(ABORT, 'blocked'); END`);
    await expect(deleteNotice(db, 'n2')).rejects.toThrow(/blocked/);
    expect(await count(db, 'gst_notices')).toBe(1);
    expect(await count(db, 'gst_notice_attachments')).toBe(1);
    expect(await count(db, 'gst_notice_replies')).toBe(1);
  });
});
