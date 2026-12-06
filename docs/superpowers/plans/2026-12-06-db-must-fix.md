# Database must-fix items Implementation Plan

> **For agentic workers:** executed inline in this session (user asked "fix the must-fix items"). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the six must-fix findings from the ponytail-audit of the database layer (desktop only, finpulse-web untouched).

**Architecture:** Keep the single SQLite connection. Add a small transaction queue and a single-writer lock file. Move the vault key next to the database when a data root is set. Fix client delete/re-add and the empty IMS ingest purge in place.

**Tech Stack:** Node.js (ESM backend), sqlite3, Express, Vitest.

## Tasks

1. Vault key follows the data root. `cryptoVault.js` uses `<dbdir>/.vault_key` when `DATA_ROOT` is set. A legacy `.vault_key` (repo root or USER_DATA_PATH) is copied there on first use. Test: legacy key copied; root key used.
2. Client delete is soft (`is_deleted=1`, new `last_updated`, pushed to vault). Test: route returns success, row hidden from list, vault entry has `is_deleted`.
3. Client re-add clears `is_deleted` and sets `last_updated`. Test: delete then POST same GSTIN → listed again.
4. IMS ingest with empty `invoices` does not purge the period. Test: existing invoices survive an empty ingest.
5. Async transactions on the shared connection go through `runSerializedTx` (new `dbTxQueue.js`). Test: two overlapping transactions run one after another.
6. Single-writer lock `<dbdir>/server.lock` (new `dbLock.js`), heartbeat 30 s, stale after 120 s, refuses a live lock from another host. Test: fresh foreign lock throws; stale lock is taken over.

Verification: vitest on the new tests; route checks against a temp server (SERVER_PORT and a temp DATA_ROOT, never the live DB); `npm run obfuscate` regenerates the bundle.
