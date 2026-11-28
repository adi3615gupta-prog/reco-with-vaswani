// @vitest-environment node
/** TDS local snapshots on the website: tds_routes.js with the browser stand-ins for fs/os/path. */
import { describe, it, expect, vi } from 'vitest';
import nodePath from 'path';
import initSqlJs from 'sql.js';

vi.mock('fs', async () => ({ default: (await import('@/lib/webApi/nodeShims')).default }));
vi.mock('os', async () => ({ default: (await import('@/lib/webApi/nodeShims')).default }));
vi.mock('path', async () => ({ default: (await import('@/lib/webApi/nodeShims')).default }));
vi.mock('sql.js/dist/sql-wasm.wasm?url', () => ({ default: '' }));

import setupTdsRoutes from '../../tds_routes.js';
import { SqliteAdapter, createRecordingApp, matchRoute, callHandler } from '@/lib/webApi/sqliteRoutes';

describe('TDS local snapshots on the website', () => {
  it('saves, lists, opens and deletes a snapshot inside the database', async () => {
    const SQL = await initSqlJs({ locateFile: () => nodePath.resolve(__dirname, '../../node_modules/sql.js/dist/sql-wasm.wasm') });
    const adapter = new SqliteAdapter(new SQL.Database());
    adapter.raw.run('CREATE TABLE IF NOT EXISTS app_config (key TEXT PRIMARY KEY, value TEXT)');
    adapter.raw.run("INSERT OR IGNORE INTO app_config (key, value) VALUES ('reco_history_path', 'FinPulse Data/reco_history')");
    const { app, routes } = createRecordingApp();
    setupTdsRoutes(app as any, adapter as any);
    await new Promise((r) => setTimeout(r, 50));

    const call = async (method: string, p: string, body: any = {}) => {
      const hit = matchRoute(routes, method, p)!;
      return callHandler(hit.handler, { params: hit.params, query: {}, body });
    };

    const [s1, saved] = await call('POST', '/api/tds/local-snapshots/save', {
      payload: { id: 'snap_1', companyName: 'ABC Traders', financialYear: '2025-26', moduleType: 'tds-reco', results: [1, 2] },
    });
    expect(s1).toBe(200);
    expect(saved).toMatchObject({ id: 'snap_1', companyName: 'ABC Traders', machineName: 'Website' });

    const [, list] = await call('GET', '/api/tds/local-snapshots');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'snap_1', moduleType: 'tds-reco', moduleName: 'TDS Audit & Reco' });

    expect((await call('GET', '/api/tds/local-snapshots/snap_1'))[1]).toMatchObject({ results: [1, 2] });
    expect((await call('DELETE', '/api/tds/local-snapshots/snap_1'))[1]).toEqual({ success: true });
    expect((await call('GET', '/api/tds/local-snapshots/snap_1'))[0]).toBe(404);
  });
});
