import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import os from 'os';
import net from 'net';
import path from 'path';
import { spawn, ChildProcess } from 'child_process';
import sqlite3 from 'sqlite3';

// Runs the real server.js against a throwaway data root, so the routes are tested as they ship.
let child: ChildProcess | undefined;
let base = '';
let dbFile = '';
let serverLog = '';
const PERIOD = '042026';

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as net.AddressInfo).port;
      srv.close(() => resolve(port));
    });
  });
}

async function req(method: string, p: string, body?: unknown): Promise<{ status: number; body: any }> {
  const r = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await r.json().catch(() => null);
  return { status: r.status, body: json };
}

function sqlRun(sql: string, params: unknown[] = []): Promise<void> {
  return new Promise((resolve, reject) => {
    const db = new sqlite3.Database(dbFile);
    db.run('PRAGMA busy_timeout = 10000;', () => {
      db.run(sql, params, (err) => {
        db.close();
        err ? reject(err) : resolve();
      });
    });
  });
}

let seq = 0;
const uniqueGstin = () => `T${Date.now().toString(36)}${(seq++).toString(36)}`.toUpperCase().padEnd(15, 'X').slice(0, 15);
const invoice = (inum: string, txval = 100) => ({ ctin: '29AAAAA0000A1Z5', inum, idt: '01-04-2026', txval });
const storedCount = async (gstin: string, period = PERIOD) =>
  (await req('GET', `/api/ims/invoices/${gstin}?period=${period}`)).body?.count ?? -1;
const isListed = async (gstin: string) =>
  ((await req('GET', '/api/clients')).body as any[]).some((c) => c.gstin === gstin);

