---
status: complete
date: 2026-11-29
type: quick (website gaps)
---
# Website gaps: TDS snapshots, CMA Report, non-Chrome storage, extension packaging, landing text

## Done
- **TDS local snapshots:** `nodeShims.ts` now gives working no-disk `fs`/`path`/`os` stand-ins and `tds.ts` seeds `app_config.reco_history_path`, so the unchanged `tds_routes.js` snapshot routes save/list/open/delete inside `tds.sqlite`. Test: `src/test/webTdsSnapshots.test.ts`.
- **CMA Report on the website:** `src/lib/webApi/cma.ts` runs the desktop `scripts/cma/cma_generator.py` in the browser with Pyodide 0.28.3 (jsDelivr) + openpyxl (micropip, PyPI). `POST /api/cma/generate` answered in the browser (handlers may now return a `Response`). CMA page Tally fetch goes through the extension on the web. Route `cma` opened.
- **Firefox/Safari:** no folder picker → data saved in the browser's private storage (OPFS) automatically; header shows "Browser storage".
- **Extension packaging:** icons (16/48/128), content script limited to finpulse.co.in, `public/finpulse-tally-bridge.zip` (built by `scripts/zip_tally_bridge.py`), `tally-bridge-extension/STORE_LISTING.md`, `public/privacy.html` (+ sitemap).
- **Landing page:** lists the 8 module groups that run on the web, Tally Bridge download + install steps, data folder note, desktop-only list, privacy link.

## Verified
- CMA in browser with the script's DEFAULT_PAYLOAD: valid .xlsx, 9 sheets + 2 charts, same structure as the desktop Python output.
- Landing page screenshots; zip and privacy page served.
- 12 web tests pass; desktop + web builds pass; full Vitest: same 10 pre-existing failing files.

## Not done (needs the user)
- Publish to Chrome Web Store (Google developer account, USD 5 fee, review) — steps in STORE_LISTING.md.
- Real Windows folder dialog test (automation cannot click the OS dialog).
- CMA Report first run needs internet (Pyodide ~10 MB from jsDelivr, openpyxl from PyPI).
- Firefox/Safari fallback not opened in those browsers.
