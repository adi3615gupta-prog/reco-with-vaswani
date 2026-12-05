/**
 * Website copy of monthly_audit_routes.js (Phase 47). Same request and response shapes,
 * but each SQLite table is a JSON file in the user's data folder.
 * Keep in step with monthly_audit_routes.js when those routes change.
 */
import type { Route } from './types';

type Row = Record<string, any>;

const rid = () => Math.random().toString(36).substring(2, 7);
const trimOrNull = (v: any) => (v ? String(v).trim() : null);
const cleanPan = (pan: any, gstin: string) => (pan ? String(pan).trim().toUpperCase() : gstin.length === 15 ? gstin.substring(2, 12) : '');
const toJsonText = (v: any) => (typeof v === 'object' && v !== null ? JSON.stringify(v) : v || null);
const coalesce = (a: any, b: any) => (a === null || a === undefined ? b : a);
const safeSeg = (s: any) => (s ? String(s).replace(/[<>:"/\\|?*]+/g, '_').trim() : 'UNKNOWN');

/** Matches the server's `id = ? OR id = alt1 OR id = alt2 OR (gstin, fy, month)` lookup. */
function auditMatcher(id: string, gstin?: string, fy?: string, month?: string) {
  const alt1 = id.startsWith('audit_') ? id.replace('audit_', '') : `audit_${id}`;
  const alt2 = `AUD_${id.replace(/[^a-zA-Z0-9]/g, '')}`;
  return (a: Row) => a.id === id || a.id === alt1 || a.id === alt2 ||
    (a.client_gstin === (gstin || '') && a.fy === (fy || '') && a.month === (month || ''));
}

const byText = (k: string, dir = 1) => (a: Row, b: Row) => String(a[k] ?? '').localeCompare(String(b[k] ?? '')) * dir;
const byNum = (k: string, dir = 1) => (a: Row, b: Row) => ((Number(a[k]) || 0) - (Number(b[k]) || 0)) * dir;
const chain = (...fns: ((a: Row, b: Row) => number)[]) => (a: Row, b: Row) => {
  for (const f of fns) { const r = f(a, b); if (r) return r; }
  return 0;
};

function clientFields(b: Row) {
  const name = String(b.company_name || b.client_name || b.tally_company_name || '').trim();
  const gstin = b.gstin ? String(b.gstin).trim().toUpperCase() : '';
  return {
    name,
    fields: {
      client_name: name,
      company_name: b.company_name ? String(b.company_name).trim() : name,
      tally_company_name: b.tally_company_name ? String(b.tally_company_name).trim() : name,
      gstin,
      pan: cleanPan(b.pan, gstin),
      email: trimOrNull(b.email),
      phone: trimOrNull(b.phone),
      address: trimOrNull(b.address),
      state: trimOrNull(b.state),
      financial_year: trimOrNull(b.financial_year),
      notes: trimOrNull(b.notes),
    },
  };
}

function auditFolder(b: Row, audit: Row | null, sub: string) {
  const name = safeSeg(b.clientName || audit?.client_name || 'Client');
  const gstin = safeSeg(b.gstin || audit?.client_gstin || 'GSTIN');
  return `Monthly Audits/${name} - ${gstin}/${safeSeg(b.fy || audit?.fy || 'FY')}/${safeSeg(b.month || audit?.month || 'Month')}/${sub}`;
}

const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

const findRoute = (method: string, pattern: string) => {
  const hit = monthlyAuditRoutes.find(([m, p]) => m === method && p === pattern);
  if (!hit) throw new Error(`Missing handler ${method} ${pattern}`);
  return hit[2];
};

export const monthlyAuditRoutes: Route[] = [
  // ─── Cash scan (one snapshot per client and FY, JSON text like the desktop) ─────
  ['GET', '/api/monthly-audit-cash-scans', async ({ query: q }, t) => {
    const gstin = String(q.client_gstin || '').trim();
    const fy = String(q.fy || '').trim();
    if (!gstin || !fy) return [400, { success: false, error: 'client_gstin and fy are required' }];
    const row = (await t.read('monthly_audit_cash_scans')).find((r) => r.client_gstin === gstin && r.fy === fy);
    let snapshot = null;
    try { snapshot = row ? JSON.parse(row.snapshot) : null; } catch { snapshot = null; }
    return { success: true, snapshot, updatedAt: row?.updated_at ?? null };
  }],

  ['POST', '/api/monthly-audit-cash-scans', async ({ body: b }, t) => {
    const { client_gstin, fy, snapshot } = b || {};
    if (!client_gstin || !fy || !snapshot || !Array.isArray(snapshot.observations)) {
      return [400, { success: false, error: 'client_gstin, fy and snapshot.observations are required' }];
    }
    const gstin = String(client_gstin).trim();
    const year = String(fy).trim();
    const rows = await t.read('monthly_audit_cash_scans');
    const existing = rows.find((r) => r.client_gstin === gstin && r.fy === year);
    const next = { id: existing?.id ?? `cs_${rid()}`, client_gstin: gstin, fy: year, snapshot: JSON.stringify(snapshot), updated_at: Date.now() };
    await t.write('monthly_audit_cash_scans', existing ? rows.map((r) => (r === existing ? next : r)) : [...rows, next]);
    return { success: true, message: 'Cash scan saved' };
  }],

  // ─── Cloud sync: the website has no cloud copy, so nothing is ever pending ────
  ['GET', '/api/monthly-audits/cloud-sync-pending', async () => ({ success: true, pending: [] })],

  ['POST', '/api/monthly-audits/:id/cloud-sync-state', async () =>
    [403, { success: false, error: 'Cloud sync is desktop-only' }]],

  // ─── Tally snapshot linkage: no saved desktop organisations on the website ────
  ['GET', '/api/reco-data/clients', async () => ({ success: true, clients: [] })],

  // ─── Working paper: one call saves header, checklists, samples and verification ─
  // Reuses the handlers above; also keeps a JSON copy in the client folder.
  ['POST', '/api/monthly-audits/:id/save-working-paper', async ({ params, body }, t) => {
    try {
      const b = body || {};
      const header = { ...(b.header || {}), id: params.id };
      const id = params.id;
      const steps: Array<() => Promise<any>> = [
        () => findRoute('POST', '/api/monthly-audits')({ params: {}, query: {}, body: header }, t),
        () => findRoute('POST', '/api/monthly-audits/:id/checklists/batch')({ params: { id }, query: {}, body: { items: b.checklists || [] } }, t),
      ];
      if (Array.isArray(b.samples) && b.samples.length) {
        steps.push(() => findRoute('POST', '/api/monthly-audits/:id/samples/batch')({ params: { id }, query: {}, body: { samples: b.samples } }, t));
      }
      steps.push(() => findRoute('POST', '/api/monthly-audits/:id/save-verification-data')({ params: { id }, query: {}, body: b.verification || {} }, t));
      // A handler that refuses answers with [status, body]; stop there and pass that answer on.
      for (const step of steps) {
        const out = await step();
        if (Array.isArray(out) && out[0] >= 400) return out;
      }
      const folderBase = auditFolder({ clientName: header.clientName, gstin: header.clientGstin, fy: header.fy, month: header.month }, null, 'Working Paper');
      await t.writeFile(`${folderBase}/working-paper.json`, new TextEncoder().encode(JSON.stringify(b, null, 2)));
      return { success: true, id, message: 'Working paper saved' };
    } catch (err: any) {
      return [500, { success: false, error: err?.message || 'Could not save the working paper. Choose a data folder first.' }];
    }
  }],

  // ─── Clients master ──────────────────────────────────────────────
  ['GET', '/api/monthly-audit-clients', async (_r, t) => {
    const rows = (await t.read('monthly_audit_clients')).filter((c) => c.is_active === 1);
    rows.sort((a, b) => String(a.client_name).toLowerCase().localeCompare(String(b.client_name).toLowerCase()));
    return { success: true, clients: rows };
  }],

  ['POST', '/api/monthly-audit-clients/sync-tally', async ({ body: b }, t) => {
    const coName = String(b.tally_company_name || '').trim();
    if (!coName) return [400, { success: false, error: 'Tally Company Name is required' }];
    const now = Date.now();
    const gstin = b.gstin ? String(b.gstin).trim().toUpperCase() : '';
    const rows = await t.read('monthly_audit_clients');
    const existing = rows.find((c) => c.tally_company_name === coName || c.company_name === coName || c.client_name === coName || (gstin && c.gstin === gstin));
    if (existing) {
      Object.assign(existing, {
        tally_company_name: coName,
        company_name: coalesce(existing.company_name, coName),
        tally_guid: coalesce(b.guid || null, existing.tally_guid),
        gstin: gstin !== '' ? gstin : existing.gstin,
        address: coalesce(b.address || null, existing.address),
        state: coalesce(b.state || null, existing.state),
        financial_year: coalesce(b.financial_year || null, existing.financial_year),
        updated_at: now,
      });
      await t.write('monthly_audit_clients', rows);
      return { success: true, client: existing, isNew: false };
    }
    const client = {
      id: `audit_cli_${Date.now()}_${rid()}`, client_name: coName, company_name: coName, tally_company_name: coName,
      tally_guid: b.guid || null, gstin, pan: gstin.length === 15 ? gstin.substring(2, 12) : null,
      email: null, phone: null, address: b.address || null, state: b.state || null,
      financial_year: b.financial_year || null, notes: null, is_active: 1, created_at: now, updated_at: now,
    };
    rows.push(client);
    await t.write('monthly_audit_clients', rows);
    return { success: true, client, isNew: true };
  }],

  ['POST', '/api/monthly-audit-clients', async ({ body: b }, t) => {
    const { name, fields } = clientFields(b);
    if (!name) return [400, { success: false, error: 'Client or Company Name is required' }];
    const id = b.id || `audit_cli_${Date.now()}_${rid()}`;
    const now = Date.now();
    const rows = await t.read('monthly_audit_clients');
    const existing = rows.find((c) => c.id === id);
    if (existing) {
      Object.assign(existing, fields, { tally_guid: coalesce(b.tally_guid || null, existing.tally_guid), updated_at: now });
    } else {
      rows.push({ id, ...fields, tally_guid: b.tally_guid || null, is_active: 1, created_at: now, updated_at: now });
    }
    await t.write('monthly_audit_clients', rows);
    return { success: true, client: rows.find((c) => c.id === id) };
  }],

  ['PUT', '/api/monthly-audit-clients/:id', async ({ params, body: b }, t) => {
    const { name, fields } = clientFields(b);
    if (!name) return [400, { success: false, error: 'Client or Company Name is required' }];
    const rows = await t.read('monthly_audit_clients');
    const existing = rows.find((c) => c.id === params.id);
    if (existing) {
      Object.assign(existing, fields, { tally_guid: coalesce(b.tally_guid || null, existing.tally_guid), updated_at: Date.now() });
      await t.write('monthly_audit_clients', rows);
    }
    return { success: true, client: existing };
  }],

  ['DELETE', '/api/monthly-audit-clients/:id', async ({ params }, t) => {
    const rows = await t.read('monthly_audit_clients');
    const kept = rows.filter((c) => c.id !== params.id);
    await t.write('monthly_audit_clients', kept);
    return { success: true, deleted: rows.length - kept.length };
  }],

  // ─── Audits ──────────────────────────────────────────────────────
  ['GET', '/api/monthly-audits', async ({ query: q }, t) => {
    const gstin = q.gstin || q.client_gstin || q.clientGstin;
    const clientId = q.client_id || q.clientId;
    let rows = await t.read('monthly_audits');
    if (gstin && clientId) rows = rows.filter((a) => a.client_gstin === gstin || a.client_id === clientId);
    else if (gstin) rows = rows.filter((a) => a.client_gstin === gstin || a.client_id === gstin);
    else if (clientId) rows = rows.filter((a) => a.client_id === clientId || a.client_gstin === clientId);
    if (q.fy) rows = rows.filter((a) => a.fy === q.fy);
    if (q.month) rows = rows.filter((a) => a.month === q.month);
    rows.sort(chain(byText('fy', -1), byText('month')));
    return { success: true, audits: rows };
  }],

  ['GET', '/api/monthly-audits/firm-info', async () =>
    // Desktop reads office_id from app_config; the website has no office id.
    ({ success: true, officeId: '', firmName: '' })],

  ['GET', '/api/monthly-audits/profitability/from-file', async () =>
    [400, { success: false, error: 'Excel file path se profitability sirf desktop app mein hai.' }]],

  ['GET', '/api/monthly-audits/:id', async ({ params: { id } }, t) => {
    const audit = (await t.read('monthly_audits')).find((a) => a.id === id);
    if (!audit) return [404, { success: false, error: 'Audit not found' }];
    const of = (rows: Row[]) => rows.filter((r) => r.audit_id === id);
    return {
      success: true,
      audit,
      checklists: of(await t.read('audit_checklists')).sort(chain(byText('section_key'), byText('item_key'))),
      observations: of(await t.read('audit_observations')).sort(byNum('created_at', -1)),
      voucherSamples: of(await t.read('audit_voucher_samples')).sort(chain(byText('date', -1), byNum('amount', -1))),
      verificationData: (await t.read('audit_verification_data')).find((v) => v.audit_id === id) || null,
    };
  }],

  ['POST', '/api/monthly-audits', async ({ body: b }, t) => {
    const client_gstin = b.client_gstin || b.clientGstin;
    const fy = b.fy;
    const month = b.month;
    if (!client_gstin || !fy || !month) return [400, { success: false, error: 'client_gstin, fy, and month are required' }];
    const now = Date.now();
    const id = b.id || `audit_${client_gstin}_${fy}_${month}`.replace(/[^a-zA-Z0-9_-]/g, '_');
    const team = b.team_members || b.teamMembers;
    const meta = b.metadata;
    const regs = b.vouching_registers || b.vouchingRegisters;
    const prepared_by = b.prepared_by || b.preparedBy || null;
    const v = {
      client_name: b.client_name || b.clientName || 'Client',
      auditor_name: b.auditor_name || b.auditorName || null,
      team_members: Array.isArray(team) ? JSON.stringify(team) : team || '[]',
      audit_type: b.audit_type || b.auditType || 'Monthly Statutory Audit',
      turnover_inc_gst: b.turnover_inc_gst ?? b.turnoverIncGst ?? 0,
      turnover_books: b.turnover_books ?? b.turnoverBooks ?? 0,
      turnover_gst: b.turnover_gst ?? b.turnoverGst ?? 0,
      turnover_variance: b.turnover_variance ?? b.turnoverVariance ?? 0,
      audit_start_date: b.audit_start_date || b.auditStartDate || null,
      audit_end_date: b.audit_end_date || b.auditEndDate || null,
      status: b.status || 'Draft',
      audit_status: b.audit_status || b.auditStatus || 'DRAFT',
      prepared_by,
      reviewed_by: b.reviewed_by || b.reviewedBy || null,
      senior_review_notes: b.senior_review_notes || b.seniorReviewNotes || null,
      release_channel: b.release_channel || b.releaseChannel || null,
      general_summary: b.general_summary || b.generalSummary || '',
      metadata: typeof meta === 'object' ? JSON.stringify(meta) : meta || '{}',
      vouching_registers: regs ? (typeof regs === 'object' ? JSON.stringify(regs) : regs) : null,
    };
    const rows = await t.read('monthly_audits');
    const existing = rows.find((a) => a.client_gstin === client_gstin && a.fy === fy && a.month === month);
    if (existing) {
      // Same columns the server's ON CONFLICT(client_gstin, fy, month) updates.
      Object.assign(existing, {
        client_name: v.client_name, team_members: v.team_members, audit_type: v.audit_type,
        turnover_inc_gst: v.turnover_inc_gst, turnover_books: v.turnover_books, turnover_gst: v.turnover_gst,
        turnover_variance: v.turnover_variance, audit_start_date: v.audit_start_date, audit_end_date: v.audit_end_date,
        general_summary: v.general_summary, metadata: v.metadata, updated_at: now,
      });
      for (const k of ['auditor_name', 'status', 'audit_status', 'prepared_by', 'reviewed_by', 'senior_review_notes', 'release_channel', 'vouching_registers'] as const) {
        existing[k] = coalesce((v as Row)[k], existing[k]);
      }
    } else {
      rows.push({
        id, client_gstin, fy, month, ...v, prepared_at: prepared_by ? now : null,
        reviewed_at: null, released_by: null, released_at: null, client_id: null, created_at: now, updated_at: now,
      });
    }
    await t.write('monthly_audits', rows);
    // Like the server, report the id that was asked for even when an existing row was updated.
    return { success: true, id, message: 'Monthly audit saved successfully' };
  }],

  ['POST', '/api/monthly-audits/:id/submit-review', async ({ params: { id }, body: b }, t) => {
    const now = Date.now();
    const notes = b.notes || b.general_summary;
    const reviewedBy = b.reviewedBy || b.reviewed_by;
    const rows = await t.read('monthly_audits');
    rows.filter(auditMatcher(id, b.clientGstin || b.client_gstin, b.fy, b.month)).forEach((a) => Object.assign(a, {
      audit_status: 'SUBMITTED_FOR_REVIEW', status: 'Under Review',
      prepared_by: coalesce(b.preparedBy || b.prepared_by || null, a.prepared_by),
      reviewed_by: coalesce(reviewedBy || null, a.reviewed_by),
      prepared_at: now, general_summary: notes ? notes : a.general_summary, updated_at: now,
    }));
    await t.write('monthly_audits', rows);
    return { success: true, message: 'Audit submitted for senior review successfully', audit_status: 'SUBMITTED_FOR_REVIEW', reviewed_by: reviewedBy };
  }],

  // The website has no login, so the desktop's senior-role check does not apply (same as a server without auth).
  ['POST', '/api/monthly-audits/:id/senior-review', async ({ params: { id }, body: b }, t) => {
    const isApprove = b.action === 'APPROVE';
    const isRevise = b.action === 'REQUEST_REVISION' || b.action === 'REVISE';
    if (!isApprove && !isRevise) return [400, { success: false, error: 'action must be APPROVE or REQUEST_REVISION' }];
    const now = Date.now();
    const newAuditStatus = isApprove ? 'APPROVED' : 'REVISION_REQUESTED';
    const rows = await t.read('monthly_audits');
    rows.filter(auditMatcher(id, b.clientGstin || b.client_gstin, b.fy, b.month)).forEach((a) => Object.assign(a, {
      audit_status: newAuditStatus, status: isApprove ? 'Completed' : 'Draft',
      reviewed_by: coalesce(b.reviewedBy || b.reviewed_by || null, a.reviewed_by), reviewed_at: now,
      senior_review_notes: coalesce(b.reviewNotes || b.seniorReviewNotes || b.senior_review_notes || null, a.senior_review_notes),
      updated_at: now,
    }));
    await t.write('monthly_audits', rows);
    return { success: true, audit_status: newAuditStatus, message: isApprove ? 'Audit approved and signed off' : 'Revision requested from junior' };
  }],

  ['POST', '/api/monthly-audits/:id/release-client', async ({ params: { id }, body: b }, t) => {
    const rows = await t.read('monthly_audits');
    const audit = rows.find(auditMatcher(id, b.gstin, b.fy, b.month));
    if (!audit) return [404, { success: false, error: 'Audit not found' }];
    if (audit.audit_status !== 'APPROVED') return [400, { success: false, error: 'Audit must be APPROVED before release to client' }];
    let savedPath: string | null = null;
    if (b.workbookBase64 && b.filename) {
      try {
        const dir = auditFolder(b, audit, 'Released to Client');
        savedPath = `${dir}/${safeSeg(b.filename)}`;
        await t.writeFile(savedPath, b64ToBytes(b.workbookBase64));
        if (b.pdfBase64 && b.pdfFilename) await t.writeFile(`${dir}/${safeSeg(b.pdfFilename)}`, b64ToBytes(b.pdfBase64));
      } catch (e) {
        console.error('[Monthly Audit web] Error writing released workbook:', e);
      }
    }
    const now = Date.now();
    rows.filter(auditMatcher(audit.id, audit.client_gstin, audit.fy, audit.month)).forEach((a) => Object.assign(a, {
      audit_status: 'RELEASED', released_by: coalesce(b.releasedBy || 'Auditor', a.released_by), released_at: now,
      release_channel: b.channel || 'DIRECTORY', updated_at: now,
    }));
    await t.write('monthly_audits', rows);
    return { success: true, audit_status: 'RELEASED', savedPath, message: 'Report successfully released to client' };
  }],

  ['POST', '/api/monthly-audits/:id/checklists/batch', async ({ params: { id }, body: { items } }, t) => {
    if (!Array.isArray(items)) return [400, { success: false, error: 'items must be an array' }];
    const now = Date.now();
    const rows = await t.read('audit_checklists');
    for (const item of items) {
      const sectionKey = item.section_key || item.sectionKey || 'general';
      const itemKey = item.item_key || item.itemKey || 'item';
      const itemId = item.id || `${id}_${sectionKey}_${itemKey}`;
      const upd = {
        status: item.status || 'Pending', sample_checked: item.sample_checked ?? item.sampleChecked ?? '',
        remarks: item.remarks || '', amount_involved: item.amount_involved ?? item.amountInvolved ?? 0, updated_at: now,
      };
      const existing = rows.find((r) => r.id === itemId);
      if (existing) Object.assign(existing, upd);
      else rows.push({ id: itemId, audit_id: id, section_key: sectionKey, item_key: itemKey, item_title: item.item_title || item.itemTitle || 'Checklist Item', ...upd });
    }
    await t.write('audit_checklists', rows);
    return { success: true, count: items.length, message: 'Checklists updated successfully' };
  }],

  ['POST', '/api/monthly-audits/:id/observations', async ({ params: { id }, body: b }, t) => {
    if (!b.title) return [400, { success: false, error: 'title is required' }];
    const obsId = b.obsId || b.id || `obs_${Date.now()}_${rid()}`;
    const now = Date.now();
    const upd = {
      title: b.title, description: b.description || '', severity: b.severity || 'Medium',
      risk_category: b.risk_category || b.riskCategory || 'Internal Controls',
      financial_exposure: b.financial_exposure ?? b.financialExposure ?? 0, voucher_ref: b.voucher_ref || b.voucherRef || '',
      auditor_recommendation: b.auditor_recommendation || b.auditorRecommendation || '',
      management_response: b.management_response || b.managementResponse || '', status: b.status || 'Open', updated_at: now,
    };
    const rows = await t.read('audit_observations');
    const existing = rows.find((r) => r.id === obsId);
    if (existing) Object.assign(existing, upd);
    else rows.push({ id: obsId, audit_id: id, client_gstin: b.client_gstin || b.clientGstin || '', section_key: b.section_key || b.sectionKey || 'general', ...upd, created_at: now });
    await t.write('audit_observations', rows);
    return { success: true, id: obsId, message: 'Observation saved' };
  }],

  ['DELETE', '/api/monthly-audits/:id/observations/:obsId', async ({ params }, t) => {
    const rows = await t.read('audit_observations');
    await t.write('audit_observations', rows.filter((r) => !(r.id === params.obsId && r.audit_id === params.id)));
    return { success: true, message: 'Observation deleted' };
  }],

  ['GET', '/api/monthly-audits/:id/samples', async ({ params: { id }, query: q }, t) => {
    const reg = q.register_key || q.registerKey;
    const rows = (await t.read('audit_voucher_samples')).filter((s) => s.audit_id === id && (!reg || s.register_key === reg));
    return { success: true, samples: rows.sort(chain(byText('date', -1), byNum('amount', -1))) };
  }],

  ['POST', '/api/monthly-audits/:id/samples/batch', async ({ params: { id }, body: { samples, registerKey, replaceAll } }, t) => {
    if (!Array.isArray(samples)) return [400, { success: false, error: 'samples must be an array' }];
    const now = Date.now();
    let rows = await t.read('audit_voucher_samples');
    if (replaceAll) rows = rows.filter((s) => s.audit_id !== id);
    else if (registerKey) rows = rows.filter((s) => !(s.audit_id === id && s.register_key === registerKey));
    for (const s of samples) {
      const sampleId = s.id || `samp_${id}_${s.register_key || s.registerKey}_${s.voucher_number || s.voucherNumber || rid()}`;
      const upd = {
        status: s.status || 'Pending', auditor_remarks: s.auditor_remarks || s.auditorRemarks || '',
        supporting_doc_ref: s.supporting_doc_ref || s.supportingDocRef || '', verified_by: s.verified_by || s.verifiedBy || null,
        verified_at: s.verified_at || s.verifiedAt || null, updated_at: now,
      };
      const existing = rows.find((r) => r.id === sampleId);
      if (existing) Object.assign(existing, upd);
      else rows.push({
        id: sampleId, audit_id: id, register_key: s.register_key || s.registerKey || 'general', voucher_id: s.voucher_id || s.voucherId || null,
        voucher_type: s.voucher_type || s.voucherType || '', voucher_number: s.voucher_number || s.voucherNumber || '', date: s.date || '',
        party_name: s.party_name || s.partyName || '', amount: Number(s.amount) || 0, sampling_rule: s.sampling_rule || s.samplingRule || '',
        stratum: s.stratum || null, ...upd, created_at: s.created_at || s.createdAt || now,
      });
    }
    await t.write('audit_voucher_samples', rows);
    return { success: true, count: samples.length, message: 'Voucher samples saved successfully' };
  }],

  ['PATCH', '/api/monthly-audits/:id/samples/:sampleId', async ({ params, body: b }, t) => {
    const rows = await t.read('audit_voucher_samples');
    const s = rows.find((r) => r.id === params.sampleId && r.audit_id === params.id);
    if (!s) return [404, { success: false, error: 'Sample voucher not found' }];
    const now = Date.now();
    const remarks = b.auditor_remarks ?? b.auditorRemarks;
    const docRef = b.supporting_doc_ref ?? b.supportingDocRef;
    Object.assign(s, {
      status: coalesce(b.status || null, s.status),
      auditor_remarks: coalesce(remarks !== undefined ? remarks : null, s.auditor_remarks),
      supporting_doc_ref: coalesce(docRef !== undefined ? docRef : null, s.supporting_doc_ref),
      verified_by: coalesce(b.verified_by ?? b.verifiedBy ?? null, s.verified_by),
      verified_at: b.status === 'Verified' ? now : s.verified_at,
      updated_at: now,
    });
    await t.write('audit_voucher_samples', rows);
    return { success: true, message: 'Sample voucher updated successfully' };
  }],

  ['DELETE', '/api/monthly-audits/:id/samples/:sampleId', async ({ params }, t) => {
    const rows = await t.read('audit_voucher_samples');
    await t.write('audit_voucher_samples', rows.filter((r) => !(r.id === params.sampleId && r.audit_id === params.id)));
    return { success: true, message: 'Sample voucher deleted' };
  }],

  ['POST', '/api/monthly-audits/:id/save-verification-data', async ({ params: { id }, body: b }, t) => {
    const incoming: Row = {
      sales_reco_data: toJsonText(b.sales_reco_data || b.sales),
      purchase_reco_data: toJsonText(b.purchase_reco_data || b.purchase),
      cash_compliance_data: toJsonText(b.cash_compliance_data || b.cashCompliance),
      statutory_compliance_data: toJsonText(b.statutory_compliance_data || b.labor),
      bank_loan_data: toJsonText(b.bank_loan_data || b.bankLoans),
      journal_reco_data: toJsonText(b.journal_reco_data || b.journal),
      roc_loan_data: toJsonText(b.roc_loan_data || b.rocLoans),
    };
    const rows = await t.read('audit_verification_data');
    const existing = rows.find((r) => r.audit_id === id);
    if (existing) for (const k of Object.keys(incoming)) existing[k] = coalesce(incoming[k], existing[k]);
    const row = existing || { audit_id: id, ...incoming };
    row.updated_at = Date.now();
    if (!existing) rows.push(row);
    await t.write('audit_verification_data', rows);
    return { success: true, message: 'Verification data cached successfully' };
  }],

  ['POST', '/api/monthly-audits/:id/save-directory', async ({ body: b }, t) => {
    if (!b.workbookBase64 || !b.filename) return [400, { success: false, error: 'workbookBase64 and filename are required' }];
    const filename = safeSeg(b.filename);
    const savedPath = `${auditFolder(b, null, 'Audit Working')}/${filename}`;
    const bytes = b64ToBytes(b.workbookBase64);
    await t.writeFile(savedPath, bytes);
    return { success: true, savedPath, filename, size: bytes.length, message: 'Working paper auto-saved to client directory successfully' };
  }],

  // ─── Cross-month pending points ──────────────────────────────────
  ['GET', '/api/audit-pending-points', async ({ query: q }, t) => {
    const gstin = q.gstin || q.client_gstin || q.clientGstin;
    const statuses = q.status ? String(q.status).split(',').map((s) => s.trim()) : null;
    const rows = (await t.read('audit_pending_points'))
      .filter((p) => (!gstin || p.client_gstin === gstin) && (!statuses || statuses.includes(p.status)))
      .sort(byNum('created_at', -1));
    return { success: true, points: rows };
  }],

  ['POST', '/api/audit-pending-points', async ({ body: b }, t) => {
    const client_gstin = b.client_gstin || b.clientGstin;
    const point_title = b.point_title || b.pointTitle || b.title;
    if (!client_gstin || !point_title) return [400, { success: false, error: 'client_gstin and point_title required' }];
    const id = b.id || `pt_${Date.now()}_${rid()}`;
    const now = Date.now();
    const upd = {
      point_title, point_description: b.point_description || b.pointDescription || b.description || '',
      category: b.category || 'General Audit', severity: b.severity || 'Medium', status: b.status || 'Pending',
      assigned_to: b.assigned_to || b.assignedTo || '', target_date: b.target_date || b.targetDate || null, updated_at: now,
    };
    const rows = await t.read('audit_pending_points');
    const existing = rows.find((p) => p.id === id);
    if (existing) Object.assign(existing, upd);
    else rows.push({
      id, client_gstin, client_name: b.client_name || b.clientName || 'Client', origin_audit_id: b.origin_audit_id || b.originAuditId || '',
      origin_fy: b.origin_fy || b.originFy || '', origin_month: b.origin_month || b.originMonth || '', ...upd,
      resolution_remarks: null, resolved_in_month: null, verified_by: null, created_at: now, cleared_at: null,
    });
    await t.write('audit_pending_points', rows);
    return { success: true, id, message: 'Pending point saved' };
  }],

  ['PUT', '/api/audit-pending-points/:id', async ({ params, body: b }, t) => {
    const rows = await t.read('audit_pending_points');
    const p = rows.find((r) => r.id === params.id);
    if (!p) return [404, { success: false, error: 'Point not found' }];
    const now = Date.now();
    Object.assign(p, {
      status: coalesce(b.status || null, p.status),
      resolution_remarks: coalesce(b.resolution_remarks || b.resolutionRemarks || null, p.resolution_remarks),
      resolved_in_month: coalesce(b.resolved_in_month || b.resolvedInMonth || null, p.resolved_in_month),
      verified_by: coalesce(b.verified_by || b.verifiedBy || null, p.verified_by),
      cleared_at: b.status === 'Cleared' ? now : p.cleared_at,
      updated_at: now,
    });
    await t.write('audit_pending_points', rows);
    return { success: true, message: 'Pending point updated successfully' };
  }],
];

