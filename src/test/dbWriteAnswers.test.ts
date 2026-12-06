import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import os from 'os';
import net from 'net';
import path from 'path';
import http from 'http';
import { spawn, ChildProcess } from 'child_process';
import sqlite3 from 'sqlite3';

// Runs the real server.js against a throwaway data root and a stub license gateway.
// Each write route must answer failure when its database write fails, and success only when it saved.
let child: ChildProcess | undefined;
let stub: http.Server | undefined;
let base = '';
let dbFile = '';
let serverLog = '';
const PERIOD_GSTIN = '29AAAAA0000A1Z5';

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

function sqlGet(sql: string, params: unknown[] = []): Promise<any> {
  return new Promise((resolve, reject) => {
    const db = new sqlite3.Database(dbFile);
    db.get(sql, params, (err, row) => {
      db.close();
      err ? reject(err) : resolve(row);
    });
  });
}

// Makes every insert into `table` fail, so the route's write is the thing that breaks.
const blockInserts = (table: string, when = '') =>
  sqlRun(`CREATE TRIGGER IF NOT EXISTS block_${table} BEFORE INSERT ON ${table} ${when ? `WHEN ${when}` : ''} BEGIN SELECT RAISE(ABORT, 'blocked by test'); END`);
const unblockInserts = (table: string) => sqlRun(`DROP TRIGGER IF EXISTS block_${table}`);
const blockDeletes = (table: string) =>
  sqlRun(`CREATE TRIGGER IF NOT EXISTS nodel_${table} BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT, 'delete blocked by test'); END`);
const unblockDeletes = (table: string) => sqlRun(`DROP TRIGGER IF EXISTS nodel_${table}`);

