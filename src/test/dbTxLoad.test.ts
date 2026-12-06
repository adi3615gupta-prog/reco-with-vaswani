import { describe, it, expect } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import sqlite3 from 'sqlite3';
import { guardConnection, runInTx, txSerialize } from '../../dbTxQueue.js';

function openDb(): Promise<{ db: any; file: string }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'txload-'));
  const file = path.join(dir, 't.db');
  return new Promise((resolve, reject) => {
    const db: any = new sqlite3.Database(file, (err) => {
      if (err) return reject(err);
      db.run('PRAGMA journal_mode = WAL;', () => {
        db.run('PRAGMA busy_timeout = 10000;', () => {
          guardConnection(db);
          resolve({ db, file });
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

describe('plain writes are never absorbed into a transaction', () => {
  it('a plain callback that throws is logged and the connection keeps working', async () => {
    const { db } = await openDb();
    await plain(db, 'CREATE TABLE m (v TEXT)');
    await plain(db, "INSERT INTO m (v) VALUES ('not json')");
    await new Promise<void>((resolve) => {
      db.get('SELECT v FROM m', () => {
        resolve();
        JSON.parse('not json'); // throws inside the callback, as a route would
      });
    });
    await new Promise((r) => setTimeout(r, 50));
    const rows = await all(db, 'SELECT COUNT(*) n FROM m');
    expect(rows[0].n).toBe(1);
    await plain(db, "INSERT INTO m (v) VALUES ('after')");
    expect((await all(db, 'SELECT COUNT(*) n FROM m'))[0].n).toBe(2);
    await close(db);
  });

  it('a statement callback that throws inside a transaction is rolled back and later writes go through at once', async () => {
    const { db } = await openDb();
    await plain(db, 'CREATE TABLE t (id INTEGER PRIMARY KEY, src TEXT)');
    const seen = await new Promise<string>((resolve) => {
      txSerialize(db, () => {
        db.run('BEGIN TRANSACTION');
        db.run('INSERT INTO t (src) VALUES (?)', ['tx'], () => { throw new Error('cb boom'); });
      }, (e: any) => resolve(e.message));
      setTimeout(() => resolve('no-error-reported'), 2000);
    });
    expect(seen).toBe('no-error-reported'); // the callback error is logged; the block is not rejected
    const t0 = Date.now();
    await plain(db, 'INSERT INTO t (src) VALUES (?)', ['after']);
    expect(Date.now() - t0).toBeLessThan(1000);
    const rows = await all(db, 'SELECT src, COUNT(*) n FROM t GROUP BY src');
    expect(rows.find((r) => r.src === 'tx')?.n ?? 0).toBe(0);
    expect(rows.find((r) => r.src === 'after')?.n ?? 0).toBe(1);
    await close(db);
  });

  it('a block that throws after BEGIN is rolled back; the error reaches onError and later writes are not absorbed', async () => {
    const { db } = await openDb();
    await plain(db, 'CREATE TABLE t (id INTEGER PRIMARY KEY, src TEXT)');
    let seen = '';
    await txSerialize(db, () => {
      db.run('BEGIN TRANSACTION');
      db.run('INSERT INTO t (src) VALUES (?)', ['tx']);
      throw new Error('boom');
    }, (e: any) => { seen = e.message; });
    expect(seen).toBe('boom');
    await plain(db, 'INSERT INTO t (src) VALUES (?)', ['after']);
    const rows = await all(db, 'SELECT src, COUNT(*) n FROM t GROUP BY src');
    expect(rows.find((r) => r.src === 'tx')?.n ?? 0).toBe(0);
    expect(rows.find((r) => r.src === 'after')?.n ?? 0).toBe(1);
    await close(db);
  });

  it('sync serialize transaction that rolls back keeps concurrent plain writes', async () => {
    const { db } = await openDb();
    await plain(db, 'CREATE TABLE t (id INTEGER PRIMARY KEY, src TEXT)');
    const outside: Promise<void>[] = [];
    for (let i = 0; i < 20; i++) {
      outside.push(new Promise<void>((res) => setImmediate(() => db.run('INSERT INTO t (src) VALUES (?)', ['outside'], () => res()))));
    }
    await runInTx(db, () => new Promise<void>((resolve) => {
      db.serialize(() => {
        db.run('BEGIN TRANSACTION');
        for (let i = 0; i < 5; i++) db.run('INSERT INTO t (src) VALUES (?)', ['tx']);
        db.run('ROLLBACK', () => resolve());
      });
    }));
    await Promise.all(outside);
    const rows = await all(db, 'SELECT src, COUNT(*) n FROM t GROUP BY src');
    expect(rows.find((r) => r.src === 'outside')?.n ?? 0).toBe(20);
    expect(rows.find((r) => r.src === 'tx')?.n ?? 0).toBe(0);
    await close(db);
  });

  it('control: without the guard the same sync transaction does absorb plain writes', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'txctl-'));
    const db: any = new sqlite3.Database(path.join(dir, 'c.db'));
    await plain(db, 'CREATE TABLE t (id INTEGER PRIMARY KEY, src TEXT)');
    const outside: Promise<void>[] = [];
    for (let i = 0; i < 20; i++) {
      outside.push(new Promise<void>((res) => setImmediate(() => db.run('INSERT INTO t (src) VALUES (?)', ['outside'], () => res()))));
    }
    await new Promise<void>((resolve) => {
      db.serialize(() => {
        db.run('BEGIN TRANSACTION');
        for (let i = 0; i < 5; i++) db.run('INSERT INTO t (src) VALUES (?)', ['tx']);
        db.run('ROLLBACK', () => resolve());
      });
    });
    await Promise.all(outside);
    const rows = await all(db, "SELECT COUNT(*) n FROM t WHERE src = 'outside'");
    expect(rows[0].n).toBeLessThan(20);
    await close(db);
  });

  it('async transaction that rolls back keeps concurrent plain writes', async () => {
    const { db } = await openDb();
    await plain(db, 'CREATE TABLE t (id INTEGER PRIMARY KEY, src TEXT)');
    const outside = Array.from({ length: 20 }, (_, i) =>
      new Promise<void>((res) => setTimeout(() => db.run('INSERT INTO t (src) VALUES (?)', ['outside'], () => res()), i % 3)));
    await expect(runInTx(db, async () => {
      await plain(db, 'BEGIN IMMEDIATE');
      for (let i = 0; i < 5; i++) await plain(db, 'INSERT INTO t (src) VALUES (?)', ['tx']);
      await plain(db, 'ROLLBACK');
      throw new Error('stop after rollback');
    })).rejects.toThrow('stop after rollback');
    await Promise.all(outside);
    const rows = await all(db, 'SELECT src, COUNT(*) n FROM t GROUP BY src');
    expect(rows.find((r) => r.src === 'outside')?.n ?? 0).toBe(20);
    await close(db);
  });

  it('a statement issued from a callback inside the transaction stays inside it', async () => {
    const { db } = await openDb();
    await plain(db, 'CREATE TABLE t (id INTEGER PRIMARY KEY, src TEXT)');
    await runInTx(db, () => new Promise<void>((resolve) => {
      db.serialize(() => {
        db.run('BEGIN TRANSACTION');
        db.all('SELECT 1 AS x', [], () => {
          // queued from inside the callback, before the rollback below is queued
          db.run('INSERT INTO t (src) VALUES (?)', ['nested']);
          db.run('ROLLBACK', () => resolve());
        });
      });
    }));
    const rows = await all(db, 'SELECT COUNT(*) n FROM t');
    expect(rows[0].n).toBe(0);
    await close(db);
  });

  it('txSerialize commits from a finalize callback without deadlock and keeps plain writes', async () => {
    const { db } = await openDb();
    await plain(db, 'CREATE TABLE t (id INTEGER PRIMARY KEY, src TEXT)');
    const outside = Array.from({ length: 20 }, (_, i) =>
      new Promise<void>((res) => setTimeout(() => db.run('INSERT INTO t (src) VALUES (?)', ['outside'], () => res()), i % 4)));
    await new Promise<void>((resolve) => {
      txSerialize(db, () => {
        db.run('BEGIN TRANSACTION');
        const stmt = db.prepare('INSERT INTO t (src) VALUES (?)');
        for (let i = 0; i < 4; i++) stmt.run(['inner']);
        stmt.finalize(() => {
          db.run('COMMIT', () => resolve());
        });
      });
    });
    await Promise.all(outside);
    const rows = await all(db, 'SELECT src, COUNT(*) n FROM t GROUP BY src');
    expect(rows.find((r) => r.src === 'inner')?.n ?? 0).toBe(4);
    expect(rows.find((r) => r.src === 'outside')?.n ?? 0).toBe(20);
    await close(db);
  });

  it('a transaction nested inside a running one does not deadlock', async () => {
    const { db } = await openDb();
    await plain(db, 'CREATE TABLE t (id INTEGER PRIMARY KEY, src TEXT)');
    const result = await runInTx(db, async () => {
      await plain(db, 'INSERT INTO t (src) VALUES (?)', ['outer']);
      return runInTx(db, async () => {
        await plain(db, 'INSERT INTO t (src) VALUES (?)', ['inner']);
        return 'ok';
      });
    });
    expect(result).toBe('ok');
    const rows = await all(db, 'SELECT COUNT(*) n FROM t');
    expect(rows[0].n).toBe(2);
    await close(db);
  });

  it('a failed write with no callback is logged; it does not throw and later writes still work', async () => {
    const { db } = await openDb();
    await plain(db, 'CREATE TABLE t (id TEXT PRIMARY KEY)');
    await plain(db, "INSERT INTO t (id) VALUES ('a')");
    const errors: string[] = [];
    const orig = console.error;
    console.error = (...args: any[]) => { errors.push(String(args[0])); };
    try {
      db.run("INSERT INTO t (id) VALUES ('a')"); // duplicate key, no callback
      await new Promise((r) => setTimeout(r, 100));
    } finally {
      console.error = orig;
    }
    expect(errors.some((m) => m.includes('statement failed'))).toBe(true);
    await plain(db, "INSERT INTO t (id) VALUES ('b')");
    expect((await all(db, 'SELECT COUNT(*) n FROM t'))[0].n).toBe(2);
    await close(db);
  });
});

describe('savepoints and migration helpers', () => {
  it('ROLLBACK TO a savepoint inside a turn keeps the turn open until the work is released', async () => {
    const { db } = await openDb();
    await plain(db, 'CREATE TABLE t (id INTEGER PRIMARY KEY, src TEXT)');
    const outside = Array.from({ length: 10 }, (_, i) =>
      new Promise<void>((res) => setTimeout(() => db.run('INSERT INTO t (src) VALUES (?)', ['outside'], () => res()), i % 3)));
    await runInTx(db, async () => {
      await plain(db, 'SAVEPOINT s1');
      await plain(db, 'INSERT INTO t (src) VALUES (?)', ['sp']);
      await plain(db, 'ROLLBACK TO s1');
      await plain(db, 'RELEASE s1');
    });
    await Promise.all(outside);
    const rows = await all(db, 'SELECT src, COUNT(*) n FROM t GROUP BY src');
    expect(rows.find((r) => r.src === 'sp')?.n ?? 0).toBe(0);
    expect(rows.find((r) => r.src === 'outside')?.n ?? 0).toBe(10);
    await close(db);
  });
});

describe('addColumnDone', () => {
  it('ignores a duplicate column and logs any other migration failure', async () => {
    const { addColumnDone } = await import('../../dbTxQueue.js');
    const logged: string[] = [];
    const orig = console.error;
    console.error = (...args: any[]) => { logged.push(String(args.join(' '))); };
    try {
      addColumnDone(new Error('duplicate column name: client_id'));
      expect(logged).toEqual([]);
      addColumnDone(new Error('disk I/O error'));
      expect(logged.some((m) => m.includes('disk I/O error'))).toBe(true);
    } finally {
      console.error = orig;
    }
  });
});

describe('mixed load', () => {
  it('200 plain writers and 60 transactions (half roll back) never mix', async () => {
    const { db } = await openDb();
    await plain(db, 'CREATE TABLE t (id INTEGER PRIMARY KEY, src TEXT, txid INTEGER)');

    const plainWrites: Promise<void>[] = [];
    for (let i = 0; i < 200; i++) {
      plainWrites.push(new Promise<void>((res) => setTimeout(() => db.run('INSERT INTO t (src, txid) VALUES (?, ?)', ['plain', -1], () => res()), (i * 7) % 25)));
    }

    let committed = 0;
    const txs: Promise<void>[] = [];
    for (let k = 0; k < 60; k++) {
      const commit = k % 2 === 0;
      if (commit) committed++;
      txs.push(runInTx(db, async () => {
        await plain(db, 'BEGIN IMMEDIATE');
        try {
          for (let j = 0; j < 3; j++) await plain(db, 'INSERT INTO t (src, txid) VALUES (?, ?)', ['tx', k]);
          await plain(db, commit ? 'COMMIT' : 'ROLLBACK');
        } catch (err) {
          await plain(db, 'ROLLBACK').catch(() => {});
          throw err;
        }
      }).catch(() => {}));
    }

    await Promise.all([...plainWrites, ...txs]);
    const plainCount = (await all(db, "SELECT COUNT(*) n FROM t WHERE src = 'plain'"))[0].n;
    const txRows = await all(db, "SELECT txid, COUNT(*) n FROM t WHERE src = 'tx' GROUP BY txid");
    expect(plainCount).toBe(200);
    expect(txRows.length).toBe(committed);
    for (const r of txRows) expect(r.n).toBe(3);
    await close(db);
  }, 60_000);
});
