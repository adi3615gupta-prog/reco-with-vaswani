/**
 * Website TDS Reco (Phase 45): runs the desktop's own tds_routes.js in the browser over sql.js,
 * so website and desktop share one TDS logic. The database is "FinPulse Data/tds.sqlite"
 * in the user's data folder; it is written back after every change.
 */
import setupTdsRoutes from '../../../tds_routes.js';
import { SqliteAdapter, createRecordingApp, matchRoute, callHandler, loadSqlJs } from './sqliteRoutes';
import { ensureFolder, getFolderName, readBytes, restoreFolder, writeFile } from '@/lib/webFolderStore';

const DB_FILE = 'FinPulse Data/tds.sqlite';

let ready: Promise<{ adapter: SqliteAdapter; routes: ReturnType<typeof createRecordingApp>['routes'] }> | null = null;
let loadedFromFolder = false;

async function init() {
  const SQL = await loadSqlJs();
  await restoreFolder();
  const bytes = getFolderName() ? await readBytes(DB_FILE) : null;
  loadedFromFolder = Boolean(getFolderName());
  const adapter = new SqliteAdapter(bytes ? new SQL.Database(bytes) : new SQL.Database());
  // TDS local snapshots look up their folder here; on the website they stay inside tds.sqlite.
  adapter.raw.run('CREATE TABLE IF NOT EXISTS app_config (key TEXT PRIMARY KEY, value TEXT)');
  adapter.raw.run("INSERT OR IGNORE INTO app_config (key, value) VALUES ('reco_history_path', 'FinPulse Data/reco_history')");
  const { app, routes } = createRecordingApp();
  setupTdsRoutes(app as any, adapter as any);
  await new Promise((r) => setTimeout(r, 0)); // let table creation and rule seeding callbacks finish
  return { adapter, routes };
}

/** Answer a /api/tds/* call, or null if tds_routes.js has no such route. */
export async function handleTdsApi(method: string, url: URL, body: any): Promise<[number, any] | null> {
  if (!url.pathname.startsWith('/api/tds/')) return null;
  // A change must land on the folder's saved database, never replace it: get the folder first
  // (asking on this click if needed), then (re)open the database from it.
  if (method !== 'GET') await ensureFolder();
  ready ??= init();
  let state = await ready;
  if (!loadedFromFolder && getFolderName()) { ready = init(); state = await ready; }
  const hit = matchRoute(state.routes, method, url.pathname);
  if (!hit) return null;
  const out = await callHandler(hit.handler, { params: hit.params, query: Object.fromEntries(url.searchParams), body });
  if (method !== 'GET') {
    await new Promise((r) => setTimeout(r, 0)); // writes queued after res.json
    await writeFile(DB_FILE, state.adapter.raw.export());
    loadedFromFolder = true;
  }
  return out;
}
