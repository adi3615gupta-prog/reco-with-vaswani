/**
 * Website copy of audit_storage_routes.js (Phase 47 wave 2). Same request and response
 * shapes; each SQLite table is a JSON file in the user's data folder. JSON columns are kept
 * as parsed values, which is what the server's GET routes return anyway.
 * Keep in step with the root audit_storage_routes.js (it has the debtors routes).
 */
import type { Route, Tables } from './types';

type Row = Record<string, any>;

/** What the server stores (object → JSON text) and later JSON.parses back. */
const stored = (v: any) => {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch { return v; }
};
const pick = (b: Row, key: string) => stored(typeof b[key] === 'object' ? b[key] : (b[`${key}_json`] || b[key] || null));
/** SQLite CURRENT_TIMESTAMP format (UTC). */
const sqlNow = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const gstinOf = (v: any) => String(v || '').trim().toUpperCase();
const fyOf = (v: any) => String(v || '').trim();
const missing = [400, { success: false, error: 'client_gstin and fy are required' }] as [number, any];

/** Like SQLite AUTOINCREMENT: one more than the largest id. */
const nextId = (rows: Row[]) => rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) + 1;

/** One row per (gstin, fy): clause44, depreciation, cma. */
function perClientYear(name: string, table: string, fields: string[], message: string): Route[] {
  return [
    ['POST', `/api/audit-storage/${name}/save`, async ({ body: b }, t) => {
      const client_gstin = gstinOf(b.client_gstin || b.clientGstin);
      const fy = fyOf(b.fy);
      if (!client_gstin || !fy) return missing;
      const rows = await t.read(table);
      const values: Row = { metadata: pick(b, 'metadata'), updated_at: sqlNow() };
      for (const f of fields) values[f] = pick(b, f);
      const existing = rows.find((r) => r.client_gstin === client_gstin && r.fy === fy);
      if (existing) Object.assign(existing, values);
      else rows.push({ id: nextId(rows), client_gstin, fy, ...values });
      await t.write(table, rows);
      return { success: true, message, client_gstin, fy, updated_at: new Date().toISOString() };
    }],
    ['GET', `/api/audit-storage/${name}/:gstin/:fy`, async ({ params }, t) => {
      const row = (await t.read(table)).find((r) => r.client_gstin === gstinOf(params.gstin) && r.fy === fyOf(params.fy));
      if (!row) return { success: true, data: null };
      const data: Row = { id: row.id, client_gstin: row.client_gstin, fy: row.fy };
      for (const f of fields) data[f] = row[f] ?? null;
      return { success: true, data: { ...data, metadata: row.metadata ?? null, updated_at: row.updated_at } };
    }],
  ];
}

const finRow = (r: Row) => ({
  id: r.id, client_gstin: r.client_gstin, fy: r.fy, taxonomy_type: r.taxonomy_type,
  workspace_data: r.workspace_data ?? null, metadata: r.metadata ?? null, updated_at: r.updated_at,
});

async function getFinStatements(params: Row, query: Row, t: Tables) {
  const client_gstin = gstinOf(params.gstin);
  const fy = fyOf(params.fy);
  const taxonomy = String(params.taxonomy || query.taxonomy || '').trim().toLowerCase() || null;
  const rows = (await t.read('financial_statements_workspaces')).filter((r) => r.client_gstin === client_gstin && r.fy === fy);
  if (taxonomy) {
    const row = rows.find((r) => r.taxonomy_type === taxonomy);
    return { success: true, data: row ? finRow(row) : null };
  }
  return { success: true, workspaces: rows.sort((a, b) => b.id - a.id).map(finRow) };
}