beforeAll(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbfix-'));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  dbFile = path.join(root, 'database', 'network_data.db');
  child = spawn(process.execPath, ['server.js'], {
    cwd: process.cwd(),
    env: { ...process.env, SERVER_PORT: String(port), DATA_ROOT: root, USER_DATA_PATH: path.join(root, 'userdata') },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stdout?.on('data', (d) => { serverLog += String(d); });
  child.stderr?.on('data', (d) => { serverLog += String(d); });

  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      await fetch(`${base}/api/clients`); // any answer means the server is up (it may say "not activated")
      break;
    } catch {
      /* not up yet */
    }
    if (Date.now() > deadline || child.exitCode !== null) {
      throw new Error(`server did not start:\n${serverLog.slice(-1500)}`);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  // The API is gated on an activated office; a throwaway test office stands in for a real activation
  await sqlRun(`INSERT OR REPLACE INTO app_config (key, value) VALUES ('office_id', 'TEST_OFFICE')`);
}, 90_000);

afterAll(() => {
  child?.kill();
});

describe('client delete and re-add', () => {
  it('a deleted client disappears, and adding it again brings it back', async () => {
    const gstin = uniqueGstin();
    const id = `c-${gstin}`;
    const body = { id, gstin, trade_name: 'Alpha', legal_name: 'Alpha LLP' };
    expect((await req('POST', '/api/clients', body)).status).toBe(200);
    expect((await req('DELETE', `/api/clients/${id}`)).body.success).toBe(true);
    expect(await isListed(gstin)).toBe(false);
    expect((await req('POST', '/api/clients', body)).status).toBe(200);
    expect(await isListed(gstin)).toBe(true);
  });

  it('deleting an unknown client returns 404, not success', async () => {
    const res = await req('DELETE', '/api/clients/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });
});

describe('damaged stored data', () => {
  it('a company memory row that is not JSON gets a 500, and the server keeps answering', async () => {
    await sqlRun(`INSERT OR REPLACE INTO gstin_memory (company_name, memory_data) VALUES ('BROKEN-MEM', 'not json')`);
    const res = await req('GET', '/api/memory/BROKEN-MEM');
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect((await req('GET', '/api/clients')).status).toBe(200);
  });
});

describe('TDS reset', () => {
  it('asks for the confirmation word', async () => {
    const res = await req('POST', '/api/tds/reset', {});
    expect(res.status).toBe(400);
  });

  it('clears the TDS transaction tables and says so', async () => {
    await sqlRun(`INSERT OR REPLACE INTO Tally_Ledgers (id, ledger_name) VALUES ('tl-reset', 'RESET-ME')`);
    const res = await req('POST', '/api/tds/reset', { confirm: 'RESET_ALL_TDS_DATA' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const left = (await req('GET', '/api/clients')).status; // server still answers
    expect(left).toBe(200);
  });

  it('when the last table cannot be cleared, nothing is cleared and the reply is a failure', async () => {
    await sqlRun(`INSERT OR REPLACE INTO Tally_Ledgers (id, ledger_name) VALUES ('tl-keep', 'KEEP-ME')`);
    // a row must exist: a BEFORE DELETE trigger does not fire on an empty table
    await sqlRun(`INSERT OR REPLACE INTO Party_Masters (id, party_name) VALUES ('pm-keep', 'PM-KEEP')`);
    await sqlRun(`CREATE TRIGGER IF NOT EXISTS block_party_delete BEFORE DELETE ON Party_Masters BEGIN SELECT RAISE(ABORT, 'blocked'); END`);
    try {
      const res = await req('POST', '/api/tds/reset', { confirm: 'RESET_ALL_TDS_DATA' });
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
    } finally {
      await sqlRun('DROP TRIGGER IF EXISTS block_party_delete');
    }
    const kept = await new Promise<number>((resolve, reject) => {
      const d = new sqlite3.Database(dbFile);
      d.get(`SELECT COUNT(*) n FROM Tally_Ledgers WHERE ledger_name = 'KEEP-ME'`, (e, r: any) => {
        d.close();
        e ? reject(e) : resolve(r.n);
      });
    });
    expect(kept).toBe(1);
  });
});

describe('IMS ingest', () => {
  it('an empty upload does not purge stored invoices; a real upload removes ghosts', async () => {
    const gstin = uniqueGstin();
    const a = invoice('A1');
    const b = invoice('B2');
    const c = invoice('C3');
    expect((await req('POST', '/api/ims/ingest', { gstin, period: PERIOD, invoices: [a, b, c] })).status).toBe(200);
    expect(await storedCount(gstin)).toBe(3);

    expect((await req('POST', '/api/ims/ingest', { gstin, period: PERIOD, invoices: [] })).status).toBe(200);
    expect(await storedCount(gstin)).toBe(3);

    // A1 stays; B2 and C3 are no longer on the portal, so they are purged before COMMIT
    expect((await req('POST', '/api/ims/ingest', { gstin, period: PERIOD, invoices: [a] })).status).toBe(200);
    expect(await storedCount(gstin)).toBe(1);
  });

  it('one bad row fails the whole upload: nothing from it is saved', async () => {
    const gstin = uniqueGstin();
    await sqlRun(`CREATE TRIGGER IF NOT EXISTS fail_bad_row BEFORE INSERT ON ims_invoices WHEN NEW.inum = 'BOOM' BEGIN SELECT RAISE(ABORT, 'boom'); END;`);
    try {
      const res = await req('POST', '/api/ims/ingest', {
        gstin,
        period: PERIOD,
        invoices: [invoice('X1'), invoice('BOOM'), invoice('X3')],
      });
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(await storedCount(gstin)).toBe(0);
    } finally {
      await sqlRun('DROP TRIGGER IF EXISTS fail_bad_row');
    }
  });

  it('a malformed row gets a 500 answer (no hang) and the server keeps working', async () => {
    const gstin = uniqueGstin();
    const res = await req('POST', '/api/ims/ingest', { gstin, period: PERIOD, invoices: [null] });
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(await storedCount(gstin)).toBe(0);
    const id = `after-${gstin}`;
    expect((await req('POST', '/api/clients', { id, gstin: uniqueGstin(), trade_name: 'After', legal_name: 'After' })).status).toBe(200);
  });

  it('deleting an IMS client removes its invoices in the same reply', async () => {
    const gstin = uniqueGstin();
    await req('POST', '/api/ims/ingest', { gstin, period: PERIOD, invoices: [invoice('D1'), invoice('D2')] });
    expect(await storedCount(gstin)).toBe(2);

    const res = await req('DELETE', `/api/ims/clients/${gstin}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(await storedCount(gstin)).toBe(0);
  });

  it('overlapping client writes, ingests and empty ingests all succeed and nothing is lost', async () => {
    const periods = ['052026', '062026', '072026', '082026'];
    const clientGstins = Array.from({ length: 20 }, () => uniqueGstin());
    const ingestGstin = uniqueGstin();
    const tasks: Promise<{ status: number; body: any }>[] = [];

    clientGstins.forEach((g, i) =>
      tasks.push(req('POST', '/api/clients', { id: `ov-${g}`, gstin: g, trade_name: `Load ${i}`, legal_name: `Load ${i}` }))
    );
    for (const p of periods) {
      const rows = [invoice(`${p}-1`), invoice(`${p}-2`), invoice(`${p}-3`), invoice(`${p}-4`)];
      tasks.push(req('POST', '/api/ims/ingest', { gstin: ingestGstin, period: p, invoices: rows }));
      tasks.push(req('POST', '/api/ims/ingest', { gstin: ingestGstin, period: p, invoices: [] }));
    }

    const results = await Promise.all(tasks);
    expect(results.filter((r) => r.status !== 200)).toEqual([]);

    const listed = (await req('GET', '/api/clients')).body as any[];
    expect(clientGstins.filter((g) => listed.some((c) => c.gstin === g)).length).toBe(20);
    for (const p of periods) expect(await storedCount(ingestGstin, p)).toBe(4);
  });
});
