import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import sqlite3 from 'sqlite3';
import type { AddressInfo } from 'net';
// @ts-ignore: server module is plain JS
import setupMonthlyAuditRoutes from '../../monthly_audit_routes.js';

describe('Monthly Audit writes are queued, and cloud approvals can be retried', () => {
  let server: import('http').Server;
  let base = '';
  let db: sqlite3.Database;
  let user = { role: 'senior', username: 'partner.two' };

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

  const count = (sql: string, params: any[] = []) =>
    new Promise<number>((resolve, reject) => db.get(sql, params, (err, row: any) => (err ? reject(err) : resolve(row?.n ?? 0))));
  const post = (path: string, body: unknown) =>
    fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  it('a failing working-paper save does not roll back a write that ran at the same time', async () => {
    user = { role: 'senior', username: 'partner.two' };
    // Make the last step of the bundle fail, so the bundle rolls back
    await new Promise<void>((resolve, reject) => db.run('DROP TABLE audit_verification_data', err => (err ? reject(err) : resolve())));
    const hdr = { client_gstin: '27QUEUE0000Q1Z9', fy: '2026-27', month: 'July', client_name: 'Queue Client' };
    const bundle = post('/api/monthly-audits/x/save-working-paper', {
      header: { ...hdr, audit_status: 'DRAFT' },
      checklists: [{ id: 'q1', section_key: 'registers', item_key: 'a', item_title: 'A', status: 'Verified' }],
      samples: [],
      verification: { sales: {} }
    });
    const anchor = await (await post('/api/monthly-audits', { client_gstin: '27QUEUE0000Q1Z9', fy: '2026-27', month: 'June', client_name: 'Queue Client', audit_status: 'DRAFT' })).json();
    const observation = post(`/api/monthly-audits/${encodeURIComponent(anchor.id)}/observations`, {
      obsId: 'obs-q1', title: 'Queued observation', description: 'written while the bundle runs', severity: 'Low', status: 'Open'
    });
    const [b, o] = await Promise.all([bundle, observation]);
    expect(b.status).toBe(500);
    expect(o.status).toBe(200);
    expect(await count("SELECT COUNT(*) AS n FROM audit_observations WHERE id = 'obs-q1'")).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM monthly_audits WHERE month = 'July'")).toBe(0);
  });

  it('several checklist saves sent at once all land', async () => {
    user = { role: 'senior', username: 'partner.two' };
    const ids: string[] = [];
    for (const month of ['January', 'February', 'March', 'December']) {
      ids.push((await (await post('/api/monthly-audits', { client_gstin: '27BURST0000B1Z9', fy: '2026-27', month, client_name: 'Burst', audit_status: 'DRAFT' })).json()).id);
    }
    const reqs = [1, 2, 3, 4].map(i => post(`/api/monthly-audits/${encodeURIComponent(ids[i - 1])}/checklists/batch`, {
      items: [{ id: `burst-${i}`, section_key: 'registers', item_key: `k${i}`, item_title: 'T', status: 'Verified' }]
    }));
    const results = await Promise.all(reqs);
    expect(results.every(r => r.status === 200)).toBe(true);
    expect(await count("SELECT COUNT(*) AS n FROM audit_checklists WHERE id LIKE 'burst-%'")).toBe(4);
  });

  it('a cloud retry flag is set by a senior and listed for retry; a junior cannot set it', async () => {
    user = { role: 'senior', username: 'partner.two' };
    const hdr = { client_gstin: '27CLOUD0000C1Z9', fy: '2026-27', month: 'August', client_name: 'Cloud Client' };
    const saved = await (await post('/api/monthly-audits', { ...hdr, audit_status: 'SUBMITTED_FOR_REVIEW' })).json();
    const id = saved.id;
    await post(`/api/monthly-audits/${encodeURIComponent(id)}/senior-review`, { action: 'APPROVE', clientGstin: hdr.client_gstin, fy: hdr.fy, month: hdr.month });

    user = { role: 'junior', username: 'junior.one' };
    expect((await post(`/api/monthly-audits/${encodeURIComponent(id)}/cloud-sync-state`, { pending: true })).status).toBe(403);

    user = { role: 'senior', username: 'partner.two' };
    expect((await post(`/api/monthly-audits/${encodeURIComponent(id)}/cloud-sync-state`, { pending: true })).status).toBe(200);
    const list = await (await fetch(`${base}/api/monthly-audits/cloud-sync-pending?client_gstin=${hdr.client_gstin}&fy=${hdr.fy}`)).json();
    expect(list.pending.map((p: any) => p.id)).toContain(id);
    expect(list.pending.find((p: any) => p.id === id)?.reviewed_by).toBe('partner.two');

    await post(`/api/monthly-audits/${encodeURIComponent(id)}/cloud-sync-state`, { pending: false });
    const after = await (await fetch(`${base}/api/monthly-audits/cloud-sync-pending?client_gstin=${hdr.client_gstin}&fy=${hdr.fy}`)).json();
    expect(after.pending.map((p: any) => p.id)).not.toContain(id);
  });
});
