/**
 * Website data file for Monthly Audit: export everything as one bundle, import a bundle
 * from the desktop or another website session. Format: ./bundle.ts.
 */
import type { Route, Tables } from './types';
import { buildBundle, parseBundle, mergeRows, MONTHLY_AUDIT_TABLES, type Bundle } from './bundle';

export const monthlyAuditBundleRoutes: Route[] = [
  ['GET', '/api/monthly-audits/export-bundle', async (_req, t: Tables) => {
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
    const counts: Record<string, number> = {};
    for (const [name, rows] of Object.entries(bundle.tables)) {
      const merged = mergeRows(await t.read(name), rows);
      await t.write(name, merged);
      counts[name] = rows.length;
    }
    return { success: true, counts };
  }],
];
