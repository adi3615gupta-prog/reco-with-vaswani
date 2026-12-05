import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import sqlite3 from 'sqlite3';
import { initMonthlyAuditDatabase } from '../../monthly_audit_routes.js';
import setupMonthlyAuditRoutes from '../../monthly_audit_routes.js';

type Handler = (req: any, res: any) => any;

function captureRoutes(db: sqlite3.Database): { posts: Record<string, Handler>; arity: Record<string, number> } {
    const posts: Record<string, Handler> = {};
    const arity: Record<string, number> = {};
    const app: any = new Proxy({}, {
        get: (_t, method) => (method === 'post'
            ? (path: string, ...fns: Handler[]) => { posts[path] = fns[fns.length - 1]; arity[path] = fns.length; }
            : () => undefined),
    });
    setupMonthlyAuditRoutes(app, db, '.', null);
    return { posts, arity };
}

function call(handler: Handler, body: any) {
    const res: any = { code: 200, body: undefined, status(c: number) { this.code = c; return this; }, json(b: any) { this.body = b; return this; } };
    return Promise.resolve(handler({ body }, res)).then(() => res);
}

const run = (db: sqlite3.Database, sql: string, params: any[] = []) =>
    new Promise<void>((resolve, reject) => db.run(sql, params, (err) => (err ? reject(err) : resolve())));
const get = (db: sqlite3.Database, sql: string, params: any[] = []) =>
    new Promise<any>((resolve, reject) => db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row))));
const count = async (db: sqlite3.Database, table: string) => (await get(db, `SELECT COUNT(*) AS n FROM ${table}`)).n;

const audit = { id: 'aud_1', client_gstin: '27ABCDE1234F1Z5', client_name: 'Acme', fy: '2026-27', month: 'April', created_at: '2026-12-05T00:00:00.000Z', updated_at: '2026-12-05T00:00:00.000Z' };

describe('POST /api/monthly-audits/import-bundle', () => {
    let db: sqlite3.Database;
    let handler: Handler;
    let arity: Record<string, number>;

    beforeEach(() => {
        db = new sqlite3.Database(':memory:');
        initMonthlyAuditDatabase(db);
        const routes = captureRoutes(db);
        handler = routes.posts['/api/monthly-audits/import-bundle'];
        arity = routes.arity;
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

    // C1: the route must not add a second write lock; the app-level prefix lock already covers it.
    it('is registered with the handler only (no route-level lockWrites)', () => {
        expect(arity['/api/monthly-audits/import-bundle']).toBe(1);
    });

    // C2: upsert keeps columns the bundle does not carry (INSERT OR REPLACE would reset them).
    it('re-import keeps columns the bundle does not carry', async () => {
        await run(db, `INSERT INTO monthly_audits (id, client_gstin, client_name, fy, month, created_at, updated_at, cloud_sync_pending) VALUES ('aud_1', '27ABCDE1234F1Z5', 'Acme', '2026-27', 'April', 1, 1, 1)`);
        const bundle = { format: 'finpulse-monthly-audit', version: 1, tables: { monthly_audits: [{ ...audit, client_name: 'Acme Renamed' }] } };
        await call(handler, bundle);
        const row = await get(db, `SELECT client_name, cloud_sync_pending FROM monthly_audits WHERE id = 'aud_1'`);
        expect(row.client_name).toBe('Acme Renamed');
        expect(row.cloud_sync_pending).toBe(1);
    });

    // C3: verification and cash scan rows have no 'id' column; they must import under their own keys.
    it('imports verification rows keyed by audit_id and cash scans keyed by client_gstin+fy', async () => {
        const bundle = {
            format: 'finpulse-monthly-audit',
            version: 1,
            tables: {
                monthly_audits: [audit],
                audit_verification_data: [{ audit_id: 'aud_1', sales_reco_data: '{"a":1}', updated_at: 5 }],
                monthly_audit_cash_scans: [{ client_gstin: '27ABCDE1234F1Z5', fy: '2026-27', snapshot: '{"o":[]}', updated_at: 5 }],
            },
        };
        const res = await call(handler, bundle);
        expect(res.code).toBe(200);
        expect(res.body.counts).toEqual({ monthly_audits: 1, audit_verification_data: 1, monthly_audit_cash_scans: 1 });
        expect(await count(db, 'audit_verification_data')).toBe(1);
        expect(await count(db, 'monthly_audit_cash_scans')).toBe(1);
        // second import does not duplicate
        await call(handler, bundle);
        expect(await count(db, 'audit_verification_data')).toBe(1);
        expect(await count(db, 'monthly_audit_cash_scans')).toBe(1);
    });
});
