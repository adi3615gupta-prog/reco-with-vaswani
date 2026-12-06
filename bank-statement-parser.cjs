// Local bank statement parser (Excel + text PDF) -> normal transaction list.
// Shared by server.js (/api/bank-statements/parse) and scripts/bank-statements-to-tally.cjs.
// Nothing leaves the machine.
const XLSX = require('xlsx');
const officecrypto = require('officecrypto-tool');

// Account keys matched against the file name / relative path -> Tally bank ledger
const ACCOUNTS = [
  { key: /4522|HDFC/i, ledger: 'HDFC Bank 4522' },
  { key: /0221/, ledger: 'Canara Bank 0221' },
  { key: /0184/, ledger: 'Canara Bank 0184' },
  { key: /1287|IDFC FIRST bank 287/i, ledger: 'IDFC Bank 1287' },
  { key: /10125965736|Ahana/i, ledger: 'IDFC Bank 5736 (Ahana)' },
  { key: /Kotak|434/i, ledger: 'Kotak Mahindra Bank 434' },
];
const ACCOUNT_OPTIONS = ACCOUNTS.map((a) => a.ledger);

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const DATE_PART = '\\d{2}-[A-Za-z]{3}-\\d{2,4}|\\d{2}[/-]\\d{2}[/-]\\d{2,4}';
const DATE_LINE_RE = new RegExp(`^(${DATE_PART})$`);
const ROW_RE = new RegExp(`^(${DATE_PART})(?:\\s+(?:${DATE_PART}))?\\s+(.*)$`);
const MONEY_RE = /(?<![\d,.])(?:\d{1,3}(?:,\d{2,3})+|\d+)\.\d{2}(?!\d)/g;
// Paytm-style row: "1 S66300061 01/10/2026 01/10/2026 01:24:50 AM - narration"
const PAYTM_ROW_RE = new RegExp(`^\\d+\\s+[A-Z]\\d{6,}\\s+(${DATE_PART})\\s+(?:${DATE_PART})(?:\\s+\\d{1,2}:\\d{2}:\\d{2}\\s*[AP]M)?\\s*(.*)$`, 'i');
const FOOTER_RE = /page|statement|customer|account|balance|particulars|generated|end of|transaction|date|opening|total|closing/i;

function detectAccount(hint) {
  const hit = ACCOUNTS.find((a) => a.key.test(hint || ''));
  return hit ? hit.ledger : null;
}

