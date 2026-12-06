// Bank statements folder (Excel + text PDF) -> TallyPrime import workbook + review workbook.
// Uses the same parser and transfer pairing as the app. Local only.
// Usage: node scripts/bank-statements-to-tally.cjs "<statements folder>" "<output folder>"
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const esbuild = require('esbuild');
const { parseStatementBuffer } = require('../bank-statement-parser.cjs');

const readline = require('readline');

const [, , inDir, outDir] = process.argv;
if (!inDir || !outDir) {
  console.error('Usage: node scripts/bank-statements-to-tally.cjs "<statements folder>" "<output folder>"');
  process.exit(1);
}

// Same pairing logic as the app (src/lib/bankTransferPairing.ts), loaded without duplicating it
function loadTs(file) {
  const { outputFiles } = esbuild.buildSync({ entryPoints: [file], bundle: true, format: 'cjs', platform: 'node', write: false });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, require);
  return mod.exports;
}
const { findTransferPairs } = loadTs(path.join(__dirname, '..', 'src', 'lib', 'bankTransferPairing.ts'));

// Asks for a PDF/Excel password in the terminal. The typed text is not shown.
// Empty answer (or end of input) skips the file.
function askPassword(rel, wrong) {
  if (process.stdin.readableEnded || process.stdin.destroyed) return Promise.resolve(''); // no terminal left to answer
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let muted = false;
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      rl.close();
      process.stdout.write('\n');
      resolve(value);
    };
    rl._writeToOutput = (s) => {
      if (!muted) rl.output.write(s);
    };
    rl.on('close', () => finish(''));
    console.log(wrong ? `Wrong password for ${rel}. Try again (Enter to skip).` : `${rel} is locked.`);
    process.stdout.write('Password: ');
    muted = true;
    rl.question('', (answer) => finish(answer.trim()));
  });
}

// Plain terminal question (visible input). Empty answer or closed input gives ''.
function askText(prompt) {
  if (process.stdin.readableEnded || process.stdin.destroyed) return Promise.resolve('');
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      rl.close();
      resolve(value.trim());
    };
    rl.on('close', () => finish(''));
    rl.question(prompt + ' ', (answer) => finish(answer));
  });
}

const SUSPENSE = 'Suspense A/c';

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

const codeOf = (ledger) => ledger.replace(/\D/g, '') || ledger.replace(/\s+/g, '');

