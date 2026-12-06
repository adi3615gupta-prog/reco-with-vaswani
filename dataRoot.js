// One data folder for the whole app. Layout under the root:
//   <root>/database/network_data.db   SQLite database
//   <root>/gst_returns_data/          GST returns (module)
//   <root>/reco_history/              reco snapshots (module)
//   <root>/monthly_audits/            monthly audit working papers (module)
//   <root>/central_clients_vault.json client credential vault
// The root comes from the DATA_ROOT env var (set by Electron) or from bootstrap.json in USER_DATA_PATH.
// Without a root the old per-PC location is kept (dev runs).
import fs from 'fs';
import path from 'path';

const HOME = process.env.USER_DATA_PATH || '.';

function readBootstrapRoot() {
  try {
    const file = path.join(HOME, 'bootstrap.json');
    if (!fs.existsSync(file)) return null;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return typeof data?.dataRoot === 'string' && data.dataRoot.trim() ? path.resolve(data.dataRoot.trim()) : null;
  } catch {
    return null;
  }
}

export const DATA_ROOT = process.env.DATA_ROOT ? path.resolve(process.env.DATA_ROOT) : readBootstrapRoot();

/** Base folder for module data: the root, or the old per-PC folder when no root is set. */
export const DATA_BASE = DATA_ROOT || HOME;

/** SQLite file: <root>/database/network_data.db, or the old location when no root is set. */
export const DB_PATH = DATA_ROOT
  ? path.join(DATA_ROOT, 'database', 'network_data.db')
  : path.join(HOME, 'network_data.db');

/** Module folder under the base, created if missing. */
export function ensureModuleDir(name, base = DATA_BASE) {
  const dir = path.resolve(base, name);
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {}
  return dir;
}
