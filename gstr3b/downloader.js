// GSTR-3B portal downloader.
// Uses the browser session opened by "Open portal & download" (login and captcha are done by the user).
// For each selected month it opens the GSTR-3B summary on the portal and records the portal's own
// responses: the summary and the tax-payable data. Nothing is filed or submitted.
// Golden rule: a failed or empty fetch never deletes or overwrites stored data.
import { savePortal3bSummary, logPortalDownload, ensureStorageTables } from '../gstr2b/storage.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

export const FY_MONTHS = ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'January', 'February', 'March'];

// Portal endpoints that carry the GSTR-3B data (same paths the GST portal uses for the 3B page)
const RESPONSE_PATTERNS = [
  { kind: 'SUMMARY', re: /\/returns\/auth\/api\/gstr3b\/summary\?/i },
  { kind: 'TAX_PAYABLE', re: /\/returns\/auth\/api\/gstr3b\/taxpayble\?/i }
];

/** Which GSTR-3B datum a portal response url carries, or null for any other request. */
export function classifyGstr3bResponseUrl(url) {
  const s = String(url || '');
  const hit = RESPONSE_PATTERNS.find(p => p.re.test(s));
  return hit ? hit.kind : null;
}

/** Portal summary payload -> { ok, summary } or { ok: false, error }. */
export function normalizeGstr3bSummary(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'empty portal response' };
  const status = String(raw.status || '').toUpperCase();
  if (status === 'ERROR' || raw.error) {
    const msg = typeof raw.error === 'string' ? raw.error : (raw.error?.message || raw.error?.error_msg || 'portal returned an error');
    return { ok: false, error: msg };
  }
  return { ok: true, summary: raw.data ?? raw };
}

/** "April" + "2026-27" -> "April 2026"; January to March belong to the second calendar year. */
export function monthPeriod(month, financialYear) {
  const idx = FY_MONTHS.findIndex(m => m.toLowerCase() === String(month || '').toLowerCase());
  if (idx < 0) throw new Error(`Unknown month: ${month}`);
  const startYear = parseInt(String(financialYear || '').match(/\d{4}/)?.[0] || '', 10);
  if (!startYear) throw new Error(`Invalid financial year: ${financialYear}`);
  const year = idx <= 8 ? startYear : startYear + 1;
  return `${FY_MONTHS[idx]} ${year}`;
}

/** Validates the requested months and returns them in FY order. */
export function sortFyMonths(months) {
  const list = Array.isArray(months) ? months : [];
  const unique = [...new Set(list.map(m => String(m || '').trim()))];
  const bad = unique.filter(m => !FY_MONTHS.some(x => x.toLowerCase() === m.toLowerCase()));
  if (bad.length) throw new Error(`Unknown month(s): ${bad.join(', ')}`);
  return FY_MONTHS.filter(m => unique.some(u => u.toLowerCase() === m.toLowerCase()));
}

/** Picks the portal tab from the browser: the most recent page on the GST portal domain. */
export function pickPortalPage(browser) {
  const pages = browser?.contexts?.()?.[0]?.pages?.() || [];
  const portal = pages.filter(p => /gst\.gov\.in/i.test(p.url()));
  return portal.length ? portal[portal.length - 1] : null;
}

const RETURNS_TEXT = /return\s*dashboard|file\s*returns/i;

/** Finds a visible "Returns Dashboard" tile or link in any frame of the page. */
async function findReturnsTile(page) {
  const frames = typeof page.frames === 'function' ? page.frames() : [page];
  for (const frame of frames) {
    const cands = frame.locator('a, button, [role="button"], [role="link"]').filter({ hasText: RETURNS_TEXT });
    const n = await cands.count().catch(() => 0);
    for (let i = 0; i < Math.min(n, 10); i++) {
      const c = cands.nth(i);
      if (await c.isVisible({ timeout: 500 }).catch(() => false)) return c;
    }
    const byHref = frame.locator('a[href*="returns/auth/dashboard"], a[href*="return.gst.gov.in"]').first();
    if (await byHref.isVisible({ timeout: 500 }).catch(() => false)) return byHref;
  }
  return null;
}

