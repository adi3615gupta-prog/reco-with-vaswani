import { describe, it, expect } from 'vitest';
import express from 'express';
import sqlite3 from 'sqlite3';
import type { AddressInfo } from 'net';
import { setupAuditStorageRoutes } from '../../audit_storage_routes.js';
import os from 'os';
import fs from 'fs';
import path from 'path';

// Folder writes go to a temp directory, never into the project or the client data folders
const TMP_ROOT = os.tmpdir();

describe('Debtors & creditors snapshot storage (click-to-save)', () => {
    it('saves on POST and returns the same rows on GET', async () => {
        const db = new sqlite3.Database(':memory:');
        const app = express();
        app.use(express.json({ limit: '5mb' }));
        setupAuditStorageRoutes(app, db, TMP_ROOT, null);
        const server = app.listen(0);
        const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

        try {
            const payload = {
                client_gstin: 'test-gstin',
                fy: '2025-26',
                company_name: 'Demo Co',
                debtors: [{ partyName: 'A', totalOutstanding: 1000 }],
                creditors: [{ partyName: 'B', totalOutstanding: 500 }],
                metadata: { fromDate: '2025-04-01', evaluationDate: '2026-03-31' }
            };

            const saved = await fetch(`${base}/api/audit-storage/debtors/save`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            }).then(r => r.json());
            expect(saved.success).toBe(true);
            expect(saved.folder).toBeTruthy();
            expect(fs.existsSync(path.join(saved.folder, 'debtors.json'))).toBe(true);

            const got = await fetch(`${base}/api/audit-storage/debtors/TEST-GSTIN/2025-26`).then(r => r.json());
            expect(got.success).toBe(true);
            expect(got.snapshots).toHaveLength(1);
            expect(got.snapshots[0].company_name).toBe('Demo Co');
            expect(got.snapshots[0].debtors[0].partyName).toBe('A');
            expect(got.snapshots[0].creditors[0].totalOutstanding).toBe(500);
        } finally {
            server.close();
            db.close();
        }
    });

    it('rejects a save without client GSTIN or FY', async () => {
        const db = new sqlite3.Database(':memory:');
        const app = express();
        app.use(express.json());
        setupAuditStorageRoutes(app, db, TMP_ROOT, null);
        const server = app.listen(0);
        const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

        try {
            const res = await fetch(`${base}/api/audit-storage/debtors/save`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ debtors: [], creditors: [] })
            });
            expect(res.status).toBe(400);
        } finally {
            server.close();
            db.close();
        }
    });
});
