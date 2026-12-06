// One SQLite connection serves every route, and a transaction is connection-wide: any write
// issued while a transaction is open lands inside it. This module keeps the two apart:
//   - guardConnection(db): plain statements wait while a transaction is open on that connection.
//   - runInTx(db, fn): takes the connection's transaction turn, runs fn, and ends the turn at
//     COMMIT or ROLLBACK (or when fn's promise settles). Statements issued inside fn (async or
//     sync callbacks, found through AsyncLocalStorage) run at once; everyone else waits.
import { AsyncLocalStorage } from 'async_hooks';

const als = new AsyncLocalStorage();
const states = new WeakMap();
const GUARDED = Symbol('txGuarded');
const RAW_RUN = Symbol('txRawRun'); // db.run before the guard wrapped it

/** A turn held longer than this is released, so one stuck request cannot freeze the app. */
export const TX_WATCHDOG_MS = 5 * 60_000;

function stateOf(db) {
  let st = states.get(db);
  if (!st) {
    st = { db, owner: null, inFlight: 0, waitingTx: [], waitingPlain: [] };
    states.set(db, st);
  }
  return st;
}

function pump(st) {
  if (!st.owner && st.inFlight === 0 && st.waitingTx.length) {
    const tok = st.waitingTx.shift();
    st.owner = tok;
    tok.timer = setTimeout(() => {
      console.error('[DB TX] a transaction stayed open too long; rolling it back and releasing its turn');
      abortTurn(st, tok);
    }, TX_WATCHDOG_MS);
    if (tok.timer.unref) tok.timer.unref();
    tok.grant();
  }
  if (!st.owner && st.waitingTx.length === 0 && st.waitingPlain.length) {
    const pending = st.waitingPlain.splice(0);
    for (const go of pending) go();
  }
}

function endTurn(st, tok) {
  if (tok.ended) return;
  tok.ended = true;
  clearTimeout(tok.timer);
  if (st.owner === tok) st.owner = null;
  pump(st);
}

/** Sends a raw ROLLBACK (bypasses the guard). Harmless when no transaction is open. */
function rollbackRaw(db, done) {
  const raw = db[RAW_RUN];
  if (!raw) return done();
  raw.call(db, 'ROLLBACK', () => done());
}

/**
 * Releases a turn that did not end its own transaction. A transaction left open would
 * absorb every later write on the connection, so it is rolled back before the turn is released.
 */
function abortTurn(st, tok) {
  if (tok.ended || tok.aborting) return;
  tok.aborting = true;
  rollbackRaw(st.db, () => endTurn(st, tok));
}

// ROLLBACK TO <savepoint> and RELEASE leave the transaction open; only a whole-transaction end closes the turn
const ENDS_TX = /^\s*(COMMIT|END|ROLLBACK)\b(?!\s+TO\b)/i;

/** Callback for ADD COLUMN migrations: "duplicate column" is expected on a migrated DB; anything else is logged. */
export function addColumnDone(err) {
  if (err && !/duplicate column name/i.test(err.message)) {
    console.error('[DB] migration step failed:', err.message);
  }
}

function dispatch(db, st, orig, self, args) {
  const last = args[args.length - 1];
  const userCb = typeof last === 'function' ? last : null;
  const argv = userCb ? args.slice(0, -1) : args.slice();
  const sql = typeof args[0] === 'string' ? args[0] : '';
  // Context of the code that issued this statement. node-sqlite3 callbacks do not carry it,
  // so the callback runs inside it: statements queued from a callback stay in the same turn.
  const store = als.getStore();
  const own = store && store.st === st && !store.ended ? store : null;

  const issue = (complete) => {
    const cb = function (err, ...rest) {
      complete(err);
      if (userCb) {
        const run = () => userCb.call(this, err, ...rest);
        try {
          return store ? als.run(store, run) : run();
        } catch (e) {
          // A throw inside a transaction's callback would leave the transaction open and hold every
          // other write. Roll it back and release the turn. Not rethrown: node-sqlite3 cannot take a
          // JS exception thrown out of its own callback and the process would abort on the next call.
          if (store && store.st === st && !store.ended) {
            console.error('[DB TX] a callback failed inside a transaction; rolling it back:', e && e.message);
            abortTurn(st, store);
            return undefined;
          }
          // Outside a transaction: log it and keep the process up. Rethrowing here would make
          // node-sqlite3 abort the whole server a few database calls later.
          console.error('[DB] a callback failed (the request may need its own error handling):', e && e.message);
          return undefined;
        }
      }
      if (err) db.emit('error', err);
      return undefined;
    };
    return orig.apply(self, [...argv, cb]);
  };

  if (own) {
    return issue((err) => {
      if (!ENDS_TX.test(sql)) return;
      // A COMMIT that fails (e.g. database busy) keeps the transaction open: roll it back before the turn ends
      if (err && !/^\s*ROLLBACK\b/i.test(sql)) return rollbackRaw(db, () => endTurn(st, own));
      endTurn(st, own);
    });
  }

  const start = () => {
    st.inFlight++;
    let done = false;
    return issue(() => {
      if (done) return;
      done = true;
      st.inFlight--;
      pump(st);
    });
  };

  if (!st.owner && st.waitingTx.length === 0) return start();
  st.waitingPlain.push(() => start());
  return self;
}

