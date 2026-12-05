import { describe, it, expect, beforeEach } from 'vitest';
import { handleWebApi } from '@/lib/webApi/index';
import type { Tables } from '@/lib/webApi/types';
import { MONTHLY_AUDIT_TABLES } from '@/lib/webApi/bundle';

/** In-memory stand-in for the data folder: one array per table. */
function memoryTables(): { tables: Tables; store: Map<string, any[]> } {
  const store = new Map<string, any[]>();
  const tables: Tables = {
    read: async (t) => store.get(t) ?? [],
    write: async (t, rows) => { store.set(t, rows); },
    writeFile: async () => undefined,
  };
  return { tables, store };
}

const audit = { id: 'aud_1', client_gstin: '27ABCDE1234F1Z5', client_name: 'Acme', fy: '2026-27', month: 'April' };
const post = (path: string, body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });

describe('website monthly audit bundle routes', () => {
  let mem: ReturnType<typeof memoryTables>;

  beforeEach(() => {
    mem = memoryTables();
  });

  it('exports every Monthly Audit table', async () => {
    const res = await handleWebApi('/api/monthly-audits/export-bundle', undefined, mem.tables);
    const body = await res!.json();
    expect(body.format).toBe('finpulse-monthly-audit');
    expect(body.version).toBe(1);
    for (const t of MONTHLY_AUDIT_TABLES) expect(body.tables).toHaveProperty(t);
  });

  it('import then export returns the same rows', async () => {
    const bundle = { format: 'finpulse-monthly-audit', version: 1, tables: { monthly_audits: [audit] } };
    const imp = await handleWebApi('/api/monthly-audits/import-bundle', post('', bundle), mem.tables);
    expect((await imp!.json()).success).toBe(true);
    const exp = await (await handleWebApi('/api/monthly-audits/export-bundle', undefined, mem.tables))!.json();
    expect(exp.tables.monthly_audits).toEqual([audit]);
  });

  it('a second identical import does not duplicate rows', async () => {
    const bundle = { format: 'finpulse-monthly-audit', version: 1, tables: { monthly_audits: [audit] } };
    await handleWebApi('/api/monthly-audits/import-bundle', post('', bundle), mem.tables);
    await handleWebApi('/api/monthly-audits/import-bundle', post('', bundle), mem.tables);
    expect(mem.store.get('monthly_audits')).toHaveLength(1);
  });

  it('cash scan: save then read back, and a second save replaces the first', async () => {
    const snap = { observations: [{ id: 'o1' }] };
    const body = { client_gstin: audit.client_gstin, fy: audit.fy, snapshot: snap };
    await handleWebApi('/api/monthly-audit-cash-scans', post('', body), mem.tables);
    await handleWebApi('/api/monthly-audit-cash-scans', post('', { ...body, snapshot: { observations: [] } }), mem.tables);
    const got = await (await handleWebApi(`/api/monthly-audit-cash-scans?client_gstin=${audit.client_gstin}&fy=${audit.fy}`, undefined, mem.tables))!.json();
    expect(got.snapshot).toEqual({ observations: [] });
    expect(mem.store.get('monthly_audit_cash_scans')).toHaveLength(1);
  });

  it('cloud sync: nothing pending, and the state write is refused with a clear message', async () => {
    const pending = await (await handleWebApi(`/api/monthly-audits/cloud-sync-pending?client_gstin=${audit.client_gstin}&fy=${audit.fy}`, undefined, mem.tables))!.json();
    expect(pending.pending).toEqual([]);
    const state = await handleWebApi(`/api/monthly-audits/${audit.id}/cloud-sync-state`, post('', { pending: true }), mem.tables);
    expect(state!.status).toBe(403);
    expect((await state!.json()).error).toMatch(/desktop-only/i);
  });

  it('Tally snapshot linkage lists no saved organisations on the website', async () => {
    const body = await (await handleWebApi('/api/reco-data/clients', undefined, mem.tables))!.json();
    expect(body).toEqual({ success: true, clients: [] });
  });

  it('working paper: saves header, checklists and verification in one call', async () => {
    const header = { id: audit.id, clientName: audit.client_name, clientGstin: audit.client_gstin, fy: audit.fy, month: audit.month };
    const res = await handleWebApi(`/api/monthly-audits/${audit.id}/save-working-paper`, post('', { header, checklists: [], verification: {} }), mem.tables);
    expect((await res!.json()).success).toBe(true);
    expect(mem.store.get('monthly_audits')?.[0]?.id).toBe(audit.id);
  });

  it('working paper: with no data folder the error is readable, not a crash', async () => {
    const noFolder: Tables = { ...mem.tables, writeFile: async () => { throw new Error('No data folder selected'); } };
    const header = { id: audit.id, clientName: audit.client_name, clientGstin: audit.client_gstin, fy: audit.fy, month: audit.month };
    const res = await handleWebApi(`/api/monthly-audits/${audit.id}/save-working-paper`, post('', { header, checklists: [], verification: {} }), noFolder);
    expect(res!.status).toBe(500);
    expect((await res!.json()).error).toMatch(/folder/i);
  });

  it('a newer version is rejected and writes nothing', async () => {
    const bundle = { format: 'finpulse-monthly-audit', version: 2, tables: { monthly_audits: [audit] } };
    const res = await handleWebApi('/api/monthly-audits/import-bundle', post('', bundle), mem.tables);
    expect(res!.status).toBe(400);
    expect(mem.store.size).toBe(0);
  });
});
