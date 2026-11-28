// Runs only on FinPulse pages (see manifest "matches"). Relays the page's Tally requests to background.js.
document.documentElement.dataset.finpulseTallyBridge = '1';

window.addEventListener('message', (event) => {
  if (event.source !== window || event.origin !== location.origin) return;
  const msg = event.data;
  if (!msg || msg.type !== 'FINPULSE_TALLY_REQUEST') return;
  chrome.runtime.sendMessage({ xml: msg.xml, port: msg.port, timeoutMs: msg.timeoutMs }, (res) => {
    const reply = chrome.runtime.lastError
      ? { ok: false, error: chrome.runtime.lastError.message }
      : res;
    window.postMessage({ type: 'FINPULSE_TALLY_RESPONSE', id: msg.id, ...reply }, location.origin);
  });
});
