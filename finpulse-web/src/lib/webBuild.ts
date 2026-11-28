/**
 * Web build switch (Phase 42, v2.10).
 * ====================================
 * `VITE_WEB_BUILD=true npm run build` produces the browser-only build for the
 * public website. With the flag unset (desktop / Electron build) nothing here
 * changes behaviour.
 */

export const IS_WEB_BUILD: boolean = import.meta.env.VITE_WEB_BUILD === 'true';

/**
 * Routes that work in the web build without a local server.
 * 'hub' is the suite picker; the rest are browser-only suites.
 * Phase 43 will hide the server-only steps inside these routes.
 */
// 'tally-direct' and 'ledger-import' talk to Tally through the FinPulse Tally Bridge extension.
export const WEB_ALLOWED_ROUTES: readonly string[] = ['hub', 'reco', 'income-tax', 'tally-direct', 'ledger-import', 'tally', 'tally-xml',
  'audit', 'clause44', 'depreciation', 'fin-statements', 'tracker', 'gstin-scan', 'voucher-reclass',
  'monthly-audit', 'bank-cma',
  'tds-reco', 'cma'];
// monthly-audit, the audit saves and tds-reco keep their data in the user's data folder (src/lib/webApi).

/** True when the route can be shown. Always true in the desktop build. */
export const isRouteAvailableOnWeb = (route: string): boolean =>
  !IS_WEB_BUILD || WEB_ALLOWED_ROUTES.includes(route);
