import { ShieldCheck, Download, ArrowRight, Lock, MonitorDown, Plug, FolderOpen } from 'lucide-react';

/** What runs on the website today (keep in step with WEB_ALLOWED_ROUTES in src/lib/webBuild.ts). */
const WEB_MODULES = [
  { title: 'GST Reconciliation', text: 'Purchase register vs GSTR-2B: mismatch, missed ITC, Section 16(2)(aa) risk, party-wise report, Excel.' },
  { title: 'TDS Reconciliation', text: 'Tally ledgers vs Form 26Q: section mapping, PAN check, short/excess TDS report.' },
  { title: 'Income Tax Calculator', text: 'Old vs New regime, deductions, surcharge aur 87A rebate, PDF/Excel report.' },
  { title: 'Monthly Audit', text: 'Audit checklist, observations, voucher samples, pending points aur Excel working papers.' },
  { title: 'Statutory & Tax Audit', text: 'Debtors/creditors, cash, SA 520, forensic, SA 530 sampling, Clause 44, depreciation.' },
  { title: 'Financial Statements & CMA', text: 'Schedule III statements, Bank CMA appraisal aur CMA Excel report.' },
  { title: 'Tally Tools', text: 'Direct import, ledger import, entries maker (Excel to Tally), daybook converter, voucher reclassifier.' },
  { title: 'GST Helpers', text: 'GSTR-2B tracker aur GSTIN scan.' },
];

const DESKTOP_ONLY = 'GST portal autopilot (GSTR-2B, GSTR-1, GSTR-3B download), Returns & 12M filing, GST notices, practice dashboard, consolidation aur multi-PC office (LAN).';

interface WebLandingProps {
  onEnter: () => void;
}

/**
 * Public landing page for the web build (finpulse.co.in): FinPulse is the company,
 * Audit with Vaswani is the software.
 * Lists what runs in the browser, the Tally Bridge extension and what stays desktop-only.
 */
