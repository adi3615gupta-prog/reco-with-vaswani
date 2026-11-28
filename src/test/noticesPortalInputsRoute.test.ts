import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import express from 'express';
import sqlite3 from 'sqlite3';
import type { AddressInfo } from 'net';
import { initGstNoticesDatabase, upsertNotice, getNoticeById } from '../../notices/db.js';
// @ts-ignore: JS module
import setupNoticesRoutes from '../../notices_routes.js';

describe('POST /api/notices/portal-inputs/save', () => {
    let server: any;
    let base = '';
    let db: any;
    let noticeId = '';

    beforeEach(async () => {
        db = new sqlite3.Database(':memory:');
        initGstNoticesDatabase(db);
        await new Promise((r) => setTimeout(r, 50));
        const saved: any = await upsertNotice(db, {
            client_gstin: '27AZNPB4348J1Z4', portal_source: 'PDF_UPLOAD', notice_type: 'DRC-07',
            reference_no: 'ZD271022025452Y', financial_year: '2018-19', total_demanded: 248708, status: 'PENDING_REPLY',
        });
        noticeId = saved?.id || saved;
        const app = express();
        app.use(express.json());
        setupNoticesRoutes(app, db, null);
        server = app.listen(0);
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterEach(async () => {
        await new Promise((r) => server.close(r));
        db.close();
    });

    it('saves inputs for a notice and returns success', async () => {
        const res = await fetch(`${base}/api/notices/portal-inputs/save`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: noticeId, inputs: { apl01Rep: 'CA. Vipul Patel' } }),
        });
        const body: any = await res.json();
        expect(res.status).toBe(200);
        expect(body.success).toBe(true);
        const notice: any = await getNoticeById(db, noticeId);
        expect(JSON.parse(notice.portal_inputs_json)).toEqual({ apl01Rep: 'CA. Vipul Patel' });
    });

    it('returns 400 without an id and 404 for an unknown notice', async () => {
        const bad = await fetch(`${base}/api/notices/portal-inputs/save`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ inputs: {} }) });
        expect(bad.status).toBe(400);
        const missing = await fetch(`${base}/api/notices/portal-inputs/save`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'nope', inputs: {} }) });
        expect(missing.status).toBe(404);
    });
});
