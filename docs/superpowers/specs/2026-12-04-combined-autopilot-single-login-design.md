# Combined Autopilot: GSTR-1 then GSTR-2B in one portal login

Date: 2026-12-04
Size: small change (approach 1 chosen by user)

## Intent / why

"Sync Both Autopilot" (GSTR-3B working header) currently runs GSTR-1 and GSTR-2B one after another.
Each run opens its own Chromium, asks for login + CAPTCHA, and closes the browser at the end.
So the user logs in twice. Goal: one login, GSTR-1 first, then GSTR-2B on the same portal page, no second login.

## Goals

- One CAPTCHA/login for the whole combined run.
- GSTR-1 finishes, returns to Returns Dashboard with on-screen BACK (existing behaviour), GSTR-2B reuses that browser.
- Existing single-button GSTR-1 and GSTR-2B autopilots keep working unchanged.

## Non-goals

- No parallel GSTR-1 + GSTR-2B (one portal page cannot run both BACK flows at once).
- Cockpit "Sync Both" (ReturnsAutoIngestDeck `handleSyncBothAutopilot`) is not changed in this task. Follow-up.
- No changes to `finpulse-web/` (separate website copy).
- No change to the GST portal navigation rule: BACK button only, never `page.goto` to return.gst.gov.in.

## Anti-goals

- Must not leave a Chromium open forever. Kept browser closes after idle timeout.
- Must not delete or truncate any existing invoices or batches (Golden Rule).

## Constraints

- Root `server.js` imports `gstr1_routes.js` and `gstr2b_routes.js`. Those import `gstr1/*` and `gstr2b/*`. `server.cjs` is a legacy bundle, not used by `npm start`. Edit the modules, not `server.cjs`.
- Frontend "Sync Both" (`handleDownloadBothData`, `src/pages/ReturnsDashboard.tsx`) calls:
  - `POST /api/gstr1/portal-sync-browser` (sync, `handleDownloadGstr1Data`, ~line 1549)
  - `POST /api/gstr2b/portal-sync-browser` (sync legacy mode, `handleDownloadGstr2bData`, ~line 1701)
- `gstr1_routes.js` gives each request its own `clientBrowserState`, tracked in `activeBrowsers` per GSTIN.
- `gstr1/autopilot.js` `runGstr1Autopilot` closes the browser at end of success path (~1911, ~1942) and on error (~1967).
- `gstr2b/autopilot.js` `runGstr2bAutopilot` launches the browser and logs in (~170-560), then closes at each exit (~1730-1837).
- GSTR-2B sync route calls `createAndRunAutopilotJob` (`gstr2b/jobs.js`), which passes `browserRef` into the runner.

## Approaches (decided)

1. **Browser reuse (chosen):** GSTR-1 can leave its browser open and register it per GSTIN. GSTR-2B can take that live browser, check it is still logged in, and skip launch + login.
2. Combined backend job: one new route, one login, both steps inside. Cleanest, but needs both engines refactored. Rejected as too big.
3. Parallel runs: rejected, one page cannot run two BACK flows.

## Design (approach 1)

### New shared module: `gstr2b/portalSessionKeeper.js`

- `keepSession(gstin, { browser, context, page })`: stores the live session for that GSTIN, sets an idle timer.
- `takeSession(gstin)`: returns stored session (or null) and removes it from the store, clears timer.
- `closeSession(gstin)`: closes stored browser if any (used by timeout and cancel).
- Idle timeout: **5 minutes** (my call). Each `keepSession` restarts it.

### GSTR-1 (`gstr1/autopilot.js`, `runGstr1Autopilot`)

- New option `keepSessionOpen` (boolean, default false).
- On success (single-month path only), if `keepSessionOpen` is true: do not call `browser.close()`. Call `keepSession(gstin, {browser, context, page})` instead. Still set `browserState.current = null` only after handoff is recorded, so route cleanup does not kill it.
- On error or cancel: close as today (no change).

### GSTR-2B (`gstr2b/autopilot.js`, `runGstr2bAutopilot`)

- New option `reuseSession` (boolean, default false).
- Before the launch block (~line 163): if `reuseSession` and `takeSession(gstin)` returns a session:
  - check the page is not on `/login` and still shows logged-in marker (same check used at ~line 540 for login wait).
  - if logged in: set `browser`, `context`, `page` from session, skip launch and login, continue to existing `ensureReturnsSearchScreen` (already handles BACK + search screen).
  - if not logged in: close that browser and fall through to normal launch + login. User gets a CAPTCHA prompt as before (fallback).
- Exits stay as today (`browser.close()`), so 2B still closes its own browser at the end.

### Routes

- `gstr1_routes.js` `POST /api/gstr1/portal-sync-browser`: read `keepSessionOpen` from body, pass to `runGstr1Autopilot`.
- `gstr2b_routes.js` `POST /api/gstr2b/portal-sync-browser` (sync legacy branch): read `reuseSession` from body, pass through `createAndRunAutopilotJob` to runner. Add `reuseSession` to `createAndRunAutopilotJob` params and forward to `runGstr2bAutopilot`.
- Conflict guard: GSTR-1 `activeBrowsers` entry is deleted in `finally` as now. The kept browser is tracked by `portalSessionKeeper`, not `activeBrowsers`, so 2B start is not blocked by 409.

### Frontend

- `handleDownloadGstr1Data(opts?)` and `handleDownloadGstr2bData(opts?)` accept optional `{ keepSessionOpen }` / `{ reuseSession }` and add them to the POST body.
- `handleDownloadBothData` calls GSTR-1 with `{ keepSessionOpen: true }` and GSTR-2B with `{ reuseSession: true }`.
- Existing button clicks (single GSTR-1, single GSTR-2B) pass nothing, so behaviour is unchanged.

## My calls (not discussed with user)

- Idle timeout 5 min for kept browser.
- Reuse check = same logic as existing login-complete check (URL not `/login` + logged-in marker).
- If reuse check fails, fall back to fresh login with CAPTCHA. No hard error.
- Only the header "Sync Both Autopilot" is changed. Cockpit's "Sync Both" is follow-up.
- Scope excludes `finpulse-web/`.

## Left to builder

- Exact selectors for the logged-in marker: reuse existing selectors from `gstr2b/autopilot.js` ~line 540 (`hasLogout` / `isAuth`).
- Whether `context` needs to be stored separately from `browser` (keep both, cheap).

## Verification

- `npx tsc -p tsconfig.app.json --noEmit` for `src/pages/ReturnsDashboard.tsx`.
- `npx eslint` on changed frontend files.
- `npx vitest run` on existing gstr1/gstr2b tests (e.g. `src/test/gstr2bBulletproof.test.ts`, `src/test/gstr1FullYearJob.test.ts`).
- Live portal test not run here (needs real portal login + CAPTCHA by user).