/** Lists links and buttons that mention returns, for the error message when the tile is not found. */
async function describeReturnsLinks(page) {
  const out = [];
  const frames = typeof page.frames === 'function' ? page.frames() : [page];
  for (const frame of frames) {
    const items = await frame.locator('a, button').evaluateAll(els =>
      els.slice(0, 300).map(e => `${e.tagName}:${(e.innerText || e.value || '').trim().slice(0, 40)}|${e.getAttribute('href') || ''}`)
    ).catch(() => []);
    out.push(...items.filter(s => /return|file|dashboard/i.test(s)));
  }
  return [...new Set(out)].slice(0, 25);
}

/**
 * Moves the portal to the Returns search screen (the screen with FY, quarter and month dropdowns).
 * Uses the on-screen Dashboard and Returns Dashboard tiles or links; never a direct URL.
 * If the Returns Dashboard opens in a new tab, that tab is used. Returns the page to work on.
 */
export async function ensureReturnsSearchScreen(page) {
  let current = page;
  const selectCount = (p) => p.locator('select').count().catch(() => 0);
  for (let step = 1; step <= 25; step++) {
    if (await selectCount(current) >= 2) return current;
    // Still on the GSTR-3B page: use the breadcrumb 'Returns' link, else the on-screen BACK button
    if (/\/returns\/auth\/gstr3b/i.test(current.url())) {
      if (await clickBreadcrumbReturns(current)) {
        await current.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
        await current.waitForTimeout(2000);
        continue;
      }
      const back = current.locator('button:text-is("BACK"), input[value="BACK" i]').first();
      if (await back.count().catch(() => 0)) {
        await back.scrollIntoViewIfNeeded().catch(() => {});
        await back.click({ timeout: 5000 }).catch(() => {});
        await current.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
        await current.waitForTimeout(2000);
        continue;
      }
    }
    // On the Returns Dashboard already: wait for the dropdowns instead of clicking its own link again
    const onReturnsDash = /return\.gst\.gov\.in\/returns\/auth\/dashboard/i.test(current.url());
    if (onReturnsDash) {
      await current.waitForTimeout(2000);
      continue;
    }
    const tile = await findReturnsTile(current);
    if (tile) {
      const ctx = typeof current.context === 'function' ? current.context() : null;
      const before = new Set(ctx ? ctx.pages() : [current]);
      await tile.click({ force: true }).catch(() => {});
      await current.waitForTimeout(2000);
      if (ctx) {
        const fresh = ctx.pages().filter(p => !before.has(p) && /gst\.gov\.in/i.test(p.url()));
        if (fresh.length) current = fresh[fresh.length - 1];
      }
      await current.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
      await current.waitForTimeout(1500);
      continue;
    }
    // Welcome page after login: open the services Dashboard first, where the Returns tile lives
    const onWelcome = /services\.gst\.gov\.in\/services\/auth\//i.test(current.url()) && !/dashboard/i.test(current.url());
    if (onWelcome) {
      const dash = current.locator('a[href*="services/auth/dashboard"], a:text-is("Dashboard"), button:text-is("Dashboard")').first();
      if (await dash.isVisible({ timeout: 1000 }).catch(() => false)) {
        await dash.click({ force: true }).catch(() => {});
        await current.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
        await current.waitForTimeout(1500);
        continue;
      }
    }
    await current.waitForTimeout(1000);
  }
  const count = await selectCount(current);
  if (count < 2) {
    const links = await describeReturnsLinks(current);
    const detail = links.length ? ` Links seen on this page: ${links.join(' ; ')}` : ' No returns links were visible on this page.';
    throw new Error(`Returns search screen not reached (page: ${current.url()}, dropdowns: ${count}).${detail}`);
  }
  return current;
}

async function readSelectOptions(sel) {
  return sel.locator('option').evaluateAll(os => os.map(o => ({ text: (o.textContent || '').trim(), value: o.value })))
    .catch(() => []);
}

