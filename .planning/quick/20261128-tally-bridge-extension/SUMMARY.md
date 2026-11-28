---
status: complete
date: 2026-11-28
type: feature (prototype)
---
# FinPulse Tally Bridge (Chrome extension) for the website

## What
- `finpulse-web/tally-bridge-extension/` (MV3): content.js runs only on finpulse.co.in (+ localhost:4173/8080 for testing), relays window.postMessage requests to background.js, which POSTs the XML to http://localhost:<port> (1024-65535) and returns the text. Rejects messages from other extensions.
- `src/lib/tallyApi.ts`: in the web build `sendTallyRequest` goes through the extension (`sendViaTallyBridge`); `tallyOfflineHint` tells web users to install the extension.
- `src/lib/webBuild.ts`: `tally-direct` and `ledger-import` now open on the website (neither calls the server).

## Verified
- background.js run in Node with a fake chrome API against the real TallyPrime on 9000: company list returned; bad port and foreign sender rejected.
- Web build in browser, with a test relay using the same message contract as content.js: Tally Direct Import "Connect" showed Connected and the real company name. No console errors.

## Not verified
- The extension itself was not loaded in Chrome (built-in browser cannot load unpacked extensions).
- Long voucher fetches through the MV3 service worker (may be cut off after ~5 min).

## Still desktop-only
- Tally XML Suite (2B direct entry and bank statement tabs call the server), GST portal autopilot, saved client data.

## Follow-up (2026-11-28)
Also opened on web: tally-xml (Tally Entries Maker, only Universal Vouchers tile; 2B entry and bank import hidden) and tally (Daybook/TB converter, usage counter skipped on web). Checked in browser on a local web build.
