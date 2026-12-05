import { describe, it, expect, vi, afterEach } from 'vitest';
import { generateMonthlyAuditPdfAsync } from '../lib/monthlyAuditPdf';
import { loadInterFonts } from '../lib/monthlyAuditFont';
import { autoPopulateMonthlyAudit } from '../lib/monthlyAuditEngine';
import type { MonthlyAuditExportBundle } from '../lib/monthlyAuditExcel';

async function sampleBundle(): Promise<MonthlyAuditExportBundle> {
    const auto = await autoPopulateMonthlyAudit({
        clientGstin: '27AAGCD4105L1ZO',
        clientName: 'DYP INFRAPROJECTS PRIVATE LIMITED',
        fy: '2025-26',
        month: 'October',
        existingGstData: { r1Turnover: 2500000, gstr3bTurnover: 2000000, twoBPurchases: 1800000, twoBTax: 324000 },
    });
    return {
        header: auto.header,
        checklists: auto.checklists,
        verification: auto.verification,
        observations: [],
        pendingPoints: [],
    } as MonthlyAuditExportBundle;
}

describe('monthly audit Inter font loading', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('falls back to Helvetica when the font fetch fails, and still makes a PDF', async () => {
        vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
        expect(await loadInterFonts()).toBeNull();
        const result = await generateMonthlyAuditPdfAsync(await sampleBundle(), { autoDownload: false, checkExtras: {} });
        expect(result.blob.size).toBeGreaterThan(1000);
    });

    it('rejects an HTML body served with status 200 and does not cache it', async () => {
        const spy = vi.fn(async () => new Response('<!doctype html><html></html>', { status: 200 }));
        vi.stubGlobal('fetch', spy);
        expect(await loadInterFonts()).toBeNull();
        const calls = spy.mock.calls.length;
        expect(await loadInterFonts()).toBeNull();
        expect(spy.mock.calls.length).toBeGreaterThan(calls);
    });

    it('caches loaded fonts so a second call does not refetch', async () => {
        const spy = vi.fn(async () => new Response(new Uint8Array([0, 1, 0, 0, 9, 9])));
        vi.stubGlobal('fetch', spy);
        const first = await loadInterFonts();
        const calls = spy.mock.calls.length;
        const second = await loadInterFonts();
        expect(first).not.toBeNull();
        expect(second).toBe(first);
        expect(spy.mock.calls.length).toBe(calls);
    });
});
