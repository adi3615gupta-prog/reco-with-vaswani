import fs from 'fs';
import path from 'path';

/**
 * Tally snapshots: saves fetched voucher Excel files into the reco history folder.
 * Layout: <reco history root>/<Company name>/<YYYY-MM-DD_HH-mm>/<Type>.xlsx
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

/** Reco history root: the Settings value if set, otherwise <userData>/reco_history. */
export function resolveRecoHistoryRoot(db, defaultUserDataPath) {
  const fallback = path.resolve(defaultUserDataPath, 'reco_history');
  return new Promise((resolve) => {
    db.get("SELECT value FROM app_config WHERE key = 'reco_history_path'", [], (err, row) => {
      const raw = !err && row && row.value ? String(row.value).trim().replace(/^["']|["']$/g, '') : '';
      resolve(raw ? path.resolve(raw) : fallback);
    });
  });
}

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
