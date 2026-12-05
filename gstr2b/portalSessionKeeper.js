// Keeps one logged-in GST portal browser per GSTIN alive between autopilot runs.
// Never navigates the portal; it only stores and closes browser handles.

export const IDLE_MS = 5 * 60 * 1000;

const kept = new Map(); // gstin -> { session, timer }

const closeBrowser = async (session) => {
  try { await session?.browser?.close?.(); } catch { /* ignore */ }
};

export async function closeSession(gstin) {
  const entry = kept.get(gstin);
  if (!entry) return;
  kept.delete(gstin);
  clearTimeout(entry.timer);
  await closeBrowser(entry.session);
}

export async function keepSession(gstin, session) {
  await closeSession(gstin);
  const timer = setTimeout(() => { closeSession(gstin); }, IDLE_MS);
  timer.unref?.();
  kept.set(gstin, { session, timer });
}

export function takeSession(gstin) {
  const entry = kept.get(gstin);
  if (!entry) return null;
  kept.delete(gstin);
  clearTimeout(entry.timer);
  return entry.session;
}

export async function releaseSession(gstin, session, { keep }) {
  if (keep) await keepSession(gstin, session);
  else await closeBrowser(session);
}

export function isPortalLoggedIn({ url, hasLogout }) {
  return !url.includes('/login') && !!hasLogout;
}
