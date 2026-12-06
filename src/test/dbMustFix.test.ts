import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
// @ts-expect-error plain JS module at repo root
import { acquireDbLock, STALE_MS } from '../../dbLock.js';
// @ts-expect-error plain JS module at repo root
import { withTxLock } from '../../dbTxQueue.js';

const tmpDirs: string[] = [];
function tmpDir(prefix: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('transaction turns on the shared connection', () => {
  it('runs a second transaction only after the first one has finished', async () => {
    const db = {};
    const log: string[] = [];
    const first = withTxLock(db, async () => {
      log.push('first-start');
      await new Promise((r) => setTimeout(r, 30));
      log.push('first-end');
    });
    const second = withTxLock(db, async () => {
      log.push('second-start');
      log.push('second-end');
    });
    await Promise.all([first, second]);
    expect(log).toEqual(['first-start', 'first-end', 'second-start', 'second-end']);
  });

  it('releases the turn even when the work throws', async () => {
    const db = {};
    await expect(withTxLock(db, async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await expect(withTxLock(db, async () => 'next')).resolves.toBe('next');
  });

  it('keeps separate connections independent', async () => {
    const order: string[] = [];
    await Promise.all([
      withTxLock({}, async () => { order.push('a1'); await new Promise((r) => setTimeout(r, 20)); order.push('a2'); }),
      withTxLock({}, async () => { order.push('b'); }),
    ]);
    expect(order).toEqual(['a1', 'b', 'a2']);
  });
});

describe('database folder lock', () => {
  it('refuses while another PC holds a fresh lock', () => {
    const dir = tmpDir('dblock-');
    const dbPath = path.join(dir, 'network_data.db');
    const now = Date.now();
    acquireDbLock(dbPath, { host: 'PC-A', pid: process.ppid, now });
    expect(() => acquireDbLock(dbPath, { host: 'PC-B', pid: 4242, now: now + 1000 })).toThrow(/another PC \(PC-A\)/);
  });

  it('takes over a lock from another PC once its heartbeat is stale and stops moving', () => {
    const dir = tmpDir('dblock-');
    const dbPath = path.join(dir, 'network_data.db');
    const now = Date.now();
    acquireDbLock(dbPath, { host: 'PC-A', pid: process.ppid, now });
    const taken = acquireDbLock(dbPath, { host: 'PC-B', pid: 4242, now: now + STALE_MS + 1, sleep: () => {} });
    const lock = JSON.parse(fs.readFileSync(taken.lockFile, 'utf8'));
    expect(lock.host).toBe('PC-B');
    expect(lock.pid).toBe(4242);
  });

  it('a lock that looks stale only because clocks differ is refused while its heartbeat keeps moving', () => {
    const dir = tmpDir('dblock-');
    const dbPath = path.join(dir, 'network_data.db');
    const lockFile = path.join(dir, 'server.lock');
    const now = Date.now();
    // PC-A is alive; its clock is far ahead of ours, so its heartbeat looks stale here
    fs.writeFileSync(lockFile, JSON.stringify({ host: 'PC-A', pid: 1111, heartbeat: now + 10 * STALE_MS }));
    const sleep = () => {
      fs.writeFileSync(lockFile, JSON.stringify({ host: 'PC-A', pid: 1111, heartbeat: now + 10 * STALE_MS + 30_000 }));
    };
    expect(() => acquireDbLock(dbPath, { host: 'PC-B', pid: 4242, now, sleep })).toThrow(/another PC \(PC-A\)/);
  });

  it('refuses a second live server on the same PC', () => {
    const dir = tmpDir('dblock-');
    const dbPath = path.join(dir, 'network_data.db');
    acquireDbLock(dbPath, { host: 'PC-A', pid: process.ppid });
    expect(() => acquireDbLock(dbPath, { host: 'PC-A', pid: process.pid })).toThrow(/already using this database/);
  });

  it('takes over when the same PC shows a dead pid', () => {
    const dir = tmpDir('dblock-');
    const dbPath = path.join(dir, 'network_data.db');
    fs.writeFileSync(path.join(dir, 'server.lock'), JSON.stringify({ host: 'PC-A', pid: 999999, heartbeat: Date.now() }));
    expect(() => acquireDbLock(dbPath, { host: 'PC-A', pid: process.pid })).not.toThrow();
  });
});

describe('vault key follows the data root', () => {
  it('uses the per-PC key and never writes it into the shared data root', async () => {
    const root = tmpDir('root-');
    const userData = tmpDir('userdata-');
    const perPcKey = Buffer.alloc(32, 7);
    fs.writeFileSync(path.join(userData, '.vault_key'), perPcKey);

    vi.stubEnv('DATA_ROOT', root);
    vi.stubEnv('USER_DATA_PATH', userData);
    vi.stubEnv('VAULT_MASTER_KEY', '');
    vi.stubEnv('OFFICE_VAULT_SECRET', '');
    vi.resetModules();

    const vault = await import('../../cryptoVault.js');
    const key = vault.getMasterKey();

    expect(key.equals(perPcKey)).toBe(true);
    expect(fs.existsSync(path.join(root, 'database', '.vault_key'))).toBe(false);
  });

  it('VAULT_MASTER_KEY (hex) overrides the per-PC key file', async () => {
    const userData = tmpDir('userdata-');
    fs.writeFileSync(path.join(userData, '.vault_key'), Buffer.alloc(32, 7));
    const shared = Buffer.alloc(32, 9);

    vi.stubEnv('DATA_ROOT', '');
    vi.stubEnv('USER_DATA_PATH', userData);
    vi.stubEnv('VAULT_MASTER_KEY', shared.toString('hex'));
    vi.stubEnv('OFFICE_VAULT_SECRET', '');
    vi.resetModules();

    const vault = await import('../../cryptoVault.js');
    expect(vault.getMasterKey().equals(shared)).toBe(true);
  });

  it('the per-PC key file lives under USER_DATA_PATH when no data root is set', async () => {
    const userData = tmpDir('userdata-');
    vi.stubEnv('DATA_ROOT', '');
    vi.stubEnv('USER_DATA_PATH', userData);
    vi.stubEnv('VAULT_MASTER_KEY', '');
    vi.stubEnv('OFFICE_VAULT_SECRET', '');
    vi.resetModules();

    const vault = await import('../../cryptoVault.js');
    expect(vault.getLegacyKeyFilePath()).toBe(path.join(userData, '.vault_key'));
  });
});
