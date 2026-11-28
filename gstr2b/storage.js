// Shared storage helpers for GST returns:
//  - canonical period key (YYYYMM) so "April 2026", "042026" and "2026-04" all map to 202604
//  - paise-safe rounding for money values
//  - raw portal payloads (JSON/Excel as received), kept with a content hash, never overwritten
//  - download/ingest log (who fetched what, when, with what result)
//  - GSTR-3B portal summary (storage for the 3B downloader); empty fetches never overwrite data
import { createHash, randomUUID } from 'crypto';

const MONTH_NUMBER = {
    january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
    july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
    jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
};

/**
 * periodKeyOf("April 2026") -> "202604"; accepts "042026", "April,2026", "Apr'26", "2026-04".
 * Returns null when the input is not a recognisable month.
 */
export function periodKeyOf(input) {
    const s = String(input || '').trim();
    if (!s) return null;
    let m = s.match(/^(\d{2})(\d{4})$/);                 // MMYYYY
    if (m) return validKey(Number(m[2]), Number(m[1]));
    m = s.match(/^(\d{4})[-/](\d{1,2})$/);               // YYYY-MM
    if (m) return validKey(Number(m[1]), Number(m[2]));
    m = s.match(/^([A-Za-z]+)[\s,']*(\d{4}|\d{2})$/);    // Month YYYY, Month,YYYY, Mon'YY
    if (m) {
        const month = MONTH_NUMBER[m[1].toLowerCase()];
        const year = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
        return month ? validKey(year, month) : null;
    }
    return null;
}

function validKey(year, month) {
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return null;
    return `${year}${String(month).padStart(2, '0')}`;
}

/** Money rounded to paise (2 decimals). Empty or non-numeric input becomes 0. */
export function roundPaise(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return Math.round(n * 100) / 100;
}

const run = (db, sql, params = []) => new Promise((resolve, reject) => {
    db.run(sql, params, function (err) { if (err) reject(err); else resolve(this); });
});
const get = (db, sql, params = []) => new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => { if (err) reject(err); else resolve(row); });
});

/** Creates the three storage tables if they are missing. Safe to call more than once. */
export async function ensureStorageTables(db) {
    await run(db, `CREATE TABLE IF NOT EXISTS gstr2b_raw_payloads (
        id TEXT PRIMARY KEY,
        client_gstin TEXT NOT NULL,
        period_key TEXT NOT NULL,
        return_period TEXT,
        form_type TEXT NOT NULL,
        source TEXT,
        content_type TEXT,
        content_sha256 TEXT NOT NULL,
        payload TEXT NOT NULL,
        fetched_at INTEGER NOT NULL,
        UNIQUE(client_gstin, form_type, period_key, content_sha256)
    )`);
    await run(db, `CREATE TABLE IF NOT EXISTS portal_download_log (
        id TEXT PRIMARY KEY,
        client_gstin TEXT,
        form_type TEXT,
        period_key TEXT,
        action TEXT NOT NULL,
        status TEXT NOT NULL,
        message TEXT,
        created_at INTEGER NOT NULL
    )`);
    await run(db, `CREATE INDEX IF NOT EXISTS idx_portal_download_log_lookup ON portal_download_log(client_gstin, form_type, period_key)`);
    await run(db, `CREATE TABLE IF NOT EXISTS gstr3b_portal_summary (
        id TEXT PRIMARY KEY,
        client_gstin TEXT NOT NULL,
        fy TEXT,
        period_key TEXT NOT NULL,
        status TEXT,
        summary_json TEXT,
        tax_payable_json TEXT,
        fetched_at INTEGER NOT NULL,
        UNIQUE(client_gstin, period_key)
    )`);
}

/**
 * Stores the payload exactly as received. The same content for the same client/form/period is stored once.
 * Returns { stored, duplicate, sha256 }.
 */
export async function saveRawPayload(db, { gstin, formType, period, source = 'UNKNOWN', contentType = 'application/json', payload }) {
    const periodKey = periodKeyOf(period);
    if (!gstin || !formType || !periodKey || typeof payload !== 'string' || payload.length === 0) {
        throw new Error('saveRawPayload: gstin, formType, a valid period and payload are required');
    }
    const sha256 = createHash('sha256').update(payload, 'utf8').digest('hex');
    const existing = await get(db,
        `SELECT id FROM gstr2b_raw_payloads WHERE client_gstin = ? AND form_type = ? AND period_key = ? AND content_sha256 = ?`,
        [String(gstin).toUpperCase(), formType.toUpperCase(), periodKey, sha256]);
    if (existing) return { stored: false, duplicate: true, sha256 };
    await run(db,
        `INSERT INTO gstr2b_raw_payloads (id, client_gstin, period_key, return_period, form_type, source, content_type, content_sha256, payload, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [randomUUID(), String(gstin).toUpperCase(), periodKey, String(period), formType.toUpperCase(), source, contentType, sha256, payload, Date.now()]);
    return { stored: true, duplicate: false, sha256 };
}

/** Appends one row to the download/ingest log. */
export async function logPortalDownload(db, { gstin = null, formType = null, period = null, action, status, message = null }) {
    await run(db,
        `INSERT INTO portal_download_log (id, client_gstin, form_type, period_key, action, status, message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [randomUUID(), gstin ? String(gstin).toUpperCase() : null, formType ? String(formType).toUpperCase() : null,
            periodKeyOf(period), String(action), String(status), message, Date.now()]);
}

/**
 * Saves the GSTR-3B portal summary for one period. A fetch that returns nothing (no summary and no tax payable)
 * never overwrites what is already stored. Returns { stored }.
 */
export async function savePortal3bSummary(db, { gstin, fy = null, period, status = 'FETCHED', summary = null, taxPayable = null }) {
    const periodKey = periodKeyOf(period);
    if (!gstin || !periodKey) throw new Error('savePortal3bSummary: gstin and a valid period are required');
    if (summary == null && taxPayable == null) return { stored: false };
    await run(db,
        `INSERT INTO gstr3b_portal_summary (id, client_gstin, fy, period_key, status, summary_json, tax_payable_json, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(client_gstin, period_key) DO UPDATE SET
            fy = COALESCE(excluded.fy, gstr3b_portal_summary.fy),
            status = excluded.status,
            summary_json = COALESCE(excluded.summary_json, gstr3b_portal_summary.summary_json),
            tax_payable_json = COALESCE(excluded.tax_payable_json, gstr3b_portal_summary.tax_payable_json),
            fetched_at = excluded.fetched_at`,
        [randomUUID(), String(gstin).toUpperCase(), fy, periodKey, status,
            summary == null ? null : JSON.stringify(summary),
            taxPayable == null ? null : JSON.stringify(taxPayable), Date.now()]);
    return { stored: true };
}
