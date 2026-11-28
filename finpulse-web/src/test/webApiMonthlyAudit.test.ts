import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/webFolderStore', () => ({ readJson: vi.fn(), writeJson: vi.fn(), writeFile: vi.fn(), getFolderName: vi.fn(), restoreFolder: vi.fn() }));
vi.mock('@/lib/tallyApi', () => ({ sendTallyRequest: vi.fn() }));

import { handleWebApi } from '@/lib/webApi';
import type { Tables } from '@/lib/webApi/types';

/** In-memory stand-in for the data folder. */
function memTables() {
  const data: Record<string, any[]> = {};
  const files: Record<string, Uint8Array> = {};
  const t: Tables = {
    read: async (n) => JSON.parse(JSON.stringify(data[n] || [])),
    write: async (n, rows) => { data[n] = JSON.parse(JSON.stringify(rows)); },
    writeFile: async (p, d) => { files[p] = d; },
  };
  return { t, data, files };
}

async function call(t: Tables, method: string, path: string, body?: any) {
  const res = await handleWebApi(path, { method, body: body ? JSON.stringify(body) : undefined }, t);
  expect(res).not.toBeNull();
  return { status: res!.status, json: await res!.json() };
}

describe('website Monthly Audit API (same shapes as monthly_audit_routes.js)', () => {
  it('creates, lists, updates and deletes audit clients', async () => {
    const { t } = memTables();
    const created = await call(t, 'POST', '/api/monthly-audit-clients', { company_name: ' ABC Traders ', gstin: '27abcde1234f1z5' });
    expect(created.json.success).toBe(true);
    expect(created.json.client).toMatchObject({ client_name: 'ABC Traders', gstin: '27ABCDE1234F1Z5', pan: 'ABCDE1234F', is_active: 1 });

    const id = created.json.client.id;
    await call(t, 'PUT', `/api/monthly-audit-clients/${id}`, { company_name: 'ABC Traders Pvt Ltd' });
    const list = await call(t, 'GET', '/api/monthly-audit-clients');
    expect(list.json.clients.map((c: any) => c.client_name)).toEqual(['ABC Traders Pvt Ltd']);

    expect((await call(t, 'DELETE', `/api/monthly-audit-clients/${id}`)).json).toEqual({ success: true, deleted: 1 });
    expect((await call(t, 'POST', '/api/monthly-audit-clients', {})).status).toBe(400);
  });

  it('upserts an audit by gstin+fy+month and returns the full bundle', async () => {
    const { t } = memTables();
    const base = { client_gstin: '27ABCDE1234F1Z5', client_name: 'ABC', fy: '2025-26', month: 'April' };
    const first = await call(t, 'POST', '/api/monthly-audits', { ...base, auditor_name: 'CA X', metadata: { a: 1 } });
    expect(first.json).toEqual({ success: true, id: 'audit_27ABCDE1234F1Z5_2025-26_April', message: 'Monthly audit saved successfully' });
    await call(t, 'POST', '/api/monthly-audits', { ...base, general_summary: 'second save' });

    const list = await call(t, 'GET', '/api/monthly-audits?client_gstin=27ABCDE1234F1Z5&fy=2025-26');
    expect(list.json.audits).toHaveLength(1);
    expect(list.json.audits[0]).toMatchObject({ auditor_name: 'CA X', general_summary: 'second save', metadata: '{}' });

    const id = first.json.id;
    await call(t, 'POST', `/api/monthly-audits/${id}/checklists/batch`, { items: [{ section_key: 's1', item_key: 'i1', item_title: 'Cash', status: 'Done' }] });
    await call(t, 'POST', `/api/monthly-audits/${id}/observations`, { title: 'Late GST', severity: 'High' });
    await call(t, 'POST', `/api/monthly-audits/${id}/samples/batch`, { samples: [{ register_key: 'sales', voucher_number: 'S1', amount: '500' }] });
    await call(t, 'POST', `/api/monthly-audits/${id}/save-verification-data`, { sales: { ok: 1 } });

    const bundle = (await call(t, 'GET', `/api/monthly-audits/${id}`)).json;
    expect(bundle.checklists[0]).toMatchObject({ id: `${id}_s1_i1`, status: 'Done' });
    expect(bundle.observations[0]).toMatchObject({ title: 'Late GST', severity: 'High', risk_category: 'Internal Controls' });
    expect(bundle.voucherSamples[0]).toMatchObject({ id: `samp_${id}_sales_S1`, amount: 500, status: 'Pending' });
    expect(bundle.verificationData).toMatchObject({ audit_id: id, sales_reco_data: '{"ok":1}' });

    expect((await call(t, 'GET', '/api/monthly-audits/nope')).status).toBe(404);
  });

  it('runs the review flow and saves released files into the folder', async () => {
    const { t, files } = memTables();
    const { json: { id } } = await call(t, 'POST', '/api/monthly-audits', { client_gstin: 'G1', client_name: 'ABC', fy: '2025-26', month: 'May' });

    expect((await call(t, 'POST', `/api/monthly-audits/${id}/release-client`, {})).status).toBe(400);
    await call(t, 'POST', `/api/monthly-audits/${id}/submit-review`, { preparedBy: 'Jr' });
    expect((await call(t, 'POST', `/api/monthly-audits/${id}/senior-review`, { action: 'NOPE' })).status).toBe(400);
    const ok = await call(t, 'POST', `/api/monthly-audits/${id}/senior-review`, { action: 'APPROVE', reviewedBy: 'Sr' });
    expect(ok.json.audit_status).toBe('APPROVED');

    const rel = await call(t, 'POST', `/api/monthly-audits/${id}/release-client`, { workbookBase64: btoa('xlsx'), filename: 'Report.xlsx' });
    expect(rel.json).toMatchObject({ success: true, audit_status: 'RELEASED', savedPath: 'Monthly Audits/ABC - G1/2025-26/May/Released to Client/Report.xlsx' });
    expect(new TextDecoder().decode(files[rel.json.savedPath])).toBe('xlsx');
  });

  it('keeps cross-month pending points and clears them', async () => {
    const { t } = memTables();
    const { json: { id } } = await call(t, 'POST', '/api/audit-pending-points', { client_gstin: 'G1', title: 'Get bank confirmation' });
    await call(t, 'POST', '/api/audit-pending-points', { client_gstin: 'G2', title: 'Other client' });
    await call(t, 'PUT', `/api/audit-pending-points/${id}`, { status: 'Cleared', resolution_remarks: 'Received' });

    const g1 = (await call(t, 'GET', '/api/audit-pending-points?client_gstin=G1')).json.points;
    expect(g1).toHaveLength(1);
    expect(g1[0]).toMatchObject({ status: 'Cleared', resolution_remarks: 'Received' });
    expect(g1[0].cleared_at).toBeTypeOf('number');
    expect((await call(t, 'GET', '/api/audit-pending-points?status=Pending')).json.points).toHaveLength(1);
    expect((await call(t, 'PUT', '/api/audit-pending-points/missing', { status: 'Cleared' })).status).toBe(404);
  });

  it('leaves unknown paths to the caller', async () => {
    const { t } = memTables();
    expect(await handleWebApi('/api/gstr2b/invoices/X', { method: 'GET' }, t)).toBeNull();
  });
});