export const WebLanding = ({ onEnter }: WebLandingProps) => (
  <div className="min-h-screen bg-slate-50 text-slate-900">
    {/* Header */}
    <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <div className="flex items-center gap-2">
          <img src="/logo.png" alt="FinPulse logo" className="h-8 w-auto" />
          <div className="leading-tight">
            <span className="block text-lg font-extrabold tracking-tight">FinPulse</span>
            <span className="block text-[11px] font-semibold text-slate-500">Audit with Vaswani</span>
          </div>
        </div>
        <button
          onClick={onEnter}
          className="min-h-11 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-500"
        >
          Web tools kholo
        </button>
      </div>
    </header>

    {/* Hero */}
    <section className="mx-auto max-w-4xl px-6 pb-12 pt-20 text-center">
      <p className="mb-4 text-xs font-bold uppercase tracking-widest text-indigo-600">
        Chartered Accountants aur tax professionals ke liye
      </p>
      <h1 className="text-4xl font-extrabold tracking-tight md:text-5xl">
        GST aur Income Tax ka kaam, seedha browser mein.
      </h1>
      <p className="mx-auto mt-5 max-w-2xl text-base text-slate-600">
        Apni files upload karo, result aur Excel report turant paao. Koi installation nahi chahiye.
        <strong>Audit with Vaswani</strong> software ke zyada-tar modules ab browser mein chalte hain.
      </p>
      <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
        <button
          onClick={onEnter}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-bold uppercase tracking-wider text-white hover:bg-indigo-500"
        >
          Web tools shuru karein <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </section>

    {/* Web tools */}
    <section className="mx-auto max-w-6xl px-6 py-12">
      <h2 className="mb-8 text-center text-2xl font-extrabold">Web par available modules</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {WEB_MODULES.map((m) => (
          <div key={m.title} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="font-bold">{m.title}</h3>
            <p className="mt-2 text-sm text-slate-600">{m.text}</p>
          </div>
        ))}
      </div>
    </section>

    {/* Tally Bridge extension */}
    <section className="mx-auto max-w-6xl px-6 py-12">
      <div className="grid gap-6 rounded-2xl border border-slate-200 bg-white p-8 shadow-sm md:grid-cols-2 md:items-center">
        <div>
          <Plug className="mb-4 h-8 w-8 text-indigo-600" />
          <h2 className="text-2xl font-extrabold">Tally se judna: FinPulse Tally Bridge</h2>
          <p className="mt-3 text-sm text-slate-600">
            Browser khud aapke computer ke TallyPrime se baat nahi kar sakta. Yeh chhota Chrome/Edge extension sirf finpulse.co.in aur aapke apne Tally (port 9000) ke beech kaam karta hai. Data kahin aur nahi jaata.
          </p>
          <a
            href="/finpulse-tally-bridge.zip"
            download
            className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-bold uppercase tracking-wider text-white hover:bg-indigo-500"
          >
            <Download className="h-4 w-4" /> Extension download
          </a>
        </div>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700">
          <li>Zip download karke kisi folder mein extract karein.</li>
          <li>Chrome/Edge mein <code className="rounded bg-slate-100 px-1">chrome://extensions</code> kholein, <strong>Developer mode</strong> on karein.</li>
          <li><strong>Load unpacked</strong> dabaa kar extract kiya hua folder chunein.</li>
          <li>TallyPrime kholein (F12 → Advanced → Tally as Server, port 9000) aur page reload karein.</li>
        </ol>
      </div>
    </section>

    {/* Privacy */}
    <section className="mx-auto max-w-6xl px-6 py-12">
      <div className="grid gap-6 rounded-2xl bg-white p-8 shadow-sm md:grid-cols-2 md:items-center">
        <div>
          <Lock className="mb-4 h-8 w-8 text-emerald-600" />
          <h2 className="text-2xl font-extrabold">Aapka data aapke browser mein rehta hai</h2>
          <p className="mt-3 text-sm text-slate-600">
            Upload ki gayi files server par nahi jaati. Calculation aapke computer mein hoti hai. Save karne par data aapke chune hue folder mein jaata hai (header mein "Data folder" button).
          </p>
        </div>
        <div className="flex items-start gap-3 rounded-xl bg-emerald-50 p-5 text-sm text-emerald-900">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="space-y-2">
            <p>Client data kisi cloud server par nahi bheja jaata.</p>
            <p className="flex items-start gap-2"><FolderOpen className="mt-0.5 h-4 w-4 shrink-0" /> Folder chunna Chrome/Edge mein hota hai. Doosre browsers mein data usi browser mein save hota hai.</p>
          </div>
        </div>
      </div>
    </section>

    {/* Desktop app: the full software */}
    <section className="mx-auto max-w-6xl px-6 py-12">
      <div className="text-center">
        <MonitorDown className="mx-auto mb-4 h-8 w-8 text-indigo-600" />
        <h2 className="text-2xl font-extrabold">Poora software: Audit with Vaswani desktop app</h2>
        <p className="mx-auto mt-3 max-w-2xl text-sm text-slate-600">
          GST portal se automatic download aur poore office (kai PC) ke liye Windows desktop app. Sab data aapke office ke computer par rehta hai.
        </p>
      </div>
      <p className="mx-auto mt-4 max-w-2xl text-center text-sm text-slate-700">
        <strong>Sirf desktop app mein:</strong> {DESKTOP_ONLY}
      </p>
      <div className="mt-8 text-center">
        <button
          disabled
          className="inline-flex min-h-11 cursor-not-allowed items-center gap-2 rounded-xl bg-slate-200 px-6 py-3 text-sm font-bold uppercase tracking-wider text-slate-500"
        >
          <Download className="h-4 w-4" /> Download jaldi aayega
        </button>
      </div>
    </section>

    {/* Footer */}
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto max-w-6xl px-6 py-6 text-center text-xs text-slate-500">
        © {new Date().getFullYear()} FinPulse Consulting · Audit with Vaswani. Sab adhikar surakshit. ·{' '}
        <a href="/privacy.html" className="underline hover:text-slate-700">Privacy policy</a>
      </div>
    </footer>
  </div>
);
