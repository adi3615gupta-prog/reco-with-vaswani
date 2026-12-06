import { describe, it, expect } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import sqlite3 from 'sqlite3';
import { guardConnection, writeRowsAllOrNothing } from '../../dbTxQueue.js';

function openDb(): Promise<{ db: any }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rows-aon-'));
  const file = path.join(dir, 't.db');
  return new Promise((resolve, reject) => {
    const db: any = new sqlite3.Database(file, (err) => {
      if (err) return reject(err);
      db.run('PRAGMA journal_mode = WAL;', () => {
        db.run('PRAGMA busy_timeout = 10000;', () => {
          guardConnection(db);
          resolve({ db });
        });
      });
    });
  });
}

const plain = (db: any, sql: string, p: any[] = []) =>
  new Promise<void>((res, rej) => db.run(sql, p, (e: any) => (e ? rej(e) : res())));
const all = (db: any, sql: string, p: any[] = []) =>
  new Promise<any[]>((res, rej) => db.all(sql, p, (e: any, r: any[]) => (e ? rej(e) : res(r))));
const close = (db: any) => new Promise<void>((res) => db.close(() => res()));

const HEADER_SQL = 'INSERT INTO t_batch (id, n) VALUES (?, ?)';
const ROW_SQL = 'INSERT INTO t_row (id, batch_id, v) VALUES (?, ?, ?)';

async function setup() {
  const { db } = await openDb();
  await plain(db, 'CREATE TABLE t_batch (id TEXT PRIMARY KEY, n INTEGER)');
  await plain(db, 'CREATE TABLE t_row (id TEXT PRIMARY KEY, batch_id TEXT, v INTEGER CHECK (v >= 0))');
  return db;
}

describe('writeRowsAllOrNothing', () => {
  it('writes the header and every row, and resolves with the row count', async () => {
    const db = await setup();
    const n = await writeRowsAllOrNothing(db, { sql: HEADER_SQL, params: ['b1', 3] }, ROW_SQL, [
      ['r1', 'b1', 1],
      ['r2', 'b1', 2],
      ['r3', 'b1', 3],
    ]);
    expect(n).toBe(3);
    expect((await all(db, 'SELECT id FROM t_row ORDER BY id')).map((r) => r.id)).toEqual(['r1', 'r2', 'r3']);
    expect((await all(db, 'SELECT id FROM t_batch')).length).toBe(1);
    await close(db);
  });

  it('a failing row rolls back the header and the rows written before it', async () => {
    const db = await setup();
    await expect(
      writeRowsAllOrNothing(db, { sql: HEADER_SQL, params: ['b1', 3] }, ROW_SQL, [
        ['r1', 'b1', 1],
        ['r2', 'b1', -5], // violates CHECK (v >= 0)
        ['r3', 'b1', 3],
      ])
    ).rejects.toMatchObject({ code: 'SQLITE_CONSTRAINT' });
    expect((await all(db, 'SELECT id FROM t_row')).length).toBe(0);
    expect((await all(db, 'SELECT id FROM t_batch')).length).toBe(0);
    await close(db);
  });

  it('plain writes work again after a rolled-back batch', async () => {
    const db = await setup();
    await writeRowsAllOrNothing(db, { sql: HEADER_SQL, params: ['b1', 1] }, ROW_SQL, [['r1', 'b1', -1]]).catch(() => {});
    await plain(db, 'INSERT INTO t_batch (id, n) VALUES (?, ?)', ['b2', 9]);
    expect((await all(db, 'SELECT id FROM t_batch')).map((r) => r.id)).toEqual(['b2']);
    await close(db);
  });

  it('an empty row list still writes the header', async () => {
    const db = await setup();
    const n = await writeRowsAllOrNothing(db, { sql: HEADER_SQL, params: ['b1', 0] }, ROW_SQL, []);
    expect(n).toBe(0);
    expect((await all(db, 'SELECT id FROM t_batch')).length).toBe(1);
    await close(db);
  });
});
