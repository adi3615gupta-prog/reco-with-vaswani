# Combined Autopilot Single Login Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Sync Both Autopilot" runs GSTR-1 and then GSTR-2B in one portal login: GSTR-1 leaves its browser open for that GSTIN, GSTR-2B reuses it and skips launch and login.

**Architecture:** A small shared keeper module (`gstr2b/portalSessionKeeper.js`) holds at most one live portal session per GSTIN with a 5-minute idle timeout. GSTR-1 can hand its browser to the keeper; GSTR-2B can take it and verify the portal is still logged in, falling back to a normal login if not. Request flags (`keepSessionOpen`, `reuseSession`) carry the choice from the frontend button through the routes.

**Tech Stack:** Node.js ESM (Express routes, Playwright), React 18 + TypeScript (`ReturnsDashboard.tsx`), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-04-combined-autopilot-single-login-design.md`

## Global Constraints

- GST portal navigation only via the on-screen `BACK` button. Never `page.goto()` to `return.gst.gov.in`.
- Download failures, disconnects, cancels must never delete or truncate existing invoices or batches.
- Idle timeout for a kept portal session: `5 * 60 * 1000` ms.
- Do not edit `server.cjs` (legacy bundle, not used by `npm start`) or anything under `finpulse-web/`.
- Only the header "Sync Both Autopilot" in `ReturnsDashboard.tsx` changes. The cockpit `handleSyncBothAutopilot` is out of scope.

## Review Focus

1. Kept browser sits idle past 5 minutes → it is closed by the timer and GSTR-2B starts a fresh login (no hang, no zombie Chromium). Test: Task 1.
2. Kept browser's portal session expired while idle → GSTR-2B detects the `/login` page and falls back to a fresh login. Test: Task 1 (`isPortalLoggedIn`).
3. A second `keepSession` for the same GSTIN while one is still held → the old browser is closed first, not leaked. Test: Task 1.
4. GSTR-1 fails or is cancelled midway → nothing is kept; browser is closed; GSTR-2B falls back to a normal login. Test: Task 1 (`releaseSession` with `keep: false`).
5. `takeSession` for a different GSTIN → returns null and never hands over another client's browser. Test: Task 1.

---

### Task 1: Portal session keeper module

**Files:**
- Create: `gstr2b/portalSessionKeeper.js`
- Test: `src/test/portalSessionKeeper.test.ts`

**Interfaces:**
- Produces:
  - `IDLE_MS = 5 * 60 * 1000` (export)
  - `keepSession(gstin: string, session: { browser, context, page }): Promise<void>` — if a session already exists for `gstin`, close its browser first; store new session; (re)start idle timer that calls `closeSession(gstin)`.
  - `takeSession(gstin: string): { browser, context, page } | null` — returns and removes the stored session, clears its timer. Returns null if none (and for any other GSTIN).
  - `closeSession(gstin: string): Promise<void>` — removes stored session and closes its browser (errors swallowed).
  - `releaseSession(gstin: string, session: { browser, context, page }, opts: { keep: boolean }): Promise<void>` — `keep ? keepSession(...) : session.browser.close()` (errors swallowed).
  - `isPortalLoggedIn({ url: string, hasLogout: boolean }): boolean` — `!url.includes('/login') && hasLogout`.

- [ ] **Step 1: Write the failing tests**

```ts
// src/test/portalSessionKeeper.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as keeper from '../../gstr2b/portalSessionKeeper.js';

const fakeSession = () => ({ browser: { close: vi.fn().mockResolvedValue(undefined) }, context: {}, page: {} });