/** Sets a dropdown and checks the page took the value; falls back to firing a change event for script-driven selects. */
async function chooseOption(sel, value) {
  await sel.selectOption(value).catch(() => {});
  let now = await sel.evaluate(s => s.value).catch(() => null);
  if (now !== value) {
    await sel.evaluate((s, v) => { s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, value).catch(() => {});
    now = await sel.evaluate(s => s.value).catch(() => null);
  }
  if (now !== value) throw new Error(`Portal dropdown did not accept "${value}" (it shows "${now}")`);
}

/**
 * The <select> whose options match `re`. Hidden selects are accepted when no visible one matches, because
 * some portal dropdowns are drawn by a script and keep a native select underneath. Waits for options to load.
 */
async function pickVisibleSelect(root, re) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const sels = root.locator('select');
    const n = await sels.count().catch(() => 0);
    const found = [];
    for (let i = 0; i < n; i++) {
      const s = sels.nth(i);
      const opts = await readSelectOptions(s);
      if (!opts.some(o => re.test(o.text))) continue;
      const visible = await s.isVisible({ timeout: 300 }).catch(() => false);
      found.push({ sel: s, opts, visible });
    }
    const pick = found.find(f => f.visible) || found[0];
    if (pick) return pick;
    await root.waitForTimeout(1000);
  }
  return null;
}

/** Describes the dropdowns on the page, for the error message when one cannot be found. */
async function describeDropdowns(root) {
  const sels = root.locator('select');
  const n = await sels.count().catch(() => 0);
  const parts = [];
  for (let i = 0; i < Math.min(n, 10); i++) {
    const s = sels.nth(i);
    const visible = await s.isVisible({ timeout: 300 }).catch(() => false);
    const opts = await readSelectOptions(s);
    parts.push(`select#${i} visible=${visible} options=[${opts.slice(0, 4).map(o => o.text).join(' | ')}]`);
  }
  const combos = await root.locator('[role="combobox"], [role="listbox"], mat-select, ng-select').count().catch(() => 0);
  return `${n} <select> element(s): ${parts.join('; ') || 'none'}; custom dropdowns: ${combos}`;
}

/** Clicks one read-only download button on the 3B page and keeps one copy per GSTIN and month in Downloads. */
async function clickPortalDownload(page, nameRe, fileName, label) {
  const btn = page.locator('button, a').filter({ hasText: nameRe }).first();
  if (!(await btn.isVisible({ timeout: 5000 }).catch(() => false))) {
    const texts = await page.locator('button, a').allInnerTexts().catch(() => []);
    const shown = texts.map(t => t.trim()).filter(Boolean).slice(0, 25).join(' | ');
    console.log(`[GSTR-3B] ${label} button not visible on the 3B page. Buttons seen: ${shown}`);
    return;
  }
  await btn.scrollIntoViewIfNeeded().catch(() => {});
  const dir = path.join(os.homedir(), 'Downloads');
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, fileName);
  // Chrome names a second download '(1)', so the earlier copy is moved aside first. It is deleted only
  // after the new file has arrived, and put back if the new download fails.
  const backup = target + '.bak';
  const hadEarlier = fs.existsSync(target);
  if (hadEarlier) {
    if (fs.existsSync(backup)) fs.unlinkSync(backup);
    fs.renameSync(target, backup);
  }
  const dl = await Promise.all([
    page.waitForEvent('download', { timeout: 20000 }).catch(() => null),
    btn.click({ force: true }).catch(() => {})
  ]).then(r => r[0]);
  const failure = dl ? await dl.failure().catch(() => 'unknown') : 'no file event';
  if (!dl || failure) {
    if (hadEarlier && !fs.existsSync(target)) fs.renameSync(backup, target);
    console.log(`[GSTR-3B] ${label} download failed (${failure}); earlier copy kept`);
    return;
  }
  if (hadEarlier && fs.existsSync(backup)) fs.unlinkSync(backup);
  const suggested = dl.suggestedFilename();
  if (!fs.existsSync(target)) {
    try {
      await dl.saveAs(target);
    } catch (e) {
      console.warn(`[GSTR-3B] ${label} save step: ${e.message}`);
    }
  }
  console.log(`[GSTR-3B] ${label} downloaded as "${suggested}"; file at ${target}`);
}

/**
 * Opens the GSTR-3B summary for one month on the portal: FY, quarter and month are selected, SEARCH is
 * clicked and the GSTR-3B card is opened. Returns the page the portal is now on.
 */