beforeAll(async () => {
  stub = http.createServer((r, res) => {
    r.resume();
    r.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (r.url?.endsWith('/activateKey')) {
        res.end(JSON.stringify({ officeId: 'OFF-TEST', geminiApiKey: 'AIza-test-key-123456' }));
      } else {
        res.end(JSON.stringify({ allowed: true }));
      }
    });
  });
  await new Promise<void>((resolve) => stub!.listen(0, '127.0.0.1', () => resolve()));
  const stubPort = (stub!.address() as net.AddressInfo).port;

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbwrites-'));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  dbFile = path.join(root, 'database', 'network_data.db');
  child = spawn(process.execPath, ['server.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      SERVER_PORT: String(port),
      DATA_ROOT: root,
      USER_DATA_PATH: path.join(root, 'userdata'),
      LICENSE_API_URL: `http://127.0.0.1:${stubPort}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stdout?.on('data', (d) => { serverLog += String(d); });
  child.stderr?.on('data', (d) => { serverLog += String(d); });

  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      await fetch(`${base}/api/clients`);
      break;
    } catch {
      /* not up yet */
    }
    if (Date.now() > deadline || child.exitCode !== null) {
      throw new Error(`server did not start:\n${serverLog.slice(-1500)}`);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  await sqlRun(`INSERT OR REPLACE INTO app_config (key, value) VALUES ('office_id', 'TEST_OFFICE')`);
}, 90_000);

afterAll(() => {
  child?.kill();
  stub?.close();
});

describe('backup button', () => {
  it('says the upload did not happen instead of reporting a backup', async () => {
    const res = await req('POST', '/api/backup/drive', {});
    expect(res.status).toBe(501);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toMatch(/not set up/);
  });
});

describe('memory and session saves', () => {
  it('a failed memory save is a 500, and nothing is stored', async () => {
    await blockInserts('gstin_memory');
    try {
      const res = await req('POST', '/api/memory/FAIL-CO', { x: 1 });
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
    } finally {
      await unblockInserts('gstin_memory');
    }
    expect(await sqlGet(`SELECT company_name FROM gstin_memory WHERE company_name = 'FAIL-CO'`)).toBeUndefined();
  });

  it('a memory save that works is still a success', async () => {
    const res = await req('POST', '/api/memory/OK-CO', { x: 1 });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('a failed session save is a 500', async () => {
    await blockInserts('sessions');
    try {
      const res = await req('POST', '/api/sessions', { id: 'sess-fail', companyName: 'X', mode: 'm', timestamp: 1 });
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
    } finally {
      await unblockInserts('sessions');
    }
  });

  it('a session save that works is still a success', async () => {
    const res = await req('POST', '/api/sessions', { id: 'sess-ok', companyName: 'X', mode: 'm', timestamp: 2 });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe('GSTR-3B month lock', () => {
  it('a lock that could not be written is a 500, not a saved lock', async () => {
    await blockInserts('gstr3b_month_locks');
    try {
      const res = await req('POST', '/api/returns/month-lock', { gstin: PERIOD_GSTIN, fy: '2026-27', month: '04', locked: true });
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
    } finally {
      await unblockInserts('gstr3b_month_locks');
    }
  });

  it('a lock that is written is saved and reported', async () => {
    const res = await req('POST', '/api/returns/month-lock', { gstin: PERIOD_GSTIN, fy: '2026-27', month: '04', locked: true });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const row = await sqlGet(`SELECT is_locked FROM gstr3b_month_locks WHERE gstin = ? AND fy = ? AND month = ?`, [PERIOD_GSTIN, '2026-27', '04']);
    expect(row?.is_locked).toBe(1);
  });
});

describe('damaged stored rows answer 500 and keep the server up', () => {
  it('a debtors snapshot with broken JSON is a 500 on its GET', async () => {
    await sqlRun(`INSERT INTO audit_debtors_snapshots (client_gstin, fy, company_name, debtors_json, creditors_json, metadata) VALUES ('BADDEBT0000000AA', '2026-27', 'X', 'not json', '[]', '{}')`);
    const res = await req('GET', '/api/audit-storage/debtors/BADDEBT0000000AA/2026-27');
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect((await req('GET', '/api/clients')).status).toBe(200);
  });

  it('a cash-scan snapshot with broken JSON is a 500, not "no snapshot"', async () => {
    await sqlRun(`INSERT INTO monthly_audit_cash_scans (client_gstin, fy, snapshot, updated_at) VALUES ('BADCASH0000000AA', '2026-27', 'not json', 1)`);
    const res = await req('GET', '/api/monthly-audit-cash-scans?client_gstin=BADCASH0000000AA&fy=2026-27');
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
  });
});

describe('schema cleanup', () => {
  it('the email-settings GET still works now that its table is created only at startup', async () => {
    const res = await req('GET', '/api/returns/email-settings');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.isConfigured).toBe(false);
  });

  it('the removed tables are gone from a new database', async () => {
    const names = await new Promise<string[]>((resolve, reject) => {
      const d = new sqlite3.Database(dbFile);
      d.all(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('Staging_Form26AS', 'Tally_Transactions')`, (e, rows: any[]) => {
        d.close();
        e ? reject(e) : resolve(rows.map((r) => r.name));
      });
    });
    expect(names).toEqual([]);
  });
});

describe('GSTR-1 clear is all-or-nothing', () => {
  it('when one delete fails, nothing is cleared and the reply is a failure', async () => {
    await sqlRun(`INSERT INTO gstr1_batches (id, client_gstin, return_period) VALUES ('clr-batch', 'CLRGSTIN0000001A', '042026')`);
    await sqlRun(`INSERT INTO gstr1_summaries (client_gstin, return_period, raw_summary) VALUES ('CLRGSTIN0000001A', '042026', '{}')`);
    await blockDeletes('gstr1_summaries');
    try {
      const res = await req('DELETE', '/api/gstr1/clear/CLRGSTIN0000001A?period=042026');
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
    } finally {
      await unblockDeletes('gstr1_summaries');
    }
    expect((await sqlGet(`SELECT id FROM gstr1_batches WHERE id = 'clr-batch'`))?.id).toBe('clr-batch');
  });

  it('a clear that works removes the batch and says so', async () => {
    const res = await req('DELETE', '/api/gstr1/clear/CLRGSTIN0000001A?period=042026');
    expect(res.status).toBe(200);
    expect(res.body.cleared).toBe(true);
    expect(await sqlGet(`SELECT id FROM gstr1_batches WHERE id = 'clr-batch'`)).toBeUndefined();
  });
});

