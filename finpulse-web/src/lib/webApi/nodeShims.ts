/**
 * Aliased in vite.config.ts for `fs`, `os`, `path` and `crypto`: stand-ins for the node modules that
 * desktop route files (tds_routes.js) import when they run in the browser.
 * Only TDS local snapshots touch them; on the website a snapshot lives in tds.sqlite (data folder),
 * so the extra JSON copy the desktop writes to disk is skipped.
 */
const joinPath = (...parts: string[]) => parts.filter(Boolean).join('/').replace(/\/+/g, '/');

const shim = {
  // path
  resolve: joinPath,
  join: joinPath,
  // fs: no disk on the website; reads report "not there"
  existsSync: () => true,
  mkdirSync: () => undefined,
  writeFileSync: () => undefined,
  unlinkSync: () => undefined,
  readFileSync: () => { throw new Error('No local disk on the website'); },
  // os
  hostname: () => 'Website',
  tmpdir: () => '/tmp',
};

export const randomUUID = () => globalThis.crypto.randomUUID();
export default shim;
