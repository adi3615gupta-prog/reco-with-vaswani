// Forwards XML to TallyPrime on this computer only. Accepts messages from our own content script only.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !sender.tab) return false;
  const port = Number(msg.port) || 9000;
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || typeof msg.xml !== 'string') {
    sendResponse({ ok: false, error: 'Invalid Tally request' });
    return false;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(Number(msg.timeoutMs) || 15000, 300000));
  fetch(`http://localhost:${port}`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/xml; charset=utf-8' },
    body: msg.xml,
    signal: controller.signal,
  })
    .then(async (r) => sendResponse(r.ok ? { ok: true, text: await r.text() } : { ok: false, error: `Tally HTTP ${r.status}` }))
    .catch((e) => sendResponse({ ok: false, error: e.name === 'AbortError' ? 'timeout' : String(e.message || e) }))
    .finally(() => clearTimeout(timer));
  return true; // keep the channel open for the async reply
});