function toIso(v) {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v === 'number') {
    const d = XLSX.SSF.parse_date_code(v);
    if (!d) return null;
    return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? '20' + m[3] : m[3];
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  m = s.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{2,4})/);
  if (m && MONTHS[m[2].toLowerCase()] !== undefined) {
    const y = m[3].length === 2 ? '20' + m[3] : m[3];
    return `${y}-${String(MONTHS[m[2].toLowerCase()] + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return null;
}

function num(v) {
  if (v === '' || v === null || v === undefined) return 0;
  if (typeof v === 'number') return v;
  const n = parseFloat(String(v).replace(/[,\s]/g, ''));
  return isNaN(n) ? 0 : n;
}

// "17842" -> "17842.00", "21638.8" -> "21638.80"
const padMoney = (s) => {
  const [whole, frac = ''] = s.split('.');
  return `${whole}.${(frac + '00').slice(0, 2)}`;
};

// Amounts on a row: [amount, balance] or [withdraw, deposit, balance]; direction is decided by the balance chain
function applyMoney(t, money) {
  if (money.length >= 3) {
    t.amount = Math.max(num(money[money.length - 3]), num(money[money.length - 2]));
    t.balance = num(money[money.length - 1]);
  } else if (money.length === 2) {
    t.amount = num(money[0]);
    t.balance = num(money[1]);
  }
}

// Excel with one amount column and a Cr/Dr column (e.g. Paytm: "Value Date", "Cr/Dr", "Transaction Amount")
function readSingleAmountSheet(rows) {
  const hi = rows.findIndex(
    (r) => r.some((c) => /^cr\/dr$/i.test(String(c).trim())) && r.some((c) => /amount/i.test(String(c)))
  );
  if (hi < 0) return null;
  const h = rows[hi].map((c) => String(c).trim());
  const col = (re) => h.findIndex((c) => re.test(c));
  const dateC = col(/value\s*date|^date$|posted\s*date/i);
  const narrC = col(/description|narration|particulars/i);
  const crdrC = col(/^cr\/dr$/i);
  const amtC = col(/amount/i);
  const balC = col(/balance/i);
  if (dateC < 0 || amtC < 0 || crdrC < 0) return null;
  const out = [];
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i];
    const date = toIso(r[dateC]);
    if (!date) continue;
    const amt = Math.abs(num(r[amtC]));
    if (amt === 0) continue;
    const isDr = /^DR/i.test(String(r[crdrC]).trim());
    out.push({
      date,
      narration: String(r[narrC] ?? '').replace(/\s+/g, ' ').trim(),
      dr: isDr ? amt : 0,
      cr: isDr ? 0 : amt,
      balance: balC >= 0 && r[balC] !== '' ? num(r[balC]) : null,
      status: 'ok',
    });
  }
  return out;
}

// Excel: find the transaction table (Date + Debit/Withdrawal + Credit/Deposit headers)
function readExcelSheet(ws) {
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true });
  const hi = rows.findIndex(
    (r) =>
      r.some((c) => /^(transaction\s*)?date$/i.test(String(c).trim())) &&
      r.some((c) => /(withdraw|debit)/i.test(String(c))) &&
      r.some((c) => /(deposit|credit)/i.test(String(c)))
  );
  if (hi < 0) return readSingleAmountSheet(rows);
  const h = rows[hi].map((c) => String(c).trim());
  const col = (re) => h.findIndex((c) => re.test(c));
  const dateC = col(/^(transaction\s*)?date$/i);
  const narrC = col(/(narration|particulars|description)/i);
  const drC = col(/(withdraw|debit)/i);
  const crC = col(/(deposit|credit)/i);
  const balC = col(/balance/i);
  const out = [];
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i];
    const date = toIso(r[dateC]);
    if (!date) continue; // footers, opening balance, blank lines
    const dr = num(r[drC]);
    const cr = num(r[crC]);
    if (dr === 0 && cr === 0) continue;
    out.push({
      date,
      narration: String(r[narrC] ?? '').replace(/\s+/g, ' ').trim(),
      dr,
      cr,
      balance: balC >= 0 && r[balC] !== '' ? num(r[balC]) : null,
      status: 'ok',
    });
  }
  return out;
}

// Balance chain check: a row's amount is credit if prev + amt = balance, debit if prev - amt = balance.
// Works for PDFs (no column positions needed) and flags rows that do not reconcile.
function checkChain(tx, opening) {
  let prev = opening ?? null;
  for (const t of tx) {
    if (t.balance === null || t.balance === undefined) {
      t.status = 'unclassified';
      prev = null; // this row's balance is unknown, so the next row cannot be checked against an older one
      continue;
    }
    if (prev === null && t.direction) {
      // No opening balance yet: the CR/DR token decides the side
      t.dr = t.direction === 'DR' ? t.amount : 0;
      t.cr = t.direction === 'CR' ? t.amount : 0;
      t.status = 'ok';
    } else if (prev === null) {
      t.status = 'unclassified';
    } else if (Math.abs(prev + t.amount - t.balance) < 0.01) {
      t.cr = t.amount;
      t.dr = 0;
      t.status = 'ok';
    } else if (Math.abs(prev - t.amount - t.balance) < 0.01) {
      t.dr = t.amount;
      t.cr = 0;
      t.status = 'ok';
    } else {
      t.status = 'mismatch';
    }
    prev = t.balance;
  }
  return tx;
}

// Text PDF. A row starts with a date (same line, or a date-only line). Its narration may wrap over
// following lines, and its amounts + balance sit on the line where the row ends.
function parseStatementText(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const tx = [];
  let opening = null;
  let pending = null; // row whose date has been read but whose amounts are not yet seen

  for (const line0 of lines) {
    // "CR 42.24 537982.19" style: direction token sits right before an amount (not "NEFT CR-...")
    // Whole-rupee amounts ("DR 17842") get .00 so they read as money like the rest
    const dirMatch = line0.match(/(?:^|\s)(CR|DR)\s+(\d[\d,]*(?:\.\d{1,2})?)(?=\s|$)/);
    const line = dirMatch
      ? line0.replace(dirMatch[0], ` ${padMoney(dirMatch[2])} `).replace(/(?<![\d.,])(\d+\.\d)(?!\d)/g, '$10').trim()
      : line0;
    if (dirMatch && tx.length) tx[tx.length - 1].direction = dirMatch[1];
    if (!line) continue;
    if (/opening\s*balance/i.test(line) && tx.length === 0) {
      const m = line.match(MONEY_RE);
      if (m) opening = num(m[m.length - 1]);
      continue;
    }

    // Date-only line: a new row starts, narration follows on the next lines
    if (DATE_LINE_RE.test(line)) {
      pending = { date: toIso(line), narration: '', dr: 0, cr: 0, amount: 0, balance: null, status: 'unclassified' };
      if (pending.date) tx.push(pending);
      continue;
    }

    const paytm = line.match(PAYTM_ROW_RE);
    const row = (paytm ? `${paytm[1]} ${paytm[2]}` : line).match(ROW_RE);
    if (row) {
      const money = row[2].match(MONEY_RE) || [];
      const narration = row[2].replace(MONEY_RE, ' ').replace(/\s+/g, ' ').trim();
      const date = toIso(row[1]);
      if (!date) continue;
      if (/\bB\/F\b/i.test(narration) && money.length) {
        opening = num(money[money.length - 1]); // "Brought forward" row = opening balance
        pending = null;
        continue;
      }
      const t = { date, narration, dr: 0, cr: 0, amount: 0, balance: null, status: 'unclassified' };
      applyMoney(t, money);
      tx.push(t);
      pending = t.balance === null ? t : null;
      continue;
    }

    // Other lines: amounts close the pending row; plain text is narration of the pending row
    if (!pending || FOOTER_RE.test(line)) continue;
    const current = pending;
    const money = line.match(MONEY_RE) || [];
    const rest = line.replace(MONEY_RE, ' ').replace(/\s+/g, ' ').trim();
    if (money.length >= 2) {
      applyMoney(current, money);
      pending = null;
    }
    if (rest) current.narration = (current.narration + ' ' + rest).trim();
  }
  return { tx: checkChain(tx, opening), opening };
}

function summarise(transactions) {
  const counts = { ok: 0, mismatch: 0, unclassified: 0 };
  transactions.forEach((t) => (counts[t.status] = (counts[t.status] || 0) + 1));
  const dates = transactions.map((t) => t.date).sort();
  return { counts, from: dates[0] || '', to: dates[dates.length - 1] || '' };
}

// Main entry: buffer + file name (+ optional path hint, optional PDF password) -> statement result.
// A password-protected PDF without (or with a wrong) password throws an error with code PASSWORD_REQUIRED / PASSWORD_INCORRECT.
async function parseStatementBuffer(buffer, fileName, hint, password) {
  const name = hint || fileName || '';
  const account = detectAccount(name);
  const base = { file: fileName, account, accountOptions: ACCOUNT_OPTIONS };

  if (/\.pdf$/i.test(fileName)) {
    const { PDFParse, PasswordException } = require('pdf-parse');
    const parser = new PDFParse({ data: buffer, password: password || undefined });
    try {
      const { text } = await parser.getText();
      const { tx } = parseStatementText(text);
      const transactions = tx.map(({ amount, ...t }) => t);
      return { ...base, source: 'pdf', sheet: null, transactions, ...summarise(transactions) };
    } catch (err) {
      if (PasswordException && err instanceof PasswordException) {
        const e = new Error(password ? 'Password is incorrect' : 'This PDF is password protected');
        e.code = password ? 'PASSWORD_INCORRECT' : 'PASSWORD_REQUIRED';
        throw e;
      }
      throw err;
    } finally {
      await parser.destroy?.();
    }
  }

  // An .xlsx that starts with the OLE header is an encrypted workbook (zip files start with "PK")
  if (/\.xlsx$/i.test(fileName) && buffer.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) {
    if (!password) {
      const e = new Error('This Excel file is password protected');
      e.code = 'PASSWORD_REQUIRED';
      throw e;
    }
    try {
      buffer = await officecrypto.decrypt(buffer, { password });
    } catch (err) {
      const wrong = /password|key|verif/i.test(err.message || '');
      const e = new Error(wrong ? 'Password is incorrect' : `Could not open Excel: ${err.message}`);
      e.code = wrong ? 'PASSWORD_INCORRECT' : 'EXCEL_DECRYPT_FAILED';
      throw e;
    }
  }

  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  let best = null;
  for (const sheet of wb.SheetNames) {
    const tx = readExcelSheet(wb.Sheets[sheet]);
    if (tx && (!best || tx.length > best.tx.length)) best = { sheet, tx };
  }
  if (!best) return { ...base, source: 'excel', sheet: null, transactions: [], counts: { ok: 0, mismatch: 0, unclassified: 0 }, from: '', to: '' };
  for (let i = 1; i < best.tx.length; i++) {
    const p = best.tx[i - 1];
    const c = best.tx[i];
    if (p.balance === null || c.balance === null) continue;
    if (Math.abs(Math.round((p.balance + c.cr - c.dr) * 100) / 100 - c.balance) > 0.05) c.status = 'mismatch';
  }
  return { ...base, source: 'excel', sheet: best.sheet, transactions: best.tx, ...summarise(best.tx) };
}

module.exports = { ACCOUNT_OPTIONS, detectAccount, parseStatementBuffer, parseStatementText, checkChain, toIso };
