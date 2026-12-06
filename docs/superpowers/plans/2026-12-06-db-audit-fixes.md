# Database audit fixes 1-3 Implementation Plan

> **For agentic workers:** Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A failed or timed-out transaction is always rolled back before the connection is released; every `txSerialize` call site answers the HTTP request on failure; the vault key location is decided by the user.

**Architecture:** `dbTxQueue.js` gets one helper that sends a raw `ROLLBACK` (bypassing the guard) and only then ends the turn. Every failure path (sync throw, rejected promise, failed COMMIT, watchdog) uses it. Call sites in routes attach `.catch` to `txSerialize` so the request gets a 500 instead of hanging.

**Tech Stack:** Node ESM, sqlite3, Vitest 3.2.7.

## Global Constraints

- Desktop only. Do not touch `finpulse-web` (website question still open).
- No commit or push without the user's yes.

## Tasks

### Task 1: Rollback before releasing a turn (finding 1)
- Modify: `dbTxQueue.js` — `guardConnection` keeps the raw `run` in a symbol; `stateOf` stores `db`; new `abortTurn(st, tok, done)` = raw `ROLLBACK` (error ignored) then `endTurn`. Used by: `tok.grant` sync throw, rejected promise, resolved promise without COMMIT, watchdog timer, and a failed `COMMIT`/`END` issued in own context.
- Test: `src/test/dbTxLoad.test.ts` — new case: block throws after `BEGIN` + insert; row is absent, and a later plain write is visible and the `t` table has no extra rows.

### Task 2: Requests get an answer on failure (finding 2)
- Modify every `txSerialize(...)` / `runInTx(...)` call site that is not awaited: `ims_routes.js` (ingest, batch-ingest-multi and the other 8 blocks), `gstr1/db.js:94`, `gstr2b/db.js:651,1133`, `gstr2b_routes.js:1609`. Each gets `.catch` that sends 500 (routes) or `reject` (db helpers).
- Test: `src/test/dbShouldFix.test.ts` — POST `/api/ims/ingest` with `invoices: [null]` → 500 JSON, and the next request still works.

### Task 3: Vault key location (finding 3)
- Blocked on user's choice (see final message). No code until answered.

### Task 4: Verify
- `npx vitest run src/test/dbTxLoad.test.ts src/test/dbShouldFix.test.ts src/test/dbMustFix.test.ts`
- Full suite: expect the same 27 baseline failures in the same 6 files.
- `node --check` on changed JS files. Restart port 3001.
