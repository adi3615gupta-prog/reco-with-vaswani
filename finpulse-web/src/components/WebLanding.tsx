import { Calculator, FileCheck2, Receipt, ShieldCheck, Download, ArrowRight, Lock, MonitorDown } from 'lucide-react';

/** Desktop app suites, same order as the app's Command Hub. */
const DESKTOP_SUITES = [
  { title: 'GST & TDS Reco Engine', text: 'PR vs 2B matching (₹2 tolerance), party-wise dispute hub aur TRACES 26Q TDS reco.' },
  { title: 'Tally Connectors & Bridge', text: 'TallyPrime se port 9000 par direct ledger aur voucher import/export.' },
  { title: 'Returns Prep & 12M Filing', text: 'GSTR-2B aur GSTR-1 ka 12 mahine ka autopilot download, GSTR-3B working sheet aur IMS.' },
  { title: 'Statutory & Tax Audit', text: 'SA 530 sampling, Form 3CD Clause 44 aur depreciation working.' },
  { title: 'Income Tax & Regime Engine', text: 'Old vs New regime, surcharge, 87A rebate aur client-wise saved computation.' },
  { title: 'Monthly Audit Working Paper', text: 'Audit checklist, observation log, client pending points aur Excel working papers.' },
  { title: 'Tally Entries Maker', text: 'Excel se Sales, Purchase, Receipt, Payment, Journal aur GSTR-2B entries ka Tally XML.' },
  { title: 'Practice & WIP Hub', text: 'Client roster, 12M filing tracker, GST notices aur Bank CMA appraisal.' },
];

interface WebLandingProps {
  onEnter: () => void;
}

/**
 * Public landing page for the web build (finpulse.co.in): FinPulse is the company,
 * Audit with Vaswani is the software.
 * Only the browser-only tools are offered here. Everything else is desktop-only.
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
        Yeh <strong>Audit with Vaswani</strong> software ke web tools hain.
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
      <h2 className="mb-8 text-center text-2xl font-extrabold">Web par available tools</h2>
      <div className="grid gap-6 md:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <FileCheck2 className="mb-4 h-8 w-8 text-indigo-600" />
          <h3 className="text-lg font-bold">GST Reconciliation</h3>
          <p className="mt-2 text-sm text-slate-600">
            Purchase register aur GSTR-2B ka matching. Mismatch, missed ITC aur Section 16(2)(aa) risk dikhata hai. Result Excel mein download hota hai.
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <Calculator className="mb-4 h-8 w-8 text-indigo-600" />
          <h3 className="text-lg font-bold">Income Tax Calculator</h3>
          <p className="mt-2 text-sm text-slate-600">
            Old aur New regime ka comparison, deductions aur rebate ke saath. Salary, business, capital gains aur other income sab shamil hai.
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <Receipt className="mb-4 h-8 w-8 text-slate-400" />
          <h3 className="text-lg font-bold">TDS Reconciliation</h3>
          <p className="mt-2 text-sm text-slate-600">
            Jaldi aa raha hai. Abhi yeh tool desktop app mein available hai.
          </p>
        </div>
      </div>
    </section>

    {/* Privacy */}
    <section className="mx-auto max-w-6xl px-6 py-12">
      <div className="grid gap-6 rounded-2xl bg-white p-8 shadow-sm md:grid-cols-2 md:items-center">
        <div>
          <Lock className="mb-4 h-8 w-8 text-emerald-600" />
          <h2 className="text-2xl font-extrabold">Aapka data aapke browser mein rehta hai</h2>
          <p className="mt-3 text-sm text-slate-600">
            Web tools par upload ki gayi files server par save nahi hoti. Calculation aapke computer mein hoti hai. Result save karna ho to Excel download karke rakho.
          </p>
        </div>
        <div className="flex items-start gap-3 rounded-xl bg-emerald-50 p-5 text-sm text-emerald-900">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" />
          <p>Client data kisi cloud server par nahi bheja jaata.</p>
        </div>
      </div>
    </section>

    {/* Desktop app: the full software */}
    <section className="mx-auto max-w-6xl px-6 py-12">
      <div className="text-center">
        <MonitorDown className="mx-auto mb-4 h-8 w-8 text-indigo-600" />
        <h2 className="text-2xl font-extrabold">Poora software: Audit with Vaswani desktop app</h2>
        <p className="mx-auto mt-3 max-w-2xl text-sm text-slate-600">
          Tally connection, GST portal se automatic download aur saved client data ke liye Windows desktop app. Sab data aapke office ke computer par rehta hai.
        </p>
      </div>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {DESKTOP_SUITES.map((suite, i) => (
          <div key={suite.title} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-widest text-indigo-600">Suite {String(i + 1).padStart(2, '0')}</p>
            <h3 className="mt-1 font-bold">{suite.title}</h3>
            <p className="mt-2 text-sm text-slate-600">{suite.text}</p>
          </div>
        ))}
      </div>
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
        © {new Date().getFullYear()} FinPulse Consulting · Audit with Vaswani. Sab adhikar surakshit.
      </div>
    </footer>
  </div>
);
