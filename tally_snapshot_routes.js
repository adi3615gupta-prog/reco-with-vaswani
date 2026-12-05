import fs from 'fs';
import path from 'path';

/**
 * Tally snapshots: saves fetched voucher Excel files into the reco history folder.
 * Layout: <reco history folder>/Books Data/<Company name>/<YYYY-MM-DD_HH-mm>/<Type>.xlsx
 * Golden rule: never overwrite or delete. A repeated minute gets a _2, _3 suffix.
 */

const STAMP_RE = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}$/;
const FILE_RE = /^[A-Za-z0-9 _&()-]{1,60}\.xlsx$/;
const MAX_FILES = 12;

/** Makes a company name safe to use as a folder name. */
export function sanitizeCompanyName(name) {
  const clean = String(name ?? '')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  return clean.slice(0, 120);
}

export const isValidStamp = (stamp) => STAMP_RE.test(String(stamp ?? ''));

export const isValidFileName = (name) => FILE_RE.test(String(name ?? '')) && !String(name).includes('..');

/** Returns a folder path that does not exist yet: <stamp>, <stamp>_2, <stamp>_3 ... */
export function uniqueFolder(companyDir, stamp) {
  let candidate = path.join(companyDir, stamp);
  let n = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(companyDir, `${stamp}_${n}`);
    n++;
  }
  return candidate;
}

/** Tally Books data always lives in its own subfolder of the reco history folder. */
export const BOOKS_FOLDER = 'Books Data';

/**
 * Books Data root: <reco history folder>/Books Data.
 * The reco history folder is the Settings value if set, otherwise <userData>/reco_history.
 */
