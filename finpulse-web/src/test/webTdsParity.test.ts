// @vitest-environment node
/**
 * The website runs tds_routes.js over sql.js (src/lib/webApi/sqliteRoutes.ts). This test sends the
 * same TDS requests to the desktop setup (node sqlite3) and to the website setup, and expects the
 * same answers, ids and timestamps aside.
 */
import { describe, it, expect, vi } from 'vitest';
import path from 'path';
import sqlite3 from 'sqlite3';
import initSqlJs from 'sql.js';

vi.mock('sql.js/dist/sql-wasm.wasm?url', () => ({ default: '' }));

import setupTdsRoutes from '../../tds_routes.js';
import { SqliteAdapter, createRecordingApp, matchRoute, callHandler } from '@/lib/webApi/sqliteRoutes';

type Call = [method: string, path: string, body?: any];

async function backend(db: any) {
  const { app, routes } = createRecordingApp();
  setupTdsRoutes(app as any, db);
  await new Promise((r) => setTimeout(r, 200)); // table creation + rule seeding
  return async ([method, p, body]: Call) => {
    const url = new URL(p, 'http://x');
    const hit = matchRoute(routes, method, url.pathname)!;
    expect(hit, `${method} ${p}`).toBeTruthy();
    const out = await callHandler(hit.handler, { params: hit.params, query: Object.fromEntries(url.searchParams), body: body || {} });
    await new Promise((r) => setTimeout(r, 20));
    return out;
  };
}

/** Drop values that differ on every run (random ids, clock times) and sort arrays of rows. */
function normalize(v: any): any {
  if (Array.isArray(v)) {
    const arr = v.map(normalize);
    return arr.every((x) => x && typeof x === 'object' && !Array.isArray(x)) ? arr.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))) : arr;
  }
  if (v && typeof v === 'object') {
    const o: any = {};
    for (const k of Object.keys(v).sort()) {
      if (/^(id|.*_id|.*Id|created_?at|createdAt|calculated_?at|calculatedAt|updated_?at|updatedAt|timestamp)$/i.test(k)) continue;
      o[k] = normalize(v[k]);
    }
    return o;
  }
  if (typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(v)) return '<uuid>';
  return v;
}

const SCRIPT: Call[] = [
  ['GET', '/api/tds/rules'],
  ['POST', '/api/tds/extract-ledgers', {
    ledgers: [
      { ledgerName: 'Contract Charges', parentGroup: 'Direct Expenses', parentGroupPath: 'Direct Expenses' },
      { ledgerName: 'Professional Fees', parentGroup: 'Indirect Expenses', parentGroupPath: 'Indirect Expenses' },
      { ledgerName: 'TDS Payable 194C', parentGroup: 'Duties & Taxes', parentGroupPath: 'Duties & Taxes,Current Liabilities' },
      { ledgerName: 'Sundry Debtor A', parentGroup: 'Sundry Debtors', parentGroupPath: 'Sundry Debtors,Current Assets' },
    ],
  }],
  ['POST', '/api/tds/ledgers/update', { ledgerName: 'Contract Charges', sectionCode: '194C' }],
  ['POST', '/api/tds/ledgers/update', { ledgerName: 'TDS Payable 194C', isTdsLedger: true }],
  ['POST', '/api/tds/group-mappings', { expenseGroup: 'Indirect Expenses', sectionCode: '194J(b)' }],
  ['GET', '/api/tds/group-mappings'],
  ['GET', '/api/tds/ledgers'],
  ['GET', '/api/tds/group-tree'],
  ['POST', '/api/tds/process-pan', { parties: [{ partyName: 'Ravi Builders', pan: 'ABCPR1234K' }, { partyName: 'XYZ Consultants LLP', pan: 'AAAFX9876L' }] }],
  ['GET', '/api/tds/parties'],
  ['POST', '/api/tds/reconcile', {
    transactions: [
      { partyName: 'Ravi Builders', pan: 'ABCPR1234K', ledgerName: 'Contract Charges', date: '2025-05-10', amount: 150000, actualTdsDeducted: 1500, voucherNumber: 'J1' },
      { partyName: 'Ravi Builders', pan: 'ABCPR1234K', ledgerName: 'Contract Charges', date: '2025-08-02', amount: 20000, actualTdsDeducted: 0, voucherNumber: 'J2' },
      { partyName: 'XYZ Consultants LLP', pan: 'AAAFX9876L', ledgerName: 'Professional Fees', date: '2025-06-15', amount: 80000, actualTdsDeducted: 8000, voucherNumber: 'J3' },
    ],
    form26qRecords: [
      { partyPan: 'ABCPR1234K', partyName: 'Ravi Builders', section: '194C', amountPaid: 150000, tdsDeducted: 1500 },
      { partyPan: 'AAAFX9876L', partyName: 'XYZ Consultants LLP', section: '194J', amountPaid: 70000, tdsDeducted: 7000 },
    ],
  }],
  ['POST', '/api/tds/remove-unmapped'],
  ['GET', '/api/tds/ledgers'],
];

describe('TDS on the website gives the same answers as the desktop server', () => {
  it('runs the same request script on sqlite3 and on sql.js', async () => {
    const desktop = await backend(new sqlite3.Database(':memory:'));
    const SQL = await initSqlJs({ locateFile: () => path.resolve(__dirname, '../../node_modules/sql.js/dist/sql-wasm.wasm') });
    const web = await backend(new SqliteAdapter(new SQL.Database()));

    for (const call of SCRIPT) {
      const [dStatus, dBody] = await desktop(call);
      const [wStatus, wBody] = await web(call);
      expect(wStatus, `${call[0]} ${call[1]}`).toBe(dStatus);
      expect(normalize(wBody), `${call[0]} ${call[1]}`).toEqual(normalize(dBody));
      if (call[1] === '/api/tds/reconcile') {
        // A real reconciliation, not the same error twice.
        expect(dStatus).toBe(200);
        expect(JSON.stringify(wBody)).toContain('ABCPR1234K');
      }
    }
  }, 30000);
});
