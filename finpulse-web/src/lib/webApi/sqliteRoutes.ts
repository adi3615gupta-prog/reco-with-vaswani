/**
 * Website only: run a desktop Express route file (e.g. tds_routes.js) unchanged in the browser.
 * - sql.js (SQLite compiled to WebAssembly) stands in for node `sqlite3`, through a small
 *   adapter with the same callback API (run/get/all/prepare/serialize).
 * - A tiny fake `app` records the routes; requests are answered with the same JSON the server sends.
 * - The SQLite file lives in the user's data folder, so desktop and website use one format.
 */
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';

type Cb = ((this: { changes: number; lastID: number }, err: Error | null, ...rest: any[]) => void) | undefined;

const toSql = (v: any): SqlValue => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

/** Split sqlite3-style arguments: (sql, [params] | ...params, callback?). */
function splitArgs(args: any[]): { params: SqlValue[]; cb: Cb } {
  const cb = typeof args[args.length - 1] === 'function' ? args.pop() : undefined;
  const params = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  return { params: params.map(toSql), cb };
}

/** node `sqlite3.Database` look-alike over sql.js. SQL runs at call time, in call order; callbacks run after. */
export class SqliteAdapter {
  constructor(public raw: Database) {}

  private later(cb: Cb, ctx: { changes: number; lastID: number }, err: Error | null, ...rest: any[]) {
    if (cb) queueMicrotask(() => cb.call(ctx, err, ...rest));
  }

  private rows(sql: string, params: SqlValue[], max = Infinity) {
    const stmt = this.raw.prepare(sql);
    try {
      stmt.bind(params);
      const out: any[] = [];
      while (out.length < max && stmt.step()) out.push(stmt.getAsObject());
      return out;
    } finally {
      stmt.free();
    }
  }

  serialize(fn?: () => void) { fn?.(); }

  run(sql: string, ...args: any[]) {
    const { params, cb } = splitArgs(args);
    const ctx = { changes: 0, lastID: 0 };
    try {
      this.raw.run(sql, params);
      ctx.changes = this.raw.getRowsModified();
      ctx.lastID = Number(this.raw.exec('SELECT last_insert_rowid()')[0]?.values[0][0] ?? 0);
      this.later(cb, ctx, null);
    } catch (e: any) {
      // Same as sqlite3: errors go to the callback; with no callback they are logged.
      if (cb) this.later(cb, ctx, e);
      else console.warn('[web sqlite]', e?.message, sql.slice(0, 80));
    }
    return this;
  }

  get(sql: string, ...args: any[]) {
    const { params, cb } = splitArgs(args);
    try { this.later(cb, { changes: 0, lastID: 0 }, null, this.rows(sql, params, 1)[0]); }
    catch (e: any) { this.later(cb, { changes: 0, lastID: 0 }, e); }
    return this;
  }

  all(sql: string, ...args: any[]) {
    const { params, cb } = splitArgs(args);
    try { this.later(cb, { changes: 0, lastID: 0 }, null, this.rows(sql, params)); }
    catch (e: any) { this.later(cb, { changes: 0, lastID: 0 }, e); }
    return this;
  }

  prepare(sql: string) {
    return {
      run: (...args: any[]) => { this.run(sql, ...args); },
      finalize: (cb?: (err: Error | null) => void) => { if (cb) queueMicrotask(() => cb(null)); },
    };
  }
}

type ExpressHandler = (req: any, res: any, next?: () => void) => any;
type Recorded = { method: string; parts: string[]; handler: ExpressHandler };

/** Records `app.get/post/put/delete(path, ...handlers)`; middleware (`app.use`) is skipped (the website has no login). */
export function createRecordingApp() {
  const routes: Recorded[] = [];
  const add = (method: string) => (path: string | string[], ...handlers: ExpressHandler[]) => {
    for (const p of Array.isArray(path) ? path : [path]) {
      routes.push({ method, parts: p.split('/'), handler: handlers[handlers.length - 1] });
    }
  };
  const app = { get: add('GET'), post: add('POST'), put: add('PUT'), delete: add('DELETE'), patch: add('PATCH'), use: () => undefined };
  return { app, routes };
}

export function matchRoute(routes: Recorded[], method: string, pathname: string) {
  const parts = pathname.split('/');
  for (const r of routes) {
    if (r.method !== method || r.parts.length !== parts.length) continue;
    const params: Record<string, string> = {};
    const ok = r.parts.every((p, i) => (p.startsWith(':') ? ((params[p.slice(1)] = decodeURIComponent(parts[i])), true) : p === parts[i]));
    if (ok) return { handler: r.handler, params };
  }
  return null;
}

/** Call an Express handler and wait for its res.json / res.status(...).json. */
export function callHandler(handler: ExpressHandler, req: { params: any; query: any; body: any }): Promise<[number, any]> {
  return new Promise((resolve, reject) => {
    let status = 200;
    const res = {
      status(code: number) { status = code; return res; },
      json(body: any) { resolve([status, body]); return res; },
      send(body: any) { resolve([status, body]); return res; },
    };
    try {
      const out = handler({ ...req, headers: {}, user: null }, res, () => undefined);
      if (out && typeof out.catch === 'function') out.catch(reject);
    } catch (e) {
      reject(e);
    }
  });
}

let sqlPromise: ReturnType<typeof initSqlJs> | null = null;
export const loadSqlJs = () => (sqlPromise ??= initSqlJs({ locateFile: () => wasmUrl }));

export type { Database };