describe('portalSessionKeeper', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); });

  it('takeSession returns the kept session once, then null', async () => {
    const s = fakeSession();
    await keeper.keepSession('27AAAAA0000A1Z5', s);
    expect(keeper.takeSession('27AAAAA0000A1Z5')).toBe(s);
    expect(keeper.takeSession('27AAAAA0000A1Z5')).toBeNull();
  });

  it('takeSession for another GSTIN returns null and does not close the kept browser', async () => {
    const s = fakeSession();
    await keeper.keepSession('27AAAAA0000A1Z5', s);
    expect(keeper.takeSession('29BBBBB1111B1Z6')).toBeNull();
    expect(s.browser.close).not.toHaveBeenCalled();
    await keeper.closeSession('27AAAAA0000A1Z5');
  });

  it('closes the kept browser after IDLE_MS', async () => {
    const s = fakeSession();
    await keeper.keepSession('27AAAAA0000A1Z5', s);
    await vi.advanceTimersByTimeAsync(keeper.IDLE_MS);
    expect(s.browser.close).toHaveBeenCalledTimes(1);
    expect(keeper.takeSession('27AAAAA0000A1Z5')).toBeNull();
  });

  it('keepSession for same GSTIN closes the previous browser first', async () => {
    const a = fakeSession();
    const b = fakeSession();
    await keeper.keepSession('27AAAAA0000A1Z5', a);
    await keeper.keepSession('27AAAAA0000A1Z5', b);
    expect(a.browser.close).toHaveBeenCalledTimes(1);
    expect(b.browser.close).not.toHaveBeenCalled();
    await keeper.closeSession('27AAAAA0000A1Z5');
  });

  it('releaseSession with keep:false closes the browser and keeps nothing', async () => {
    const s = fakeSession();
    await keeper.releaseSession('27AAAAA0000A1Z5', s, { keep: false });
    expect(s.browser.close).toHaveBeenCalledTimes(1);
    expect(keeper.takeSession('27AAAAA0000A1Z5')).toBeNull();
  });

  it('isPortalLoggedIn is false on /login and true only with logout marker off /login', () => {
    expect(keeper.isPortalLoggedIn({ url: 'https://services.gst.gov.in/services/login', hasLogout: true })).toBe(false);
    expect(keeper.isPortalLoggedIn({ url: 'https://return.gst.gov.in/returns/auth/dashboard', hasLogout: false })).toBe(false);
    expect(keeper.isPortalLoggedIn({ url: 'https://return.gst.gov.in/returns/auth/dashboard', hasLogout: true })).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/test/portalSessionKeeper.test.ts`
Expected: FAIL with "Failed to load ... portalSessionKeeper.js"

- [ ] **Step 3: Implement the module**

Create `gstr2b/portalSessionKeeper.js` with the exports listed above. One `Map<gstin, { session, timer }>`. Timer via `setTimeout(...).unref?.()` so it never keeps the process alive. Use `session.browser?.close?.().catch?.(() => {})` pattern so a missing browser never throws.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/test/portalSessionKeeper.test.ts`
Expected: PASS (5 tests)

- [ ] **Step 5: Commit**

```bash
git add gstr2b/portalSessionKeeper.js src/test/portalSessionKeeper.test.ts
git commit -m "feat(autopilot): add portal session keeper with idle timeout"
```

---

### Task 2: GSTR-1 keeps its browser when asked

**Files:**
- Modify: `gstr1/autopilot.js` (`runGstr1Autopilot` signature ~line 67; single-month success path ~lines 1901-1912)

**Interfaces:**
- Consumes: `releaseSession`, from Task 1 (`import { releaseSession } from '../gstr2b/portalSessionKeeper.js'`).
- Produces: `runGstr1Autopilot({ ..., keepSessionOpen = false })`. When true and single-month success: session is handed to the keeper and `browserState.current` is set to `null`.

- [ ] **Step 1: Add the param**

Add `keepSessionOpen = false` to the destructured parameters of `runGstr1Autopilot` (after `onEvent = null`).

- [ ] **Step 2: Replace the close on single-month success**

In the single-month success branch, replace the lines `await browser.close().catch(() => {}); if (browserState) browserState.current = null;` (around line 1911-1912) with:

```js
await releaseSession(gstinUpper, { browser, context, page }, { keep: keepSessionOpen });
if (browserState) browserState.current = null;
```

Leave the 12-month branch and every error/cancel path unchanged.

- [ ] **Step 3: Check the request-close handler**

The `req.on('close')` handler (~line 163) closes `browser` when `!parsedInvoices && !capturedSummary`. Confirm on success `capturedSummary` or `parsedInvoices` is set, so the kept browser is not closed by it. If not set in the path, guard with `!keepSessionOpen` in that handler. No new tests (Playwright path); verified in Task 6 by reading.

- [ ] **Step 4: Verification**

Run: `npx vitest run src/test/gstr1FullYearJob.test.ts`
Expected: PASS (existing tests unchanged).

- [ ] **Step 5: Commit**

```bash
git add gstr1/autopilot.js
git commit -m "feat(gstr1): optionally keep portal browser open after single-month sync"
```

---

### Task 3: GSTR-2B reuses a kept session

**Files:**
- Modify: `gstr2b/autopilot.js` (`runGstr2bAutopilot` signature ~line 90; before the launch block at ~line 163; launch + login block through ~line 560 gets wrapped)

**Interfaces:**
- Consumes: `takeSession`, `closeSession`, `isPortalLoggedIn` from Task 1.
- Produces: `runGstr2bAutopilot({ ..., reuseSession = false })`.

- [ ] **Step 1: Add the param**

Add `reuseSession = false` to the destructured parameters of `runGstr2bAutopilot`.

- [ ] **Step 2: Try the kept session before launching**

Before the `let chromiumModule;` block (~line 163), add:

```js
let reused = reuseSession ? takeSession(gstinUpper) : null;
if (reused) {
    const url = reused.page.url();
    const hasLogout = await reused.page.locator('<same logout selector used at ~line 540>').count().then(n => n > 0).catch(() => false);
    if (!isPortalLoggedIn({ url, hasLogout })) {
        console.log('[GSTR-2B Autopilot] Kept portal session expired; falling back to fresh login.');
        await reused.browser.close().catch(() => {});
        reused = null;
    }
}
```

Use the exact logged-in marker selector already used in the login-complete check (~line 540). Do not invent a new one.

- [ ] **Step 3: Skip launch and login when reused**

Wrap the existing launch block (`chromiumModule` import through the login-complete wait, ~lines 163-560) in `if (!reused) { ... }`. When reused, set:

```js
browser = reused.browser;
context = reused.context;
page = reused.page;
if (browserState) browserState.current = browser;
```

Keep `browser`, `context`, `page` as `let` (declared at ~line 170-172). Re-indent is fine.

- [ ] **Step 4: Verification**

Run: `npx vitest run src/test/gstr2bBulletproof.test.ts`
Expected: PASS (existing tests unchanged).

- [ ] **Step 5: Commit**

```bash
git add gstr2b/autopilot.js
git commit -m "feat(gstr2b): reuse kept portal session and skip login when still logged in"
```

---

### Task 4: Plumb flags through jobs and routes

**Files:**
- Modify: `gstr2b/jobs.js` (`createAndRunAutopilotJob` params + runner call ~lines 230-304)
- Modify: `gstr1_routes.js` (`POST /api/gstr1/portal-sync-browser` ~line 476)
- Modify: `gstr2b_routes.js` (`POST /api/gstr2b/portal-sync-browser`, sync branch ~lines 880-890)

**Interfaces:**
- Consumes: `keepSessionOpen` (Task 2), `reuseSession` (Task 3).
- Produces: request body fields `keepSessionOpen: boolean` (GSTR-1) and `reuseSession: boolean` (GSTR-2B). Missing fields default to false.

- [ ] **Step 1: `gstr2b/jobs.js`**

Add `reuseSession = false` to `createAndRunAutopilotJob`'s destructured params. Add `reuseSession` to the object passed to `runner(...)` (~line 288-304).

- [ ] **Step 2: `gstr1_routes.js`**

In the `portal-sync-browser` handler destructure `keepSessionOpen` from `req.body`, pass `keepSessionOpen: Boolean(keepSessionOpen)` into `runGstr1Autopilot` (the call at ~line 492). Do not change the `pdf` routes.

- [ ] **Step 3: `gstr2b_routes.js`**

In the `portal-sync-browser` handler (~line 845) destructure `reuseSession`. In the sync branch's `createAndRunAutopilotJob({...})` call (~line 882) add `reuseSession: Boolean(reuseSession)`. Leave the async branch unchanged.

- [ ] **Step 4: Verification**

Run: `node --check gstr2b/jobs.js && node --check gstr1_routes.js && node --check gstr2b_routes.js`
Expected: no output, exit 0 for each.

- [ ] **Step 5: Commit**

```bash
git add gstr2b/jobs.js gstr1_routes.js gstr2b_routes.js
git commit -m "feat(autopilot): pass keepSessionOpen and reuseSession through routes"
```

---

### Task 5: Frontend Sync Both uses the two flags

**Files:**
- Modify: `src/pages/ReturnsDashboard.tsx` (`handleDownloadGstr1Data` ~line 1532, `handleDownloadGstr2bData` ~line 1684, `handleDownloadBothData` ~line 1889, header GSTR-1 button `onClick` ~line 2874)

**Interfaces:**
- Produces: `type PortalSyncOpts = { keepSessionOpen?: boolean; reuseSession?: boolean }`. Both `handleDownloadGstr1Data(opts: PortalSyncOpts = {})` and `handleDownloadGstr2bData(opts: PortalSyncOpts = {})` add the flag to their POST JSON body.

- [ ] **Step 1: Record ESLint baseline**

Run: `npx eslint src/pages/ReturnsDashboard.tsx | tail -n 3`
Record the problem count. Use it to compare after the change.

- [ ] **Step 2: Stop the click event becoming `opts`**

Both single buttons use `onClick={handleDownloadGstr1Data}` / `onClick={handleDownloadGstr2bData}`. Change them to `onClick={() => handleDownloadGstr1Data()}` and `onClick={() => handleDownloadGstr2bData()}`. Otherwise the click event is passed as `opts`.

- [ ] **Step 3: Accept opts and send flags**

Add the `PortalSyncOpts` type near the top of the file (next to other local types). Update the two function signatures. In each fetch body, add `keepSessionOpen: !!opts.keepSessionOpen` (GSTR-1) or `reuseSession: !!opts.reuseSession` (GSTR-2B) to the existing `JSON.stringify({...})`.

- [ ] **Step 4: Sync Both passes the flags**

In `handleDownloadBothData`, replace the two calls with:

```ts
await handleDownloadGstr1Data({ keepSessionOpen: true });
await handleDownloadGstr2bData({ reuseSession: true });
```

- [ ] **Step 5: Verification**

Run: `npx tsc -p tsconfig.app.json --noEmit 2>&1 | findstr ReturnsDashboard`
Expected: no output (no errors in this file).

Run: `npx eslint src/pages/ReturnsDashboard.tsx | tail -n 3`
Expected: same problem count as Step 1.

- [ ] **Step 6: Commit**

```bash
git add src/pages/ReturnsDashboard.tsx
git commit -m "feat(returns): Sync Both runs GSTR-1 then GSTR-2B in one portal session"
```

---

### Task 6: Final verification

**Files:** none changed.

- [ ] **Step 1: Unit tests**

Run: `npx vitest run src/test/portalSessionKeeper.test.ts src/test/gstr1FullYearJob.test.ts src/test/gstr2bBulletproof.test.ts`
Expected: all PASS.

- [ ] **Step 2: Read the code path**

Confirm by reading: GSTR-1 single-month success calls `releaseSession` with `keep: keepSessionOpen`; GSTR-2B reuse block runs before launch; `reuseSession` reaches the runner through `createAndRunAutopilotJob`.

- [ ] **Step 3: Live test (user)**

User runs "Sync Both Autopilot" once on a real client. Expected: one CAPTCHA, GSTR-1 downloads, returns to dashboard, GSTR-2B downloads with no second login page. Not run by the agent (needs real portal login).

---

## Self-Review

- **Spec coverage:** Goals (one login, GSTR-1 then 2B, existing buttons unchanged) → Tasks 2-5. Idle 5 min → Task 1. Fallback to login → Task 3. Non-goals (cockpit, finpulse-web, server.cjs) → Global Constraints. Covered.
- **Types:** `keepSession`, `takeSession`, `closeSession`, `releaseSession`, `isPortalLoggedIn`, `IDLE_MS` — same names in Tasks 1, 2, 3. Flags `keepSessionOpen` and `reuseSession` match across Tasks 2-5.
- **Gaps fixed:** Added the `onClick` event-as-opts fix (Task 5 Step 2). Added the request-close handler check (Task 2 Step 3).
- **Open placeholder:** Task 3 Step 2 says "same logout selector used at ~line 540" — the implementer must copy the exact selector from that line. Acceptable: the reference is exact.
- **Proportion:** Plan is shorter than the code it touches; bodies are signatures, test names and assertions.

Plan complete and saved to `docs/superpowers/plans/2026-12-04-combined-autopilot-single-login.md`. Please review the plan. Which execution approach would you prefer?

- **Subagent-driven** — a fresh subagent implements each task and a fresh reviewer checks it before the next one starts, then a whole-branch review at the end. Most thorough; costs a fresh context per task and per review.
- **Native** — I implement every task myself in this session, then one fresh reviewer checks the whole branch. Cheapest and fastest; no independent review until the end.

For this plan I recommend **Native**, because the six tasks are small and share a few tight interfaces (the keeper functions and two flags), and a mistake here only affects the Sync Both button, which is easy to roll back. Does the plan capture what you want, and which approach should we use?

