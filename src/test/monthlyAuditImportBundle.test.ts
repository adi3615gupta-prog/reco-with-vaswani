import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import sqlite3 from 'sqlite3';
import { initMonthlyAuditDatabase } from '../../monthly_audit_routes.js';
import setupMonthlyAuditRoutes from '../../monthly_audit_routes.js';

type Handler = (req: any, res: any) => any;

function captureRoutes(db: sqlite3.Database): Record<string, Handler> {
    const posts: Record<string, Handler> = {};
    const app: any = new Proxy({}, {
        get: (_t, method) => (method === 'post'
            ? (path: string, ...fns: Handler[]) => { posts[path] = fns[fns.length - 1]; }
            : () => undefined),
    });
    setupMonthlyAuditRoutes(app, db, '.', null);
    return posts;
}

function call(handler: Handler, body: any) {
    const res: any = { code: 200, body: undefined, status(c: number) { this.code = c; return this; }, json(b: any) { this.body = b; return this; } };
    return Promise.resolve(handler({ body }, res)).then(() => res);
}

const run = (db: sqlite3.Database, sql: string, params: any[] = []) =>
    new Promise<void>((resolve, reject) => db.run(sql, params, (err) => (err ? reject(err) : resolve())));
const count = (db: sqlite3.Database, table: string) =>
    new Promise<number>((resolve, reject) => db.get(`SELECT COUNT(*) AS n FROM ${table}`, (err, row: any) => (err ? reject(err) : resolve(row.n))));

const audit = { id: 'aud_1', client_gstin: '27ABCDE1234F1Z5', client_name: 'Acme', fy: '2026-27', month: 'April', created_at: '2026-12-05T00:00:00.000Z', updated_at: '2026-12-05T00:00:00.000Z' };

describe('POST /api/monthly-audits/import-bundle', () => {
    let db: sqlite3.Database;
    let handler: Handler;

    beforeEach(() => {
        db = new sqlite3.Database(':memory:');
        initMonthlyAuditDatabase(db);
        handler = captureRoutes(db)['/api/monthly-audits/import-bundle'];
    });

    afterEach(() => new Promise<void>((resolve) => db.close(() => resolve())));

    it('imports a v1 bundle and reports counts', async () => {
        const bundle = { format: 'finpulse-monthly-audit', version: 1, tables: { monthly_audits: [audit] } };
        const res = await call(handler, bundle);
        expect(res.code).toBe(200);
        expect(res.body).toEqual({ success: true, counts: { monthly_audits: 1 } });
        expect(await count(db, 'monthly_audits')).toBe(1);
    });

    it('is idempotent when the same bundle is imported twice', async () => {
        const bundle = { format: 'finpulse-monthly-audit', version: 1, tables: { monthly_audits: [audit] } };
        await call(handler, bundle);
        await call(handler, bundle);
        expect(await count(db, 'monthly_audits')).toBe(1);
    });

    it('rejects a newer version and writes nothing', async () => {
        const bundle = { format: 'finpulse-monthly-audit', version: 2, tables: { monthly_audits: [audit] } };
        const res = await call(handler, bundle);
        expect(res.code).toBe(400);
        expect(res.body.success).toBe(false);
        expect(await count(db, 'monthly_audits')).toBe(0);
    });

    it('ignores tables that are not Monthly Audit tables', async () => {
        const bundle = { format: 'finpulse-monthly-audit', version: 1, tables: { monthly_audits: [audit], users: [{ id: 'x' }] } };
        const res = await call(handler, bundle);
        expect(res.body.counts).not.toHaveProperty('users');
    });
});