/**
 * Makes this connection safe to share: plain statements wait while a transaction runs on it.
 * Call once, right after the connection is opened.
 */
export function guardConnection(db) {
  if (!db || db[GUARDED]) return db;
  const st = stateOf(db);
  db[RAW_RUN] = db.run;
  // A failed statement with no callback is emitted as 'error'. Without a listener that throws inside
  // node-sqlite3's callback, and the write is lost. Log it here instead.
  if (typeof db.on === 'function') {
    db.on('error', (e) => console.error('[DB] statement failed (no callback to report to):', e && e.message));
  }
  for (const name of ['run', 'get', 'all', 'exec']) {
    const orig = db[name];
    if (typeof orig !== 'function') continue;
    db[name] = function (...args) {
      return dispatch(db, st, orig, this === undefined ? db : this, args);
    };
  }
  const origPrepare = db.prepare;
  if (typeof origPrepare === 'function') {
    db.prepare = function (...args) {
      const stmt = origPrepare.apply(this, args);
      for (const name of ['run', 'get', 'all']) {
        const orig = stmt[name];
        if (typeof orig !== 'function') continue;
        stmt[name] = function (...a) {
          return dispatch(db, st, orig, stmt, a);
        };
      }
      // finalize's callback is often where a transaction commits, so it keeps the context too
      const origFinalize = stmt.finalize;
      if (typeof origFinalize === 'function') {
        stmt.finalize = function (...a) {
          const store = als.getStore();
          const i = a.findIndex((x) => typeof x === 'function');
          if (store && i >= 0) {
            const cb = a[i];
            a[i] = function (...r) { return als.run(store, () => cb.apply(this, r)); };
          }
          return origFinalize.apply(this, a);
        };
      }
      return stmt;
    };
  }
  db[GUARDED] = true;
  return db;
}

/**
 * Runs fn as one transaction turn on this connection. fn runs after earlier turns have ended.
 * The turn ends at COMMIT/ROLLBACK issued inside fn, or when fn's promise settles.
 * Re-entering from inside a running turn just calls fn (no second turn, so no deadlock).
 */
export function runInTx(db, fn) {
  // COMMIT/ROLLBACK end the turn through the guard, so a transaction always needs one
  guardConnection(db);
  const st = stateOf(db);
  const store = als.getStore();
  if (store && store.st === st && !store.ended) return Promise.resolve().then(fn);

  return new Promise((resolve, reject) => {
    const tok = { st, ended: false, timer: null, grant: null };
    // Runs fn as soon as the turn is ours; synchronously when the connection is free.
    // Ends the turn only after any transaction fn left open is rolled back, then settles the caller.
    // A turn already ended by the watchdog must not roll back a later turn's transaction.
    const settle = (ok, value) => {
      const finish = () => { (ok ? resolve : reject)(value); };
      if (tok.ended) return finish();
      rollbackRaw(db, () => { endTurn(st, tok); finish(); });
    };
    tok.grant = () => {
      let out;
      try {
        out = als.run(tok, fn);
      } catch (err) {
        settle(false, err);
        return;
      }
      if (out && typeof out.then === 'function') {
        out.then((v) => settle(true, v), (e) => settle(false, e));
      } else {
        resolve(out);
      }
    };
    st.waitingTx.push(tok);
    pump(st);
  });
}

/** Same as runInTx; kept for the route helpers that already use this name. */
export const withTxLock = runInTx;

/**
 * For callback-style blocks: db.serialize(() => { BEGIN ... COMMIT }) becomes
 * txSerialize(db, () => { BEGIN ... COMMIT }). The turn ends when COMMIT/ROLLBACK runs.
 */
export function txSerialize(db, fn, onError) {
  // A failure must reach the caller (so a request gets an answer), never an unhandled rejection
  return runInTx(db, () => { db.serialize(fn); }).catch((e) => {
    if (onError) return onError(e);
    console.error('[DB TX] transaction failed:', e && e.message);
  });
}

/**
 * One header write, then one row per entry of `rows`, all in one transaction turn.
 * Each row waits for the previous one, so a failing row rolls back the header and every row.
 * Resolves with the number of rows written; rejects with the first error (the sqlite error code is kept).
 */
export function writeRowsAllOrNothing(db, header, insertSql, rows) {
  return new Promise((resolve, reject) => {
    txSerialize(db, () => {
      const rollback = (err) => db.run('ROLLBACK', () => reject(err));
      db.run('BEGIN TRANSACTION');
      db.run(header.sql, header.params, (hErr) => {
        if (hErr) return rollback(hErr);
        const stmt = db.prepare(insertSql);
        let i = 0;
        const step = (rErr) => {
          if (rErr) {
            stmt.finalize();
            return rollback(rErr);
          }
          if (i >= rows.length) {
            stmt.finalize();
            return db.run('COMMIT', (cErr) => (cErr ? rollback(cErr) : resolve(rows.length)));
          }
          stmt.run(rows[i++], step);
        };
        step(null);
      });
    }, reject);
  });
}
