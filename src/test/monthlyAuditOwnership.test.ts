import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import sqlite3 from 'sqlite3';
import type { AddressInfo } from 'net';
// @ts-ignore: server module is plain JS
import setupMonthlyAuditRoutes from '../../monthly_audit_routes.js';

describe('Monthly Audit rows stay with their own audit', () => {
  let server: import('http').Server;
  let base = '';
  let db: sqlite3.Database;

  beforeAll(async () => {
    db = new sqlite3.Database(':memory:');
    const app = express();
    app.use(express.json({ limit: '10mb' }));
    const fakeAuth = (req: any, _res: any, next: any) => { req.user = { role: 'senior', username: 'partner.three' }; next(); };
    setupMonthlyAuditRoutes(app, db, '.', fakeAuth);
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

  const post = (path: string, body: unknown, signal?: AbortSignal) =>
    fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  const newAudit = async (gstin: string) =>
    (await (await post('/api/monthly-audits', { client_gstin: gstin, fy: '2026-27', month: 'April', client_name: gstin, audit_status: 'DRAFT' })).json()).id as string;
  const row = (sql: string, params: any[] = []) =>
    new Promise<any>((resolve, reject) => db.get(sql, params, (err, r) => (err ? reject(err) : resolve(r))));

  it('a checklist id used by another audit is refused and the other audit row is unchanged', async () => {
    const a = await newAudit('27OWNA0000A1Z1');
    const b = await newAudit('27OWNB0000B1Z1');
    const first = await post(`/api/monthly-audits/${encodeURIComponent(a)}/checklists/batch`, {
      items: [{ id: 'shared-chk', section_key: 'registers', item_key: 'k', item_title: 'T', status: 'Verified', remarks: 'A remark' }]
    });
    expect(first.status).toBe(200);
    const second = await post(`/api/monthly-audits/${encodeURIComponent(b)}/checklists/batch`, {
      items: [{ id: 'shared-chk', section_key: 'registers', item_key: 'k', item_title: 'T', status: 'Discrepancy Found', remarks: 'B remark' }]
    });
    expect(second.status).toBe(409);
    const r = await row("SELECT audit_id, status, remarks FROM audit_checklists WHERE id = 'shared-chk'");
    expect(r.audit_id).toBe(a);
    expect(r.remarks).toBe('A remark');
  });

  it('a voucher sample id used by another audit is refused', async () => {
    const a = await newAudit('27OWNA0000A2Z1');
    const b = await newAudit('27OWNB0000B2Z1');
    expect((await post(`/api/monthly-audits/${encodeURIComponent(a)}/samples/batch`, {
      samples: [{ id: 'shared-smp', register_key: 'sales', voucher_number: 'S1', amount: 100 }]
    })).status).toBe(200);
    expect((await post(`/api/monthly-audits/${encodeURIComponent(b)}/samples/batch`, {
      samples: [{ id: 'shared-smp', register_key: 'sales', voucher_number: 'S1', amount: 999 }]
    })).status).toBe(409);
    const r = await row("SELECT audit_id, amount FROM audit_voucher_samples WHERE id = 'shared-smp'");
    expect(r.audit_id).toBe(a);
    expect(r.amount).toBe(100);
  });

  it('a working-paper save whose body id differs from the URL id is refused, and nothing is written', async () => {
    const a = await newAudit('27OWNA0000A3Z1');
    const b = await newAudit('27OWNB0000B3Z1');
    const r = await post(`/api/monthly-audits/${encodeURIComponent(a)}/save-working-paper`, {
      header: { id: b, client_gstin: '27OWNB0000B3Z1', fy: '2026-27', month: 'April', audit_status: 'DRAFT' },
      checklists: [{ id: 'mismatch-chk', section_key: 'registers', item_key: 'k', item_title: 'T', status: 'Verified' }],
      samples: [],
      verification: {}
    });
    expect(r.status).toBe(400);
    expect(await row("SELECT COUNT(*) AS n FROM audit_checklists WHERE id = 'mismatch-chk'")).toMatchObject({ n: 0 });
  });

  it('a client that disconnects mid-save does not leave later writes stuck', async () => {
    const a = await newAudit('27OWNA0000A4Z1');
    const controller = new AbortController();
    const aborted = post(`/api/monthly-audits/${encodeURIComponent(a)}/checklists/batch`, {
      items: [{ id: 'abort-chk', section_key: 'registers', item_key: 'k', item_title: 'T', status: 'Verified' }]
    }, controller.signal).catch(() => null);
    controller.abort();
    await aborted;
    const started = Date.now();
    const next = await post(`/api/monthly-audits/${encodeURIComponent(a)}/checklists/batch`, {
      items: [{ id: 'after-abort', section_key: 'registers', item_key: 'k2', item_title: 'T', status: 'Verified' }]
    });
    expect(next.status).toBe(200);
    expect(Date.now() - started).toBeLessThan(4000);
  });
});
