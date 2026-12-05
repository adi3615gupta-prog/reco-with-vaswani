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

  it('a newer version is rejected and writes nothing', async () => {
    const bundle = { format: 'finpulse-monthly-audit', version: 2, tables: { monthly_audits: [audit] } };
    const res = await handleWebApi('/api/monthly-audits/import-bundle', post('', bundle), mem.tables);
    expect(res!.status).toBe(400);
    expect(mem.store.size).toBe(0);
  });
});