export function resolveRecoHistory(db, defaultUserDataPath) {
  const fallback = path.resolve(defaultUserDataPath, 'reco_history');
  return new Promise((resolve) => {
    db.get("SELECT value FROM app_config WHERE key = 'reco_history_path'", [], (err, row) => {
      const raw = !err && row && row.value ? String(row.value).trim().replace(/^["']|["']$/g, '') : '';
      resolve(raw ? path.resolve(raw) : fallback);
    });
  });
}

export async function resolveRecoHistoryRoot(db, defaultUserDataPath) {
  return path.join(await resolveRecoHistory(db, defaultUserDataPath), BOOKS_FOLDER);
}

/** Reco run data (run JSON + Excel reports) lives in its own folder. */
export const RECO_DATA_FOLDER = 'Reco Data';
export const resolveRecoDataRoot = async (db, defaultUserDataPath) =>
  path.join(await resolveRecoHistory(db, defaultUserDataPath), RECO_DATA_FOLDER);

export function setupTallySnapshotRoutes(app, db, defaultUserDataPath = '.', authenticateToken = null) {
  const guard = authenticateToken ? [authenticateToken] : [];

  app.post('/api/tally-snapshots/save', ...guard, async (req, res) => {
    try {
      const { company, stamp, files } = req.body || {};
      const companyFolderName = sanitizeCompanyName(company);
      if (!companyFolderName) return res.status(400).json({ success: false, error: 'Company name is missing' });
      if (!isValidStamp(stamp)) return res.status(400).json({ success: false, error: 'Invalid date-time stamp' });
      if (!Array.isArray(files) || files.length === 0 || files.length > MAX_FILES) {
        return res.status(400).json({ success: false, error: `Send 1 to ${MAX_FILES} files` });
      }
      for (const f of files) {
        if (!isValidFileName(f?.name) || typeof f?.base64 !== 'string') {
          return res.status(400).json({ success: false, error: `Invalid file: ${f?.name ?? '(no name)'}` });
        }
      }

      const root = await resolveRecoHistoryRoot(db, defaultUserDataPath);
      const companyDir = path.join(root, companyFolderName);
      const folder = uniqueFolder(companyDir, stamp);
      fs.mkdirSync(folder, { recursive: true });

      const written = [];
      for (const f of files) {
        const target = path.join(folder, path.basename(f.name));
        fs.writeFileSync(target, Buffer.from(f.base64, 'base64'), { flag: 'wx' });
        written.push(path.basename(f.name));
      }
      return res.json({ success: true, folder, files: written });
    } catch (err) {
      return res.status(500).json({ success: false, error: err?.message || 'Save failed' });
    }
  });
}

/** Adds the read side: list companies, snapshot folders (newest first) and read a file. */
export function setupTallySnapshotReadRoutes(app, db, defaultUserDataPath = '.', authenticateToken = null) {
  const guard = authenticateToken ? [authenticateToken] : [];
  const fail = (res, code, error) => res.status(code).json({ success: false, error });
  const inside = (root, target) => {
    const rel = path.relative(root, target);
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  };

  app.get('/api/tally-snapshots/companies', ...guard, async (req, res) => {
    try {
      const root = await resolveRecoHistoryRoot(db, defaultUserDataPath);
      if (!fs.existsSync(root)) return res.json({ success: true, root, companies: [] });
      const companies = fs.readdirSync(root, { withFileTypes: true })
        .filter(d => d.isDirectory() && sanitizeCompanyName(d.name) === d.name)
        .map(d => d.name)
        .sort((a, b) => a.localeCompare(b));
      return res.json({ success: true, root, companies });
    } catch (err) {
      return fail(res, 500, err?.message || 'Could not list companies');
    }
  });

  app.get('/api/tally-snapshots/folders', ...guard, async (req, res) => {
    try {
      const company = String(req.query.company ?? '');
      if (sanitizeCompanyName(company) !== company || !company) return fail(res, 400, 'Invalid company');
      const root = await resolveRecoHistoryRoot(db, defaultUserDataPath);
      const companyDir = path.resolve(root, company);
      if (!inside(root, companyDir) || !fs.existsSync(companyDir)) return res.json({ success: true, folders: [] });
      const folders = fs.readdirSync(companyDir, { withFileTypes: true })
        .filter(d => d.isDirectory() && isValidStamp(d.name))
        .map(d => ({
          stamp: d.name,
          files: fs.readdirSync(path.join(companyDir, d.name)).filter(isValidFileName).sort(),
        }))
        .sort((a, b) => (a.stamp < b.stamp ? 1 : a.stamp > b.stamp ? -1 : 0));
      return res.json({ success: true, folders });
    } catch (err) {
      return fail(res, 500, err?.message || 'Could not list folders');
    }
  });

  app.get('/api/tally-snapshots/file', ...guard, async (req, res) => {
    try {
      const company = String(req.query.company ?? '');
      const stamp = String(req.query.stamp ?? '');
      const name = String(req.query.name ?? '');
      if (!company || sanitizeCompanyName(company) !== company) return fail(res, 400, 'Invalid company');
      if (!isValidStamp(stamp)) return fail(res, 400, 'Invalid stamp');
      if (!isValidFileName(name)) return fail(res, 400, 'Invalid file name');
      const root = await resolveRecoHistoryRoot(db, defaultUserDataPath);
      const target = path.resolve(root, company, stamp, name);
      if (!inside(root, target) || !fs.existsSync(target)) return fail(res, 404, 'File not found');
      return res.json({ success: true, name, base64: fs.readFileSync(target).toString('base64') });
    } catch (err) {
      return fail(res, 500, err?.message || 'Could not read file');
    }
  });
}

const RECO_FILE_RE = /^[A-Za-z0-9 _&().-]{1,100}\.(xlsx|json)$/;

/** Saves reco run data: <reco history>/Reco Data/<Client>/<YYYY-MM-DD_HH-mm>/ (JSON + Excel). Never overwrites. */
export function setupRecoDataRoutes(app, db, defaultUserDataPath = '.', authenticateToken = null) {
  const guard = authenticateToken ? [authenticateToken] : [];

  app.post('/api/reco-data/save', ...guard, async (req, res) => {
    try {
      const { company, stamp, files } = req.body || {};
      const clientFolder = sanitizeCompanyName(company);
      if (!clientFolder) return res.status(400).json({ success: false, error: 'Client name is missing' });
      if (!isValidStamp(stamp)) return res.status(400).json({ success: false, error: 'Invalid date-time stamp' });
      if (!Array.isArray(files) || files.length === 0 || files.length > MAX_FILES) {
        return res.status(400).json({ success: false, error: `Send 1 to ${MAX_FILES} files` });
      }
      for (const f of files) {
        const name = String(f?.name ?? '');
        if (!RECO_FILE_RE.test(name) || name.includes('..') || typeof f?.base64 !== 'string') {
          return res.status(400).json({ success: false, error: `Invalid file: ${name || '(no name)'}` });
        }
      }

      const root = await resolveRecoDataRoot(db, defaultUserDataPath);
      const folder = uniqueFolder(path.join(root, clientFolder), stamp);
      fs.mkdirSync(folder, { recursive: true });
      const written = [];
      for (const f of files) {
        const name = path.basename(f.name);
        fs.writeFileSync(path.join(folder, name), Buffer.from(f.base64, 'base64'), { flag: 'wx' });
        written.push(name);
      }
      return res.json({ success: true, folder, files: written });
    } catch (err) {
      return res.status(500).json({ success: false, error: err?.message || 'Save failed' });
    }
  });
}

/**
 * Read side of Reco Data: organisations (folders created when a reco is run) and their saved runs.
 * Layout: <reco history>/Reco Data/<Organisation>/<YYYY-MM-DD_HH-mm>/Reco_Run.json
 */
export function setupRecoDataReadRoutes(app, db, defaultUserDataPath = '.', authenticateToken = null) {
  const guard = authenticateToken ? [authenticateToken] : [];
  const inside = (root, target) => {
    const rel = path.relative(root, target);
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  };

  app.get('/api/reco-data/clients', ...guard, async (req, res) => {
    try {
      const root = await resolveRecoDataRoot(db, defaultUserDataPath);
      if (!fs.existsSync(root)) return res.json({ success: true, clients: [] });
      const clients = fs.readdirSync(root, { withFileTypes: true })
        .filter(d => d.isDirectory())
        .map(d => d.name)
        .sort((a, b) => a.localeCompare(b));
      return res.json({ success: true, clients });
    } catch (err) {
      return res.status(500).json({ success: false, error: err?.message || 'Could not list organisations' });
    }
  });

  app.get('/api/reco-data/runs', ...guard, async (req, res) => {
    try {
      const client = String(req.query.client ?? '');
      if (!client || sanitizeCompanyName(client) !== client) return res.status(400).json({ success: false, error: 'Invalid organisation' });
      const root = await resolveRecoDataRoot(db, defaultUserDataPath);
      const dir = path.resolve(root, client);
      if (!inside(root, dir) || !fs.existsSync(dir)) return res.json({ success: true, runs: [] });
      const runs = fs.readdirSync(dir, { withFileTypes: true })
        .filter(d => d.isDirectory() && isValidStamp(d.name) && fs.existsSync(path.join(dir, d.name, 'Reco_Run.json')))
        .map(d => d.name)
        .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
      return res.json({ success: true, runs });
    } catch (err) {
      return res.status(500).json({ success: false, error: err?.message || 'Could not list runs' });
    }
  });

  app.get('/api/reco-data/run', ...guard, async (req, res) => {
    try {
      const client = String(req.query.client ?? '');
      const stamp = String(req.query.stamp ?? '');
      if (!client || sanitizeCompanyName(client) !== client) return res.status(400).json({ success: false, error: 'Invalid organisation' });
      if (!isValidStamp(stamp)) return res.status(400).json({ success: false, error: 'Invalid run' });
      const root = await resolveRecoDataRoot(db, defaultUserDataPath);
      const target = path.resolve(root, client, stamp, 'Reco_Run.json');
      if (!inside(root, target) || !fs.existsSync(target)) return res.status(404).json({ success: false, error: 'Run not found' });
      return res.json({ success: true, run: JSON.parse(fs.readFileSync(target, 'utf8')) });
    } catch (err) {
      return res.status(500).json({ success: false, error: err?.message || 'Could not read run' });
    }
  });
}
