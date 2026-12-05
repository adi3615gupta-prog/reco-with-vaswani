import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import sqlite3 from 'sqlite3';
import type { AddressInfo } from 'net';
import fs from 'fs';
import path from 'path';
// @ts-ignore: server module is plain JS
import setupMonthlyAuditRoutes from '../../monthly_audit_routes.js';

// The release route (POST /api/monthly-audits/:id/release-client) reads the stored verification data,
// so a browser that skips its own check still cannot release with an open High query.
describe('release-client refuses while a High query is open', () => {
    let server: import('http').Server;
    let base = '';

    beforeAll(async () => {
        const db = new sqlite3.Database(':memory:');
        const app = express();
        app.use(express.json());
        const fakeAuth = (req: any, _res: any, next: any) => { req.user = { role: 'senior', username: 'partner' }; next(); };
        setupMonthlyAuditRoutes(app, db, '.', fakeAuth);
        server = app.listen(0);
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

    const issue = (severity: 'High' | 'Medium') => ({
        kind: 'duplicate', severity, ledger: 'Site Labour', group: 'Direct', date: '2026-10-13',
        voucherType: 'Journal', voucherNumber: '1493', amount: 80000, reason: ''
    });
    const cashCompliance = (severity: 'High' | 'Medium', queryCleared: Record<string, boolean> = {}) => ({
        partyLedgers: [], capitalLedgers: [], provisionLedgers: [], queryCleared,
        expenseAnalysis: { directTotal: 0, indirectTotal: 0, directSharePct: 0, months: [], ledgers: [], issues: [issue(severity)] }
    });

    const approveAndRelease = async (id: string, month: string, cc: unknown) => {
        const header = { client_gstin: '27TESTG0000T1Z9', fy: '2026-27', month, client_name: 'Test Client', audit_status: 'APPROVED' };
        const save = await fetch(`${base}/api/monthly-audits/${id}/save-working-paper`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ header, checklists: [], verification: { cashCompliance: cc } })
        });
        expect(save.status).toBe(200);
        const r = await fetch(`${base}/api/monthly-audits/${id}/release-client`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ channel: 'DIRECTORY', gstin: header.client_gstin, fy: header.fy, month })
        });
        return { status: r.status, body: await r.json() };
    };

    it('refuses release while a High query is open', async () => {
        const res = await approveAndRelease('AUD_HIGH', 'April', cashCompliance('High'));
        expect(res.status).toBe(409);
        expect(res.body.error).toMatch(/Release blocked: 1 High query/);
    });

    it('allows release when only Medium queries are open', async () => {
        const res = await approveAndRelease('AUD_MED', 'May', cashCompliance('Medium'));
        expect(res.status).toBe(200);
        expect(res.body.audit_status).toBe('RELEASED');
    });

    it('refuses release when no verification data was saved, and the audit stays APPROVED', async () => {
        const header = { id: 'AUD_NOVER', client_gstin: '27TESTG0000T1Z9', fy: '2026-27', month: 'July', client_name: 'Test Client', audit_status: 'APPROVED' };
        const save = await fetch(`${base}/api/monthly-audits`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(header)
        });
        expect(save.status).toBe(200);
        const r = await fetch(`${base}/api/monthly-audits/AUD_NOVER/release-client`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ channel: 'DIRECTORY', gstin: header.client_gstin, fy: header.fy, month: header.month })
        });
        expect(r.status).toBe(409);
        expect((await r.json()).error).toBe('Release blocked: verification data not saved');
        const got = await (await fetch(`${base}/api/monthly-audits/AUD_NOVER`)).json();
        expect(got.verificationData).toBeNull();
        expect(got.audit.audit_status).toBe('APPROVED');
    });

    it('allows release once the High query is cleared', async () => {
        const cleared = { 'expense|duplicate|SITE LABOUR|2026-10-13|Journal|1493|80000': true };
        const res = await approveAndRelease('AUD_CLEARED', 'June', cashCompliance('High', cleared));
        expect(res.status).toBe(200);
    });
});

// The page's release handler (source check: the handler is not exported, so its calls are read from the page source)
describe('handleReleaseToClient saves in the right order with the right status', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../pages/MonthlyAuditSuite.tsx'), 'utf8');
    const start = src.indexOf('const handleReleaseToClient');
    const body = src.slice(start, src.indexOf('// ─── Observations Management', start));
    const saves = [...body.matchAll(/handleSaveAudit\(([^)]*)\)/g)];

    it('saves (still APPROVED) before the release copy is built', () => {
        expect(start).toBeGreaterThan(-1);
        expect(saves.length).toBe(2);
        expect(saves[0][1].trim()).toBe('false');
        expect(saves[0].index!).toBeLessThan(body.indexOf('releaseCopyHeader('));
        expect(saves[0].index!).toBeLessThan(body.indexOf('/release-client'));
    });

    it('the save after the release sends RELEASED, never the stale APPROVED header', () => {
        expect(saves[1].index!).toBeGreaterThan(body.indexOf("auditStatus: 'RELEASED'"));
        expect(saves[1][1].replace(/\s/g, '')).toBe("false,'RELEASED'");
    });

    it('page state after release carries releasedBy from the release copy', () => {
        expect(body).toMatch(/releasedBy: releasedHeader\.releasedBy/);
    });
});
