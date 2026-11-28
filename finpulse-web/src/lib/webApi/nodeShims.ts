/**
 * Aliased in vite.config.ts: stand-ins for the node
 * modules that desktop route files import. Only TDS "local snapshots" use them, which stay desktop-only.
 */
const desktopOnly = () => { throw new Error('Ye feature sirf desktop app mein hai.'); };
const anyFn: any = new Proxy({}, { get: () => desktopOnly });
export const randomUUID = () => globalThis.crypto.randomUUID();
export default anyFn;