describe('IMS email password is stored encrypted and a blank field keeps it', () => {
  it('saves the password encrypted, and a later save with a blank password keeps it', async () => {
    const first = await req('POST', '/api/ims/email-settings/save', {
      sender_name: 'Sender', sender_email: 'sender@example.com', app_password: 'abcd efgh ijkl mnop',
    });
    expect(first.status).toBe(200);
    const stored = (await sqlGet(`SELECT app_password FROM ims_email_settings WHERE id = 'primary'`))?.app_password;
    expect(stored).toMatch(/^enc:v1:/);
    expect(stored).not.toContain('abcd');

    const second = await req('POST', '/api/ims/email-settings/save', {
      sender_name: 'Sender 2', sender_email: 'sender@example.com', app_password: '',
    });
    expect(second.status).toBe(200);
    const row = await sqlGet(`SELECT sender_name, app_password FROM ims_email_settings WHERE id = 'primary'`);
    expect(row.sender_name).toBe('Sender 2');
    expect(row.app_password).toBe(stored);
  });
});

describe('activation', () => {
  it('when the serial key cannot be saved, activation fails and says so', async () => {
    await blockInserts('app_config', `NEW.key = 'active_serial_key'`);
    try {
      const res = await req('POST', '/api/activate', { serialKey: 'KEY-FAIL-1', deviceId: 'dev-1', pcName: 'PC', osUser: 'u' });
      expect(res.status).toBe(500);
      expect(res.body.error).toMatch(/could not be saved/);
    } finally {
      await unblockInserts('app_config');
    }
  });

  it('a normal activation saves the serial key and the Gemini key origin', async () => {
    const res = await req('POST', '/api/activate', { serialKey: 'KEY-OK-1', deviceId: 'dev-1', pcName: 'PC', osUser: 'u' });
    expect(res.status).toBe(200);
    expect(res.body.officeId).toBe('OFF-TEST');
    expect((await sqlGet(`SELECT value FROM app_config WHERE key = 'active_serial_key'`))?.value).toBe('KEY-OK-1');
    expect((await sqlGet(`SELECT value FROM app_config WHERE key = 'gemini_key_origin'`))?.value).toBe('cloud_office');
    expect(await sqlGet(`SELECT value FROM app_config WHERE key = 'gemini_api_key'`)).toBeDefined();
  });
});

describe('IMS scan-downloads writes each file all-or-nothing', () => {
  const GSTIN = '29AAAAA0000A1Z5';
  const FILE = `ims-${GSTIN}.json`;
  const scanFolder = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ims-scan-'));
    fs.writeFileSync(
      path.join(dir, FILE),
      JSON.stringify([{ ctin: '27AAAAA1111A1Z5', inum: 'INV-1', idt: '2026-11-05', txval: 100, igst: 18 }])
    );
    return dir;
  };

  it('a failing invoice row answers 500, names the file, and leaves no batch for it', async () => {
    await blockInserts('ims_invoices');
    try {
      const res = await req('POST', '/api/ims/scan-downloads', { period: 'November 2025', customFolder: scanFolder() });
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(res.body.failedFiles.map((f: any) => f.fileName)).toContain(FILE);
      expect((await sqlGet(`SELECT COUNT(*) AS n FROM ims_batches WHERE client_gstin = ?`, [GSTIN]))?.n).toBe(0);
      expect((await sqlGet(`SELECT COUNT(*) AS n FROM ims_invoices WHERE client_gstin = ?`, [GSTIN]))?.n).toBe(0);
    } finally {
      await unblockInserts('ims_invoices');
    }
  });

  it('the same file saves its batch and invoice once the row can be written', async () => {
    const res = await req('POST', '/api/ims/scan-downloads', { period: 'November 2025', customFolder: scanFolder() });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.failedFiles.map((f: any) => f.fileName)).not.toContain(FILE);
    expect((await sqlGet(`SELECT COUNT(*) AS n FROM ims_invoices WHERE client_gstin = ?`, [GSTIN]))?.n).toBe(1);
  });
});
