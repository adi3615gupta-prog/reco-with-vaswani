/**
 * Website data file for Monthly Audit: export everything as one bundle, import a bundle
 * from the desktop or another website session. Format: ./bundle.ts.
 */
import type { Route, Tables } from './types';
import { buildBundle, parseBundle, mergeRows, BUNDLE_KEYS, MONTHLY_AUDIT_TABLES, type Bundle } from './bundle';

export const monthlyAuditBundleRoutes: Route[] = [
  ['GET', '/api/monthly-audits/export-bundle', async (_req, t: Tables) => {
    if (t.folderReady && !(await t.folderReady())) return [409, { success: false, error: 'Choose a data folder first.' }];
    const tables: Record<string, any[]> = {};
    for (const name of MONTHLY_AUDIT_TABLES) tables[name] = await t.read(name);
    return buildBundle(tables);
  }],
  ['POST', '/api/monthly-audits/import-bundle', async ({ body }, t: Tables) => {
    let bundle: Bundle;
    try {
      bundle = parseBundle(body);
    } catch (err: any) {
      return [400, { success: false, error: err.message }];
    }
    try {
      // Read and merge every table first; write only once all reads have succeeded.
      const plan: [string, any[], number][] = [];
      for (const [name, rows] of Object.entries(bundle.tables)) {
        plan.push([name, mergeRows(await t.read(name), rows, BUNDLE_KEYS[name]), rows.length]);
      }
      const counts: Record<string, number> = {};
      for (const [name, merged, n] of plan) {
        await t.write(name, merged);
        counts[name] = n;
      }
      return { success: true, counts };
    } catch (err: any) {
      return [500, { success: false, error: err?.message || 'Could not import the data file.' }];
    }
  }],
];
