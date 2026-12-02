import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import sqlite3 from 'sqlite3';
import type { AddressInfo } from 'net';
// @ts-ignore: server module is plain JS
import setupMonthlyAuditRoutes from '../../monthly_audit_routes.js';

describe('Monthly Audit sign-off status is senior-only on the server', () => {
  let server: import('http').Server;
  let base = '';
  let role = 'junior';

  beforeAll(async () => {
    const db = new sqlite3.Database(':memory:');
    const app = express();
    app.use(express.json());
    const fakeAuth = (req: any, _res: any, next: any) => { req.user = { role, username: 'u' }; next(); };
    setupMonthlyAuditRoutes(app, db, '.', fakeAuth);
    server = app.listen(0);
    const port = (server.address() as AddressInfo).port;
    base = `http://127.0.0.1:${port}`;
  });

  afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

  const post = async (body: Record<string, unknown>) => {
    const r = await fetch(`${base}/api/monthly-audits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return r.status;
  };
  const hdr = { client_gstin: '27TESTG0000T1Z9', fy: '2026-27', month: 'April', client_name: 'Test Client' };

  it('a junior can save a draft but cannot set APPROVED', async () => {
    role = 'junior';
    expect(await post({ ...hdr, audit_status: 'DRAFT' })).toBe(200);
    expect(await post({ ...hdr, audit_status: 'APPROVED' })).toBe(403);
  });

  it('a senior can set APPROVED', async () => {
    role = 'senior';
    expect(await post({ ...hdr, audit_status: 'APPROVED' })).toBe(200);
  });

  it('a junior autosave that repeats the current status is allowed, but cannot downgrade it', async () => {
    role = 'junior';
    expect(await post({ ...hdr, audit_status: 'APPROVED' })).toBe(200);
    expect(await post({ ...hdr, audit_status: 'DRAFT' })).toBe(403);
  });
});
