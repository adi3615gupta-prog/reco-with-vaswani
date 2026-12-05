import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as keeper from '../../gstr2b/portalSessionKeeper.js';

const fakeSession = () => ({ browser: { close: vi.fn().mockResolvedValue(undefined) }, context: {}, page: {} });

describe('portalSessionKeeper', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); });

  it('takeSession returns the kept session once, then null', async () => {
    const s = fakeSession();
    await keeper.keepSession('27AAAAA0000A1Z5', s);
    expect(keeper.takeSession('27AAAAA0000A1Z5')).toBe(s);
    expect(keeper.takeSession('27AAAAA0000A1Z5')).toBeNull();
  });

  it('takeSession for another GSTIN returns null and does not close the kept browser', async () => {
    const s = fakeSession();
    await keeper.keepSession('27AAAAA0000A1Z5', s);
    expect(keeper.takeSession('29BBBBB1111B1Z6')).toBeNull();
    expect(s.browser.close).not.toHaveBeenCalled();
    await keeper.closeSession('27AAAAA0000A1Z5');
  });

  it('closes the kept browser after IDLE_MS', async () => {
    const s = fakeSession();
    await keeper.keepSession('27AAAAA0000A1Z5', s);
    await vi.advanceTimersByTimeAsync(keeper.IDLE_MS);
    expect(s.browser.close).toHaveBeenCalledTimes(1);
    expect(keeper.takeSession('27AAAAA0000A1Z5')).toBeNull();
  });

  it('keepSession for same GSTIN closes the previous browser first', async () => {
    const a = fakeSession();
    const b = fakeSession();
    await keeper.keepSession('27AAAAA0000A1Z5', a);
    await keeper.keepSession('27AAAAA0000A1Z5', b);
    expect(a.browser.close).toHaveBeenCalledTimes(1);
    expect(b.browser.close).not.toHaveBeenCalled();
    await keeper.closeSession('27AAAAA0000A1Z5');
  });

  it('releaseSession with keep:false closes the browser and keeps nothing', async () => {
    const s = fakeSession();
    await keeper.releaseSession('27AAAAA0000A1Z5', s, { keep: false });
    expect(s.browser.close).toHaveBeenCalledTimes(1);
    expect(keeper.takeSession('27AAAAA0000A1Z5')).toBeNull();
  });

  it('isPortalLoggedIn is false on /login and true only with logout marker off /login', () => {
    expect(keeper.isPortalLoggedIn({ url: 'https://services.gst.gov.in/services/login', hasLogout: true })).toBe(false);
    expect(keeper.isPortalLoggedIn({ url: 'https://return.gst.gov.in/returns/auth/dashboard', hasLogout: false })).toBe(false);
    expect(keeper.isPortalLoggedIn({ url: 'https://return.gst.gov.in/returns/auth/dashboard', hasLogout: true })).toBe(true);
  });
});