export async function navigateToGstr3bSummary(page, { financialYear, month, gstin }) {
  const active = await ensureReturnsSearchScreen(page);

  const fy = await pickVisibleSelect(active, /\d{4}\s*-\s*\d{2}/);
  if (!fy) throw new Error(`Financial year dropdown not found on the portal (page: ${active.url()}). ${await describeDropdowns(active)}`);
  const fyOpt = fy.opts.find(o => o.text.includes(financialYear));
  if (!fyOpt) throw new Error(`Financial year ${financialYear} not in the portal list: ${fy.opts.map(o => o.text).join(', ')}`);
  await chooseOption(fy.sel, fyOpt.value);
  await active.waitForTimeout(1000);

  // Same quarter rule the GSTR-2B autopilot uses: "Quarter N", "qN", or one of the quarter's month names.
  const QUARTER_MONTHS = [['apr', 'may', 'jun'], ['jul', 'aug', 'sep'], ['oct', 'nov', 'dec'], ['jan', 'feb', 'mar']];
  const idx = FY_MONTHS.findIndex(m => m.toLowerCase() === month.toLowerCase());
  const quarter = Math.floor(idx / 3) + 1;
  const q = await pickVisibleSelect(active, /quarter\s*\d/i);
  if (!q) throw new Error(`Quarter dropdown not found on the portal (page: ${active.url()})`);
  const qOpt = q.opts.find(o => {
    const t = o.text.toLowerCase();
    return t.includes(`quarter ${quarter}`) || t.includes(`q${quarter}`) || QUARTER_MONTHS[quarter - 1].some(mn => t.includes(mn));
  });
  if (!qOpt) throw new Error(`Quarter ${quarter} not in the portal quarter list: ${q.opts.map(o => o.text).join(', ')}`);
  await chooseOption(q.sel, qOpt.value);
  // The month list is rebuilt after the quarter changes; give the portal time before reading it
  await active.waitForTimeout(1500);

  const monthRe = /^\s*(april|may|june|july|august|september|october|november|december|january|february|march)\b/i;
  const m = await pickVisibleSelect(active, monthRe);
  if (!m) throw new Error(`Period dropdown not found on the portal (page: ${active.url()})`);
  const monthOpts = m.opts.filter(o => monthRe.test(o.text));
  const byName = monthOpts.find(o => o.text.toLowerCase().startsWith(month.toLowerCase()));
  const pos = QUARTER_MONTHS[quarter - 1].indexOf(month.slice(0, 3).toLowerCase());
  const pick = byName || monthOpts[pos];
  if (!pick) throw new Error(`Month ${month} not in the portal period list: ${monthOpts.map(o => o.text).join(', ')}`);
  await chooseOption(m.sel, pick.value);
  await active.waitForTimeout(500);

  await active.locator('button:has-text("SEARCH"), input[value="SEARCH" i]').first().click({ force: true });
  await active.waitForTimeout(1500);

  // The portal shows the 3B card as 'Monthly Return / GSTR-3B / Status- Filed / VIEW GSTR3B / DOWNLOAD'
  const card = active.locator('button, a').filter({ hasText: /VIEW\s*GSTR-?3B/i }).first();
  if (!(await card.isVisible({ timeout: 8000 }).catch(() => false))) {
    throw new Error(`GSTR-3B 'VIEW GSTR3B' button not found for ${month} (page: ${active.url()}). The month may not have a GSTR-3B card yet.`);
  }
  await card.click({ force: true });
  await active.waitForTimeout(2000);
  // The 3B page opens a 'System generated summary' popup; close it so the page can be used
  const closeBtn = active.getByRole('button', { name: /^\s*close\s*$/i }).first();
  if (await closeBtn.isVisible({ timeout: 10000 }).catch(() => false)) {
    await closeBtn.click({ force: true }).catch(() => {});
    await active.waitForTimeout(1000);
  } else {
    console.log('[GSTR-3B] CLOSE button of system summary popup not visible');
  }
  // Two read-only downloads from the 3B page: the filed return and the system generated summary.
  // Never the SAVE, payment or filing buttons.
  const mm = String(((idx + 3) % 12) + 1).padStart(2, '0');
  const yyyy = monthPeriod(month, financialYear).split(' ')[1];
  const base = `GSTR3B_${gstin}_${mm}${yyyy}`;
  await clickPortalDownload(active, /download\s*filed\s*gstr-?3b/i, `${base}.pdf`, 'filed');
  await clickPortalDownload(active, /system\s*generated\s*gstr-?3b/i, `${base}_SystemGenerated.pdf`, 'system generated');
  return active;
}

