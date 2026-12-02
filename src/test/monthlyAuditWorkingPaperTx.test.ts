import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import sqlite3 from 'sqlite3';
import type { AddressInfo } from 'net';
// @ts-ignore: server module is plain JS
import setupMonthlyAuditRoutes from '../../monthly_audit_routes.js';

describe('Monthly Audit working paper save and sign-off identity', () => {
  let server: import('http').Server;
  let base = '';
  let db: sqlite3.Database;
  let user = { role: 'senior', username: 'partner.one' };

  beforeAll(async () => {
    db = new sqlite3.Database(':memory:');
    const app = express();
    app.use(express.json({ limit: '10mb' }));
    const fakeAuth = (req: any, _res: any, next: any) => { req.user = { ...user }; next(); };
    setupMonthlyAuditRoutes(app, db, '.', fakeAuth);
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

  const hdr = { client_gstin: '27TXGST0000T1Z9', fy: '2026-27', month: 'April', client_name: 'Tx Client' };
  const count = (sql: string, params: any[] = []) =>
    new Promise<number>((resolve, reject) => db.get(sql, params, (err, row: any) => (err ? reject(err) : resolve(row?.n ?? 0))));

  it('a senior approval records the signed-in user as reviewer, not the name sent in the body', async () => {
    user = { role: 'senior', username: 'partner.one' };
    const save = await fetch(`${base}/api/monthly-audits`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...hdr, audit_status: 'SUBMITTED_FOR_REVIEW' })
    });
    expect(save.status).toBe(200);
    const id = (await save.json()).id;
    const approve = await fetch(`${base}/api/monthly-audits/${encodeURIComponent(id)}/senior-review`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'APPROVE', reviewedBy: 'Someone Else', clientGstin: hdr.client_gstin, fy: hdr.fy, month: hdr.month })
    });
    expect(approve.status).toBe(200);
    const row: any = await new Promise(resolve => db.get('SELECT reviewed_by FROM monthly_audits WHERE client_gstin = ? AND fy = ? AND month = ?', [hdr.client_gstin, hdr.fy, hdr.month], (_e, r) => resolve(r)));
    expect(row.reviewed_by).toBe('partner.one');
  });

  it('a header save cannot set the reviewer from the body', async () => {
    user = { role: 'senior', username: 'partner.one' };
    await fetch(`${base}/api/monthly-audits`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...hdr, audit_status: 'APPROVED', reviewed_by: 'Forged Name' })
    });
    const row: any = await new Promise(resolve => db.get('SELECT reviewed_by FROM monthly_audits WHERE client_gstin = ? AND fy = ? AND month = ?', [hdr.client_gstin, hdr.fy, hdr.month], (_e, r) => resolve(r)));
    expect(row.reviewed_by).toBe('partner.one');
  });

  it('the one-call working paper save commits everything when all steps succeed', async () => {
    user = { role: 'senior', username: 'partner.one' };
    const body = {
      header: { ...hdr, month: 'May', audit_status: 'DRAFT' },
      checklists: [{ id: 'chk1', section_key: 'registers', item_key: 'sales_reg', item_title: 'Sales', status: 'Verified' }],
      samples: [],
      verification: { sales: { booksTurnover: 100 } }
    };
    const r = await fetch(`${base}/api/monthly-audits/x/save-working-paper`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    expect(r.status).toBe(200);
    expect(await count("SELECT COUNT(*) AS n FROM audit_checklists WHERE id = 'chk1'")).toBe(1);
  });

  it('when a later step fails, the header and checklists written earlier are rolled back', async () => {
    user = { role: 'senior', username: 'partner.one' };
    await new Promise<void>((resolve, reject) => db.run('DROP TABLE audit_verification_data', err => (err ? reject(err) : resolve())));
    const body = {
      header: { ...hdr, month: 'June', audit_status: 'DRAFT' },
      checklists: [{ id: 'chk2', section_key: 'registers', item_key: 'purchase_reg', item_title: 'Purchase', status: 'Verified' }],
      samples: [],
      verification: { sales: { booksTurnover: 1 } }
    };
    const r = await fetch(`${base}/api/monthly-audits/x/save-working-paper`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    expect(r.status).toBe(500);
    expect(await count("SELECT COUNT(*) AS n FROM monthly_audits WHERE month = 'June'")).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM audit_checklists WHERE id = 'chk2'")).toBe(0);
  });
});
