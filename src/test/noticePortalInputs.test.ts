import { describe, it, expect, beforeEach } from 'vitest';
import sqlite3 from 'sqlite3';
import { initGstNoticesDatabase, upsertNotice, getNoticeById, saveNoticePortalInputs } from '../../notices/db.js';

describe('Portal inputs persist with the notice', () => {
    let db: any;
    let noticeId: string;

    beforeEach(async () => {
        db = new sqlite3.Database(':memory:');
        initGstNoticesDatabase(db);
        await new Promise((r) => setTimeout(r, 50));
        const saved: any = await upsertNotice(db, {
            client_gstin: '27AZNPB4348J1Z4',
            portal_source: 'ADDITIONAL_NOTICES',
            notice_type: 'DRC-07',
            reference_no: 'ZD271022025452Y',
            financial_year: '2018-19',
            issue_date: '17/10/2022',
            total_demanded: 248708,
            status: 'PENDING_REPLY',
        });
        noticeId = saved?.id || saved;
    });

    it('stores the inputs and returns them with the notice on the next read', async () => {
        const inputs = { apl01Rep: 'CA. Vipul Patel', drcCaseRef: 'AD270225022705A', apl01PreDepositAmount: '15204' };
        const res: any = await saveNoticePortalInputs(db, noticeId, inputs);
        expect(res.changes).toBe(1);
        const notice: any = await getNoticeById(db, noticeId);
        expect(JSON.parse(notice.portal_inputs_json)).toEqual(inputs);
    });

    it('a second save replaces the first (no stale fields)', async () => {
        await saveNoticePortalInputs(db, noticeId, { drcCaseRef: 'OLD' });
        await saveNoticePortalInputs(db, noticeId, { drcCaseRef: 'NEW' });
        const notice: any = await getNoticeById(db, noticeId);
        expect(JSON.parse(notice.portal_inputs_json)).toEqual({ drcCaseRef: 'NEW' });
    });

    it('reports zero changes for an unknown notice', async () => {
        const res: any = await saveNoticePortalInputs(db, 'missing-id', { drcCaseRef: 'X' });
        expect(res.changes).toBe(0);
    });
});