/** Clicks the portal's on-screen BACK button (never a direct URL, CLAUDE.md rule 2). */
/** Clicks the visible breadcrumb 'Returns' link (goes to the Returns Dashboard search screen). */
async function clickBreadcrumbReturns(page) {
  const links = page.locator('a[href="/returns/auth/dashboard"]');
  const n = await links.count().catch(() => 0);
  for (let i = 0; i < n; i++) {
    const l = links.nth(i);
    if (await l.isVisible({ timeout: 500 }).catch(() => false)) {
      await l.scrollIntoViewIfNeeded().catch(() => {});
      await l.click({ timeout: 5000 }).catch(() => {});
      return true;
    }
  }
  return false;
}

export async function clickOnScreenBack(page) {
  if (await clickBreadcrumbReturns(page)) {
    await page.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(1500);
    return;
  }
  const back = page.locator('button:text-is("BACK"), input[value="BACK" i]').first();
  if (await back.count().catch(() => 0)) {
    await back.scrollIntoViewIfNeeded().catch(() => {});
    await back.click({ timeout: 5000 }).catch(() => {});
    await page.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(1500);
  }
}

/** Downloads GSTR-3B for the selected months. Returns one result per month. */
export async function runGstr3bDownload({
  db,
  gstin,
  financialYear,
  months,
  page,
  navigate = navigateToGstr3bSummary,
  backToSearch = clickOnScreenBack,
  waitMs = 25000,
  onEvent = () => {}
}) {
  const gstinUpper = String(gstin || '').trim().toUpperCase();
  if (!/^[0-9A-Z]{15}$/.test(gstinUpper)) throw new Error('A valid GSTIN is required');
  if (!page) throw new Error('No portal page: open the portal login first');
  const orderedMonths = sortFyMonths(months);
  if (orderedMonths.length === 0) throw new Error('Select at least one month');
  await ensureStorageTables(db);

  // Responses are listened for on the browser context, so a portal tab opened by the tile is covered too.
  const target = typeof page.context === 'function' ? page.context() : page;
  let current = page;
  const results = [];
  for (const month of orderedMonths) {
    const period = monthPeriod(month, financialYear);
    onEvent({ period, phase: 'START' });
    const captured = {};
    const onResponse = async (resp) => {
      const kind = classifyGstr3bResponseUrl(resp.url());
      if (!kind) return;
      try { captured[kind] = await resp.json(); } catch (e) { captured[kind] = null; }
    };
    target.on('response', onResponse);
    try {
      const active = await navigate(current, { financialYear, month, gstin: gstinUpper });
      if (active) current = active;
      await waitForCapture(captured, waitMs);
      const summary = captured.SUMMARY ? normalizeGstr3bSummary(captured.SUMMARY) : { ok: false, error: 'summary not received from the portal' };
      const taxPayable = captured.TAX_PAYABLE ?? null;
      if (!summary.ok && taxPayable == null) {
        throw new Error(summary.error || 'no GSTR-3B data received');
      }
      await savePortal3bSummary(db, {
        gstin: gstinUpper,
        fy: financialYear,
        period,
        status: summary.ok ? 'FETCHED' : 'PARTIAL',
        summary: summary.ok ? summary.summary : null,
        taxPayable
      });
      const status = summary.ok ? 'OK' : 'PARTIAL';
      const message = summary.ok ? 'summary and tax payable saved' : `saved tax payable only: ${summary.error}`;
      await logPortalDownload(db, { gstin: gstinUpper, formType: 'GSTR3B', period, action: 'DOWNLOAD', status, message });
      results.push({ period, status, message });
    } catch (err) {
      await logPortalDownload(db, { gstin: gstinUpper, formType: 'GSTR3B', period, action: 'DOWNLOAD', status: 'ERROR', message: err.message })
        .catch(() => {});
      results.push({ period, status: 'ERROR', error: err.message });
    } finally {
      target.off('response', onResponse);
      await backToSearch(current).catch(() => {});
    }
    onEvent({ period, phase: 'END', status: results[results.length - 1].status });
  }
  return { gstin: gstinUpper, financialYear, results, ok: results.filter(r => r.status === 'OK').length };
}

async function waitForCapture(captured, waitMs) {
  const started = Date.now();
  while (Date.now() - started < waitMs) {
    if (captured.SUMMARY !== undefined && captured.TAX_PAYABLE !== undefined) return;
    await new Promise(r => setTimeout(r, 300));
  }
}
