import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/webFolderStore', () => ({ readJson: vi.fn(), writeJson: vi.fn(), writeFile: vi.fn(), getFolderName: vi.fn(), restoreFolder: vi.fn() }));
vi.mock('@/lib/tallyApi', () => ({ sendTallyRequest: vi.fn() }));

import { handleWebApi } from '@/lib/webApi';
import type { Tables } from '@/lib/webApi/types';

function memTables(): Tables {
  const data: Record<string, any[]> = {};
  return {
    read: async (n) => JSON.parse(JSON.stringify(data[n] || [])),
    write: async (n, rows) => { data[n] = JSON.parse(JSON.stringify(rows)); },
    writeFile: async () => undefined,
  };
}

async function call(t: Tables, method: string, path: string, body?: any) {
  const res = await handleWebApi(path, { method, body: body ? JSON.stringify(body) : undefined }, t);
  expect(res).not.toBeNull();
  return { status: res!.status, json: await res!.json() };
}

describe('website audit storage API (same shapes as audit_storage_routes.js)', () => {
  it('saves and reloads one Clause 44 / Depreciation / CMA paper per client and year', async () => {
    const t = memTables();
    expect((await call(t, 'POST', '/api/audit-storage/clause44/save', { fy: '2025-26' })).status).toBe(400);

    const saved = await call(t, 'POST', '/api/audit-storage/clause44/save', { client_gstin: ' 27abc ', fy: '2025-26', spend_data: { result: [1] }, summary: { total: 5 } });
    expect(saved.json).toMatchObject({ success: true, client_gstin: '27ABC', fy: '2025-26' });
    await call(t, 'POST', '/api/audit-storage/clause44/save', { client_gstin: '27ABC', fy: '2025-26', spend_data: { result: [2] }, summary: '{"total":9}' });

    const got = (await call(t, 'GET', '/api/audit-storage/clause44/27abc/2025-26')).json;
    expect(got.data).toMatchObject({ id: 1, spend_data: { result: [2] }, summary: { total: 9 }, metadata: null });
    expect(got.data.updated_at).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect((await call(t, 'GET', '/api/audit-storage/clause44/OTHER/2025-26')).json).toEqual({ success: true, data: null });

    await call(t, 'POST', '/api/audit-storage/depreciation/save', { clientGstin: 'G1', fy: '2025-26', assets_data: [{ a: 1 }], dta_dtl: { dta: 3 } });
    expect((await call(t, 'GET', '/api/audit-storage/depreciation/G1/2025-26')).json.data).toMatchObject({ assets_data: [{ a: 1 }], dta_dtl: { dta: 3 } });

    await call(t, 'POST', '/api/audit-storage/cma/save', { client_gstin: 'G1', fy: '2025-26', projection_data: { y: 1 }, mpbf_outputs: { m: 2 } });
    expect((await call(t, 'GET', '/api/audit-storage/cma/G1/2025-26')).json.data).toMatchObject({ projection_data: { y: 1 }, mpbf_outputs: { m: 2 } });
  });

  it('keeps every SA 530 and debtors save, newest first', async () => {
    const t = memTables();
    await call(t, 'POST', '/api/audit-storage/sa530/save', { client_gstin: 'G1', fy: 'F', sample_vouchers: [{ v: 1 }] });
    const second = await call(t, 'POST', '/api/audit-storage/sa530/save', { client_gstin: 'G1', fy: 'F', audit_area: 'Sales', parameters: { n: 5 } });
    expect(second.json).toMatchObject({ success: true, id: 2 });
    const samples = (await call(t, 'GET', '/api/audit-storage/sa530/G1/F')).json.samples;
    expect(samples.map((s: any) => s.id)).toEqual([2, 1]);
    expect(samples[0]).toMatchObject({ audit_area: 'Sales', sample_vouchers: [], parameters: { n: 5 } });
    expect(samples[1]).toMatchObject({ audit_area: 'General Sampling', sample_vouchers: [{ v: 1 }] });

    await call(t, 'POST', '/api/audit-storage/debtors/save', { client_gstin: 'g1', fy: 'F', company_name: 'ABC', debtors: [{ d: 1 }], creditors: 'bad' });
    const snaps = (await call(t, 'GET', '/api/audit-storage/debtors/G1/F')).json.snapshots;
    expect(snaps[0]).toMatchObject({ id: 1, company_name: 'ABC', debtors: [{ d: 1 }], creditors: [], metadata: {} });
  });

  it('stores financial statements per taxonomy and lists all of them', async () => {
    const t = memTables();
    await call(t, 'POST', '/api/audit-storage/fin-statements/save', { client_gstin: 'G1', fy: 'F', workspace_data: { a: 1 } });
    await call(t, 'POST', '/api/audit-storage/fin-statements/save', { client_gstin: 'G1', fy: 'F', taxonomy: 'NON-CORPORATE', workspace_data: { b: 2 } });
    expect((await call(t, 'GET', '/api/audit-storage/fin-statements/G1/F/company')).json.data).toMatchObject({ taxonomy_type: 'company', workspace_data: { a: 1 } });
    expect((await call(t, 'GET', '/api/audit-storage/fin-statements/G1/F?taxonomy=non-corporate')).json.data).toMatchObject({ workspace_data: { b: 2 } });
    expect((await call(t, 'GET', '/api/audit-storage/fin-statements/G1/F')).json.workspaces.map((w: any) => w.taxonomy_type)).toEqual(['non-corporate', 'company']);
  });

  it('saves, lists, opens and deletes GST reco runs', async () => {
    const t = memTables();
    const saved = await call(t, 'POST', '/api/audit-storage/reco-runs/save', { client_gstin: 'G1', fy: 'F', run_id: 'r1', summary: { m: 1 }, matched_records: [{ i: 1 }] });
    expect(saved.json).toMatchObject({ success: true, run_id: 'r1' });
    const list = (await call(t, 'GET', '/api/audit-storage/reco-runs/G1/F')).json.runs;
    expect(list).toHaveLength(1);
    expect(list[0]).not.toHaveProperty('matched_records');
    expect((await call(t, 'GET', '/api/audit-storage/reco-runs/detail/r1')).json.data).toMatchObject({ summary: { m: 1 }, matched_records: [{ i: 1 }], vendor_disputes: [] });
    expect((await call(t, 'DELETE', '/api/audit-storage/reco-runs/r1')).json).toMatchObject({ success: true, run_id: 'r1' });
    expect((await call(t, 'DELETE', '/api/audit-storage/reco-runs/r1')).status).toBe(404);
    expect((await call(t, 'GET', '/api/audit-storage/reco-runs/detail/r1')).status).toBe(404);
  });
});
