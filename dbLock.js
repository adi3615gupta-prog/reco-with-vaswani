// Single-writer guard for the database folder. SQLite must not be opened by two
// servers at once (WAL does not work over a network share), so the server writes
// <dbdir>/server.lock with its host, pid and a heartbeat before it opens the database.
import fs from 'fs';
import os from 'os';
import path from 'path';

export const LOCK_FILE_NAME = 'server.lock';
export const HEARTBEAT_MS = 30_000;
export const STALE_MS = 120_000;

function readLock(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeLock(file, host, pid, heartbeat) {
  fs.writeFileSync(file, JSON.stringify({ host, pid, heartbeat }), 'utf8');
}

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

/** Blocks this thread for ms (startup only). */
function sleepSync(ms) {
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * True when the other PC's lock changed during the wait, i.e. that server is still alive.
 * The wait is measured on this PC only, so clock differences between PCs do not matter.
 */
function heartbeatMoved(lockFile, before, waitMs, sleep) {
  sleep(waitMs);
  const after = readLock(lockFile);
  if (!after) return false;
  return after.host !== before.host || after.pid !== before.pid || Number(after.heartbeat) !== Number(before.heartbeat);
}

/**
 * Takes the lock for dbPath's folder or throws if another live server holds it.
 * Same host: refused while its pid is alive.
 * Another host: a heartbeat that looks fresh on this PC's clock is refused at once. Otherwise
 * (stale or far in the future, which happens when clocks differ) the lock must keep changing
 * during a local wait of confirmMs; if it does, the other server is alive and we refuse.
 */
export function acquireDbLock(dbPath, {
  host = os.hostname(),
  pid = process.pid,
  now = Date.now(),
  file,
  confirmMs = HEARTBEAT_MS * 2,
  sleep = sleepSync,
} = {}) {
  const lockFile = file || path.join(path.dirname(dbPath), LOCK_FILE_NAME);
  const current = readLock(lockFile);
  if (current && !(current.host === host && current.pid === pid)) {
    if (current.host !== host) {
      const looksFresh = Math.abs(now - Number(current.heartbeat || 0)) < STALE_MS;
      if (looksFresh || heartbeatMoved(lockFile, current, confirmMs, sleep)) {
        throw new Error(`Database is in use by another PC (${current.host}). Close the app there first.`);
      }
    } else if (pidAlive(current.pid)) {
      throw new Error(`Another server (pid ${current.pid}) is already using this database.`);
    }
  }

  fs.mkdirSync(path.dirname(lockFile), { recursive: true });
  writeLock(lockFile, host, pid, now);

  const timer = setInterval(() => {
    try { writeLock(lockFile, host, pid, Date.now()); } catch {}
  }, HEARTBEAT_MS);
  timer.unref();

  const release = () => {
    clearInterval(timer);
    const cur = readLock(lockFile);
    if (cur && cur.host === host && cur.pid === pid) {
      try { fs.unlinkSync(lockFile); } catch {}
    }
  };
  process.once('exit', release);
  return { lockFile, release };
}