(async () => {
  const files = walk(inDir).filter((f) => /\.(xlsx|pdf)$/i.test(f) && !path.basename(f).startsWith('~$'));
  const report = [];
  const parsed = [];

  // Pass 1: read every statement
  for (const file of files) {
    const rel = path.relative(inDir, file);
    const buffer = fs.readFileSync(file);
    let res = null;
    let lastError = null;
    let password;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        res = await parseStatementBuffer(buffer, path.basename(file), rel, password);
        break;
      } catch (e) {
        lastError = e;
        if (e.code !== 'PASSWORD_REQUIRED' && e.code !== 'PASSWORD_INCORRECT') break;
        const typed = await askPassword(rel, e.code === 'PASSWORD_INCORRECT');
        if (!typed) break; // skipped
        password = typed;
      }
    }
    if (!res) {
      const locked = lastError?.code === 'PASSWORD_REQUIRED' || lastError?.code === 'PASSWORD_INCORRECT';
      report.push({ file: rel, status: 'ERROR - ' + (locked ? 'password protected, no password entered' : lastError?.message) });
      continue;
    }
    if (!res.account) {
      // Bank not recognised from the file: ask for the Tally bank ledger name (Enter skips the file)
      const typed = await askText(`Bank ledger name for "${rel}" (Enter to skip):`);
      if (!typed) {
        report.push({ file: rel, status: 'SKIPPED - bank name not given' });
        continue;
      }
      res.account = typed;
    }
    if (!res.transactions.length) {
      report.push({ file: rel, account: res.account, status: 'SKIPPED - no transactions found' });
      continue;
    }
    parsed.push({ rel, res });
  }

  // Pass 2: unique verified rows (the same transaction in two files counts once)
  const seen = new Set();
  const rows = [];
  for (const { rel, res } of parsed) {
    for (const t of res.transactions) {
      if (t.status !== 'ok') continue; // only balance-verified rows are written
      const key = [res.account, t.date, t.narration, t.dr, t.cr, t.balance].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ key, account: res.account, file: rel, date: t.date, dr: t.dr, cr: t.cr, narration: t.narration });
    }
  }

  // Pass 3: transfers between your own accounts become one Contra each
  const pairs = findTransferPairs(rows);
  const paired = new Set(pairs.flatMap((p) => [p.out.key, p.in.key]));

  const vouchers = [];
  const counters = {};
  const written = {};
  for (const r of rows) {
    if (paired.has(r.key)) continue;
    const isPayment = r.dr > 0; // money out of the bank
    const code = codeOf(r.account);
    counters[code] = (counters[code] || 0) + 1;
    written[r.file] = (written[r.file] || 0) + 1;
    vouchers.push({
      date: r.date,
      type: isPayment ? 'Payment' : 'Receipt',
      no: `BS-${code}-${String(counters[code]).padStart(4, '0')}`,
      narration: r.narration,
      // Payment: Dr Suspense, Cr bank. Receipt: Dr bank, Cr Suspense.
      drLedger: isPayment ? SUSPENSE : r.account,
      crLedger: isPayment ? r.account : SUSPENSE,
      amount: isPayment ? r.dr : r.cr,
    });
  }
  for (const p of pairs) {
    vouchers.push({
      date: p.out.date,
      type: 'Contra',
      no: `CT-${p.ref.slice(-8)}`,
      narration: `Transfer ${p.out.account} to ${p.in.account} (${p.ref})`,
      // Contra: Dr receiving bank, Cr paying bank
      drLedger: p.in.account,
      crLedger: p.out.account,
      amount: p.amount,
    });
    written[p.out.file] = (written[p.out.file] || 0) + 1;
    written[p.in.file] = (written[p.in.file] || 0) + 1;
  }

  for (const { rel, res } of parsed) {
    const flagged = res.counts.mismatch + res.counts.unclassified;
    report.push({
      file: rel,
      account: res.account,
      sheet: res.sheet || res.source.toUpperCase(),
      status: flagged ? `${res.counts.ok} verified, ${flagged} need check (not written)` : 'OK, balance matches',
      tx: res.transactions.length,
      written: written[rel] || 0,
      from: res.from,
      to: res.to,
    });
  }

  fs.mkdirSync(outDir, { recursive: true });

  // Tally import workbook in the app's slot format
  const headers = ['Date', 'Voucher Type', 'Voucher Number', 'Narration',
    'Dr Ledger 1', 'Dr Amount 1', 'Dr Ledger 2', 'Dr Amount 2', 'Dr Ledger 3', 'Dr Amount 3',
    'Cr Ledger 1', 'Cr Amount 1', 'Cr Ledger 2', 'Cr Amount 2'];
  const data = vouchers.map((v) => [v.date, v.type, v.no, v.narration, v.drLedger, v.amount, '', '', '', '', v.crLedger, v.amount, '', '']);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([headers, ...data]), 'Voucher_Entries');
  const xlsxPath = path.join(outDir, 'Tally_Import_Bank_Statements.xlsx');
  XLSX.writeFile(wb, xlsxPath);

  // Review workbook: per-file result, transfers found, and the Tally ledgers that must exist
  const rw = XLSX.utils.book_new();
  const reportRows = [['File', 'Account (Tally ledger)', 'Sheet / source', 'Status', 'Transactions read', 'Vouchers written', 'From', 'To']]
    .concat(report.map((r) => [r.file, r.account || '', r.sheet || '', r.status, r.tx || 0, r.written || 0, r.from || '', r.to || '']));
  XLSX.utils.book_append_sheet(rw, XLSX.utils.aoa_to_sheet(reportRows), 'File_Report');
  const transferRows = [['Date', 'From account', 'To account', 'Amount', 'Reference']]
    .concat(pairs.map((p) => [p.out.date, p.out.account, p.in.account, p.amount, p.ref]));
  XLSX.utils.book_append_sheet(rw, XLSX.utils.aoa_to_sheet(transferRows), 'Transfers_Contra');
  const ledgers = [...new Set(vouchers.flatMap((v) => [v.drLedger, v.crLedger]))].sort();
  XLSX.utils.book_append_sheet(rw, XLSX.utils.aoa_to_sheet([['Ledger to exist in Tally'], ...ledgers.map((l) => [l])]), 'Ledgers_Needed');
  XLSX.writeFile(rw, path.join(outDir, 'Review_Bank_Import.xlsx'));

  console.log(`Files scanned: ${files.length}`);
  for (const r of report) console.log(`- ${r.file}: ${r.status} (read ${r.tx || 0}, written ${r.written || 0})`);
  console.log(`Transfers paired as Contra: ${pairs.length}`);
  console.log(`Vouchers written: ${vouchers.length}`);
  console.log(`Output: ${xlsxPath}`);
})();