export const auditStorageRoutes: Route[] = [
  ...perClientYear('clause44', 'audit_clause44_records', ['spend_data', 'summary'], 'Clause 44 working paper saved successfully'),
  ...perClientYear('depreciation', 'audit_depreciation_assets', ['assets_data', 'dta_dtl'], 'Depreciation schedule saved successfully'),
  ...perClientYear('cma', 'cma_appraisals', ['projection_data', 'mpbf_outputs'], 'CMA appraisal saved successfully'),

  // SA 530: every save is a new row.
  ['POST', '/api/audit-storage/sa530/save', async ({ body: b }, t) => {
    const client_gstin = gstinOf(b.client_gstin || b.clientGstin);
    const fy = fyOf(b.fy);
    if (!client_gstin || !fy) return missing;
    const rows = await t.read('audit_sa530_samples');
    const id = nextId(rows);
    rows.push({
      id, client_gstin, fy, audit_area: String(b.audit_area || b.auditArea || 'General Sampling').trim(),
      sample_vouchers: pick(b, 'sample_vouchers'), parameters: pick(b, 'parameters'), metadata: pick(b, 'metadata'), updated_at: sqlNow(),
    });
    await t.write('audit_sa530_samples', rows);
    return { success: true, id, message: 'SA 530 sample paper saved successfully', updated_at: new Date().toISOString() };
  }],
  ['GET', '/api/audit-storage/sa530/:gstin/:fy', async ({ params }, t) => {
    const rows = (await t.read('audit_sa530_samples'))
      .filter((r) => r.client_gstin === gstinOf(params.gstin) && r.fy === fyOf(params.fy))
      .sort((a, b) => b.id - a.id);
    return {
      success: true,
      samples: rows.map((r) => ({
        id: r.id, client_gstin: r.client_gstin, fy: r.fy, audit_area: r.audit_area,
        sample_vouchers: r.sample_vouchers ?? [], parameters: r.parameters ?? null, metadata: r.metadata ?? null, updated_at: r.updated_at,
      })),
    };
  }],

  // Debtors & creditors: every save is a new snapshot.
  ['POST', '/api/audit-storage/debtors/save', async ({ body: b }, t) => {
    const client_gstin = gstinOf(b.client_gstin);
    const fy = fyOf(b.fy);
    if (!client_gstin || !fy) return missing;
    const rows = await t.read('audit_debtors_snapshots');
    const id = nextId(rows);
    rows.push({
      id, client_gstin, fy, company_name: String(b.company_name || ''),
      debtors: Array.isArray(b.debtors) ? b.debtors : [], creditors: Array.isArray(b.creditors) ? b.creditors : [],
      metadata: b.metadata || {}, updated_at: sqlNow(),
    });
    await t.write('audit_debtors_snapshots', rows);
    return { success: true, id, updated_at: new Date().toISOString() };
  }],
  ['GET', '/api/audit-storage/debtors/:gstin/:fy', async ({ params }, t) => {
    const rows = (await t.read('audit_debtors_snapshots'))
      .filter((r) => r.client_gstin === gstinOf(params.gstin) && r.fy === fyOf(params.fy))
      .sort((a, b) => b.id - a.id);
    return {
      success: true,
      snapshots: rows.map((r) => ({ id: r.id, company_name: r.company_name, debtors: r.debtors, creditors: r.creditors, metadata: r.metadata, updated_at: r.updated_at })),
    };
  }],

  // Financial statements: one row per (gstin, fy, taxonomy).
  ['POST', '/api/audit-storage/fin-statements/save', async ({ body: b }, t) => {
    const client_gstin = gstinOf(b.client_gstin || b.clientGstin);
    const fy = fyOf(b.fy);
    const taxonomy_type = String(b.taxonomy_type || b.taxonomyType || b.taxonomy || 'company').trim().toLowerCase();
    if (!client_gstin || !fy) return missing;
    const rows = await t.read('financial_statements_workspaces');
    const values = { workspace_data: pick(b, 'workspace_data'), metadata: pick(b, 'metadata'), updated_at: sqlNow() };
    const existing = rows.find((r) => r.client_gstin === client_gstin && r.fy === fy && r.taxonomy_type === taxonomy_type);
    if (existing) Object.assign(existing, values);
    else rows.push({ id: nextId(rows), client_gstin, fy, taxonomy_type, ...values });
    await t.write('financial_statements_workspaces', rows);
    return { success: true, message: 'Financial statements workspace saved successfully', client_gstin, fy, taxonomy_type, updated_at: new Date().toISOString() };
  }],
  ['GET', '/api/audit-storage/fin-statements/:gstin/:fy', async ({ params, query }, t) => getFinStatements(params, query, t)],
  ['GET', '/api/audit-storage/fin-statements/:gstin/:fy/:taxonomy', async ({ params, query }, t) => getFinStatements(params, query, t)],

  // GST reconciliation history.
  ['POST', '/api/audit-storage/reco-runs/save', async ({ body: b }, t) => {
    const client_gstin = gstinOf(b.client_gstin || b.clientGstin);
    const fy = fyOf(b.fy);
    const run_id = String(b.run_id || b.runId || `reco_${client_gstin}_${fy}_${Date.now()}`).trim();
    if (!client_gstin || !fy) return missing;
    const rows = await t.read('gst_reconciliation_runs');
    const values = {
      summary: pick(b, 'summary'), matched_records: pick(b, 'matched_records'),
      vendor_disputes: pick(b, 'vendor_disputes'), metadata: pick(b, 'metadata'), updated_at: sqlNow(),
    };
    const existing = rows.find((r) => r.run_id === run_id);
    if (existing) Object.assign(existing, values);
    else rows.push({ run_id, client_gstin, fy, run_date: sqlNow(), ...values });
    await t.write('gst_reconciliation_runs', rows);
    return { success: true, run_id, message: 'GST reconciliation run saved successfully', client_gstin, fy, updated_at: new Date().toISOString() };
  }],
  ['GET', '/api/audit-storage/reco-runs/detail/:runId', async ({ params }, t) => {
    const row = (await t.read('gst_reconciliation_runs')).find((r) => r.run_id === String(params.runId || '').trim());
    if (!row) return [404, { success: false, error: 'Reconciliation run not found' }];
    return {
      success: true,
      data: {
        run_id: row.run_id, client_gstin: row.client_gstin, fy: row.fy, run_date: row.run_date,
        summary: row.summary ?? null, matched_records: row.matched_records ?? [], vendor_disputes: row.vendor_disputes ?? [],
        metadata: row.metadata ?? null, updated_at: row.updated_at,
      },
    };
  }],
  ['GET', '/api/audit-storage/reco-runs/:gstin/:fy', async ({ params }, t) => {
    const rows = (await t.read('gst_reconciliation_runs'))
      .filter((r) => r.client_gstin === gstinOf(params.gstin) && r.fy === fyOf(params.fy))
      .sort((a, b) => String(b.run_date).localeCompare(String(a.run_date)));
    return {
      success: true,
      runs: rows.map((r) => ({ run_id: r.run_id, client_gstin: r.client_gstin, fy: r.fy, run_date: r.run_date, summary: r.summary ?? null, metadata: r.metadata ?? null, updated_at: r.updated_at })),
    };
  }],
  ['DELETE', '/api/audit-storage/reco-runs/:runId', async ({ params }, t) => {
    const runId = String(params.runId || '').trim();
    const rows = await t.read('gst_reconciliation_runs');
    const kept = rows.filter((r) => r.run_id !== runId);
    if (kept.length === rows.length) return [404, { success: false, error: 'Run not found' }];
    await t.write('gst_reconciliation_runs', kept);
    return { success: true, message: 'Reconciliation run deleted successfully', run_id: runId };
  }],
];
