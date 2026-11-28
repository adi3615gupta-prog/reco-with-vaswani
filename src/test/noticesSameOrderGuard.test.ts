import { describe, it, expect, beforeEach } from 'vitest';
import sqlite3 from 'sqlite3';
import { initGstNoticesDatabase, upsertNotice, findSameOrderReference } from '../../notices/db.js';

describe('same-order guard on re-upload', () => {
    let db: any;
    beforeEach(async () => {
        db = new sqlite3.Database(':memory:');
        initGstNoticesDatabase(db);
        await new Promise((r) => setTimeout(r, 50));
        await upsertNotice(db, {
            client_gstin: '27AZNPB4348J1Z4', portal_source: 'PDF_UPLOAD', notice_type: 'DRC-07',
            reference_no: 'ZD270622069836X', financial_year: '2018-19', issue_date: '12/10/2022',
            tax_demanded: 121630, interest_demanded: 107078, penalty_demanded: 20000, status: 'PENDING_REPLY',
        });
    });

    it('reuses the stored reference for the same order under a new reference', async () => {
        const ref = await findSameOrderReference(db, { gstin: '27AZNPB4348J1Z4', fy: '2018-19', issueDate: '12/10/2022', total: 248708, ref: 'STO/C-129/16(4)/2022-23/B- PUNE' });
        expect(ref).toBe('ZD270622069836X');
    });

    it('does not match a different total or date', async () => {
        expect(await findSameOrderReference(db, { gstin: '27AZNPB4348J1Z4', fy: '2018-19', issueDate: '12/10/2022', total: 1, ref: 'X' })).toBeNull();
        expect(await findSameOrderReference(db, { gstin: '27AZNPB4348J1Z4', fy: '2018-19', issueDate: '17/10/2022', total: 248708, ref: 'X' })).toBeNull();
    });

    it('returns null for a zero total or an unknown client', async () => {
        expect(await findSameOrderReference(db, { gstin: '27AZNPB4348J1Z4', fy: '2018-19', issueDate: '12/10/2022', total: 0, ref: 'X' })).toBeNull();
        expect(await findSameOrderReference(db, { gstin: '99XXXXX0000X1ZX', fy: '2018-19', issueDate: '12/10/2022', total: 248708, ref: 'X' })).toBeNull();
    });
});
