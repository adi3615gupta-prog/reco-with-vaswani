/**
 * Website only (Phase 47): answers some `/api/...` calls in the browser, storing data in
 * the user's chosen folder instead of the desktop server's SQLite.
 */
import type { Route, Tables, WebReq } from './types';
import { monthlyAuditRoutes } from './monthlyAudit';
import { monthlyAuditBundleRoutes } from './monthlyAuditBundle';
import { auditStorageRoutes } from './auditStorage';
import { readJson, writeJson, writeFile, getFolderName, restoreFolder } from '@/lib/webFolderStore';
import { sendTallyRequest } from '@/lib/tallyApi';

/** Same XML and fields as server.js POST /api/tally/test-connection, sent through the Tally bridge extension. */
const tallyRoutes: Route[] = [
  ['POST', '/api/tally/test-connection', async ({ body }) => {
    const port = parseInt(body?.port || 9000, 10);
    if (isNaN(port) || port < 9000 || port > 9010) return [400, { success: false, isOnline: false, error: 'Invalid Tally port (9000-9010)' }];
    const xml = `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>ListOfCompanies</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="ListOfCompanies"><TYPE>Company</TYPE><FETCH>Name, FormalName, BooksFrom, GSTIN, State, Address, GUID</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;
    try {
      const text = await sendTallyRequest(xml, { host: 'localhost', port }, 4000);
      const m = (re: RegExp) => (text.match(re)?.[1] || '').trim();
      const companyName = m(/<NAME[^>]*>(.*?)<\/NAME>/i) || m(/<COMPANYNAME[^>]*>(.*?)<\/COMPANYNAME>/i);
      const isOnline = text.includes('COMPANY') || Boolean(companyName);
      return {
        success: isOnline, isOnline, port,
        companyName: companyName || (isOnline ? 'Tally Company' : ''),
        formalName: m(/<FORMALNAME[^>]*>(.*?)<\/FORMALNAME>/i) || companyName,
        gstin: m(/<GSTIN[^>]*>(.*?)<\/GSTIN>/i).toUpperCase(),
        booksFrom: m(/<BOOKSFROM[^>]*>(.*?)<\/BOOKSFROM>/i),
        state: m(/<STATE[^>]*>(.*?)<\/STATE>/i),
        guid: m(/<GUID[^>]*>(.*?)<\/GUID>/i),
        address: m(/<ADDRESS[^>]*>(.*?)<\/ADDRESS>/i),
      };
    } catch (err: any) {
      return { success: false, isOnline: false, port, error: err?.message || String(err) };
    }
  }],
];

/** CMA Report Excel, built in the browser by the desktop's Python script (src/lib/webApi/cma.ts). */
const cmaRoutes: Route[] = [
  ['POST', '/api/cma/generate', async ({ body }) => {
    try {
      const bytes = await (await import('./cma')).generateCmaWorkbook(body);
      return new Response(bytes, { status: 200, headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } });
    } catch (err: any) {
      return [500, { error: err?.message || String(err) }];
    }
  }],
];

// Bundle routes first: "/api/monthly-audits/:id" would otherwise match "export-bundle".
const ROUTES: Route[] = [...monthlyAuditBundleRoutes, ...tallyRoutes, ...monthlyAuditRoutes, ...auditStorageRoutes, ...cmaRoutes];

/** Tables live in "<data folder>/FinPulse Data/<table>.json". */
export const folderTables: Tables = {
  // Reading never opens the folder picker (that needs a click); with no folder yet there is simply no data.
  read: async (table) => {
    await restoreFolder();
    return getFolderName() ? readJson<any[]>(`FinPulse Data/${table}.json`, []) : [];
  },
  write: (table, rows) => writeJson(`FinPulse Data/${table}.json`, rows),
  writeFile: (path, data) => writeFile(path, data),
  folderReady: async () => {
    await restoreFolder();
    return Boolean(getFolderName());
  },
};

function match(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split('/');
  const a = path.split('/');
  if (p.length !== a.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(':')) params[p[i].slice(1)] = decodeURIComponent(a[i]);
    else if (p[i] !== a[i]) return null;
  }
  return params;
}

// One request at a time, so two saves never read-modify-write the same file together.
let queue: Promise<unknown> = Promise.resolve();

const json = (status: number, body: any) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Answer a web-build API call, or return null when the website does not handle that path. */
export async function handleWebApi(urlOrPath: string, init?: RequestInit, tables: Tables = folderTables): Promise<Response | null> {
  const url = new URL(urlOrPath, 'http://web.local');
  const method = (init?.method || 'GET').toUpperCase();
  if (url.pathname.startsWith('/api/tds/')) {
    const body = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : {};
    const run = queue.then(async () => (await import('./tds')).handleTdsApi(method, url, body));
    queue = run.catch(() => undefined);
    try {
      const out = await run;
      if (out) return json(out[0], out[1]);
    } catch (err: any) {
      return json(500, { success: false, error: err?.message || String(err) });
    }
    return null;
  }
  for (const [m, pattern, handler] of ROUTES) {
    if (m !== method) continue;
    const params = match(pattern, url.pathname);
    if (!params) continue;
    const req: WebReq = {
      params,
      query: Object.fromEntries(url.searchParams),
      body: typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : {},
    };
    const run = queue.then(() => handler(req, tables));
    queue = run.catch(() => undefined);
    try {
      const out = await run;
      if (out instanceof Response) return out;
      return Array.isArray(out) ? json(out[0], out[1]) : json(200, out);
    } catch (err: any) {
      return json(500, { success: false, error: err?.message || String(err) });
    }
  }
  return null;
}
