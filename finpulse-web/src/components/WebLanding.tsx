import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight, Briefcase, Building2, Calculator, CheckCircle2, ChevronDown, Download, FileCheck2, FileText,
  Landmark, Lock, Mail, MapPin, Menu, MessageCircle, MonitorDown, Phone, Plug, Receipt, ScrollText, ShieldCheck,
  Store, BadgeCheck, Globe2, Clock, X, type LucideIcon,
} from 'lucide-react';
import { ThemeToggle } from '@/components/ThemeToggle';

const CONTACT = {
  phone: '+91 89899 98663',
  tel: 'tel:+918989998663',
  whatsapp: 'https://wa.me/918989998663',
  email: 'sourav.vaswani01@gmail.com',
  address: 'Shiv Colony, Pimple Saudagar, PCMC, Pune 411017, Maharashtra',
  hours: 'Monday to Saturday, 10:00 AM to 7:00 PM',
};

const PRICE = 'Contact for price';

const SERVICE_GROUPS: { title: string; items: { name: string; text: string; icon: LucideIcon }[] }[] = [
  {
    title: 'Business Registration',
    items: [
      { name: 'Company Formation', text: 'Private limited company incorporation, from name approval to certificate.', icon: Building2 },
      { name: 'LLP Formation', text: 'Limited liability partnership registration with LLP agreement filing.', icon: Briefcase },
      { name: 'GST Registration', text: 'New GSTIN for proprietors, firms and companies, with document review.', icon: Receipt },
      { name: 'Shop Act Licence', text: 'Shop and establishment registration under the state Act.', icon: Store },
      { name: 'Udyam Registration', text: 'MSME (Udyam) certificate for access to government schemes and credit.', icon: BadgeCheck },
      { name: 'LEI Number', text: 'Legal Entity Identifier for high-value banking and capital market transactions.', icon: Globe2 },
    ],
  },
  {
    title: 'GST Compliance',
    items: [
      { name: 'GST Returns', text: 'Monthly and quarterly GSTR-1 and GSTR-3B filing with GSTR-2B reconciliation.', icon: FileCheck2 },
      { name: 'GST Amendments', text: 'Changes to address, partners, business activity and other registration details.', icon: FileText },
      { name: 'GST Notices', text: 'Review and reply to ASMT-10, DRC-01 and other GST notices.', icon: ScrollText },
    ],
  },
  {
    title: 'Income Tax & TDS',
    items: [
      { name: 'Income Tax Returns', text: 'ITR filing for salaried individuals, professionals, businesses and firms.', icon: Calculator },
      { name: 'TDS Returns', text: 'Quarterly 24Q and 26Q filing, challan matching and Form 16/16A.', icon: Receipt },
      { name: 'Income Tax Notices', text: 'Response to intimations, defective return and scrutiny notices.', icon: ScrollText },
    ],
  },
  {
    title: 'Corporate Compliance',
    items: [
      { name: 'Company / LLP ROC Filing', text: 'Annual returns and financial statement filing for companies and LLPs.', icon: Landmark },
      { name: 'MCA Filings', text: 'Event-based MCA forms: director changes, registered office, capital changes.', icon: FileText },
    ],
  },
];

const ALL_SERVICES = SERVICE_GROUPS.flatMap((g) => g.items.map((i) => i.name));
const SOFTWARE_PLAN = 'Software plan enquiry';

/**
 * The Audit with Vaswani suites, as shown in the desktop app (titles and descriptions match command-hub.tsx).
 * `web: true` = also runs in the browser (keep in step with WEB_ALLOWED_ROUTES in src/lib/webBuild.ts).
 */
const SOFTWARE_SUITES: { suite: string; title: string; text: string; web: boolean }[] = [
  { suite: 'Suite 01', title: 'GST & TDS Reco', text: 'Purchase register vs GSTR-2B matching (₹2 tolerance), party dispute hub and TRACES 26Q TDS reconciliation.', web: true },
  { suite: 'Suite 02', title: 'Tally Connectors', text: 'Direct connection to TallyPrime on port 9000, with real-time XML parsing and auto-detect.', web: true },
  { suite: 'Suite 03', title: 'Returns & Filing', text: '12-month return cycles and Rule 88A set-off cascade. Includes GSTR-3B and GSTR-1 working, the Nexus IMS hub, the inward 2B autopilot, the 12-month FY matrix and a returns tracker.', web: false },
  { suite: 'Suite 04', title: 'Statutory Audit', text: 'SA 530 monetary unit sampling, Form 3CD Clause 44, debtors and creditors, cash, forensic and fixed-asset audit working.', web: true },
  { suite: 'Suite 05', title: 'Income Tax', text: 'Section 115BAC new vs old regime, 25% surcharge cap and 87A rebate, with a tax computation sheet.', web: true },
  { suite: 'Suite 06', title: 'Monthly Audit', text: 'Standard firm format, maker-checker review and zero-merge Excel working papers.', web: true },
  { suite: 'Suite 07', title: 'Tally Entries Maker', text: 'Voucher import from Excel, zero-telemetry XML generator and the Port 9000 bridge.', web: true },
  { suite: 'Suite 08', title: 'Practice & WIP', text: 'Practice roster, 12-month filing tracker, financials and bank CMA credit and ratios.', web: false },
  { suite: 'Notices', title: 'Notices & Orders Suite', text: 'Track ASMT-10, DRC-01/01A and DRC-07 notices, reconcile them automatically and generate legal replies.', web: false },
];

const DESKTOP_ONLY = 'The full suite runs in the desktop app: GST portal autopilot (GSTR-2B, GSTR-1 and GSTR-3B download), 12-month filing, Tally connection, GST notice tracking and multi-PC office use.';

const STEPS = [
  { title: 'Share your documents', text: 'Send the documents on WhatsApp or email. We confirm the checklist and timeline.' },
  { title: 'We prepare and file', text: 'We prepare the application or return, share it for your approval and file it.' },
  { title: 'Acknowledgement and follow-up', text: 'You receive the acknowledgement. We track the status and remind you of due dates.' },
];

/** Add real client quotes here (with the client's consent). Blank frames show until this list has items. */
const TESTIMONIALS: { quote: string; name: string; business: string; city: string }[] = [];

/** Add real client logos here. Blank frames show until this list has items. */
const CLIENT_LOGOS: { name: string; src: string }[] = [];

const BLOG_POSTS = [
  { href: '/blog/gst-registration-documents.html', title: 'GST registration: documents checklist', text: 'The documents a proprietor, partnership firm or company needs before applying for GST registration.' },
  { href: '/blog/reply-to-gst-notice.html', title: 'How to reply to a GST notice', text: 'Read the notice, check the period and the amount, gather records and reply before the due date.' },
  { href: '/blog/udyam-registration.html', title: 'Udyam registration: benefits and steps', text: 'Who should register as an MSME, what it costs and the benefits that come with the certificate.' },
];

const FAQS = [
  { q: 'Do I need to visit your office?', a: 'No. All services are delivered online across India. Documents are shared on WhatsApp or email.' },
  { q: 'How long does a registration take?', a: 'It depends on the department. GST and Udyam registrations usually complete within a few working days of filing; company formation takes longer. We share the expected timeline before starting.' },
  { q: 'How is the fee decided?', a: 'Fees depend on the type of entity and the volume of work. Contact us with your requirement and we will share a quote. Government fees, where applicable, are charged at actuals.' },
  { q: 'Are the software tools free?', a: 'Yes. The web tools are free during early access and need no login. Paid plans with additional features will be announced later.' },
  { q: 'Is my data safe with the software tools?', a: 'Files you upload to the web tools are processed inside your browser and are not sent to our servers.' },
  { q: 'Can I cancel a service?', a: 'Yes. See the cancellation and refund policy in our Terms of Service.' },
];

const NAV = [
  { id: 'services', label: 'Services' },
  { id: 'software', label: 'Software' },
  { id: 'pricing', label: 'Pricing' },
  { id: 'blog', label: 'Blog' },
  { id: 'contact', label: 'Contact' },
];

const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Flags true once the element scrolls into view (once only). */
function useInView(threshold = 0.3) {
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') return setInView(true);
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setInView(true); io.disconnect(); }
    }, { threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);
  return { ref, inView };
}

function CountUp({ to, suffix = '' }: { to: number; suffix?: string }) {
  const { ref, inView } = useInView(0.5);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!inView) return;
    if (reducedMotion()) return setN(to);
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 1200);
      setN(Math.round(to * p));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, to]);
  return <span ref={ref}>{n}{suffix}</span>;
}

function Stat({ to, suffix = '', label, text }: { to?: number; suffix?: string; label?: string; text: string }) {
  return (
    <li className="p-6 text-center">
      <p className="text-2xl font-extrabold text-[#0B1A3A] dark:text-blue-300">{to !== undefined ? <CountUp to={to} suffix={suffix} /> : label}</p>
      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{text}</p>
    </li>
  );
}

/** Hero headline: each word fades up in turn. Static when reduced motion is on. */
function RevealWords({ text }: { text: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setOn(true));
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <>
      {text.split(' ').map((w, i) => (
        <span
          key={i}
          className={`inline-block transition-all duration-500 ease-out motion-reduce:transition-none ${on ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0 motion-reduce:translate-y-0 motion-reduce:opacity-100'}`}
          style={{ transitionDelay: `${i * 60}ms` }}
        >
          {w}&nbsp;
        </span>
      ))}
    </>
  );
}

/** A "How we work" step that brightens when it scrolls into view. */
function Step({ i, title, text }: { i: number; title: string; text: string }) {
  const { ref, inView } = useInView(0.6);
  return (
    <li>
      <div ref={ref} className={`flex gap-4 transition-opacity duration-500 motion-reduce:transition-none ${inView ? 'opacity-100' : 'opacity-40'}`}>
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-600 font-bold text-white shadow-md shadow-amber-600/30 dark:bg-amber-500 dark:text-slate-950">{i + 1}</span>
        <div>
          <h3 className="font-bold">{title}</h3>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{text}</p>
        </div>
      </div>
    </li>
  );
}

/** Quick GST estimate: tax and total on a base amount. General arithmetic only (no cess or special rates). */
function GstCalc() {
  const [amount, setAmount] = useState('');
  const [rate, setRate] = useState('18');
  const base = Number(amount);
  const tax = base > 0 ? (base * Number(rate)) / 100 : 0;
  const inr = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return (
    <div className={card}>
      <h3 className="font-bold">GST estimate</h3>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <label className="block text-sm font-medium">Amount (₹)<input type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} className={field} /></label>
        <label className="block text-sm font-medium">GST rate<select value={rate} onChange={(e) => setRate(e.target.value)} className={field}>
          {['5', '12', '18', '28'].map((r) => <option key={r} value={r}>{r}%</option>)}
        </select></label>
      </div>
      <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">GST: <strong className="text-slate-900 dark:text-slate-100">₹{inr(tax)}</strong> · Total: <strong className="text-slate-900 dark:text-slate-100">₹{inr(base > 0 ? base + tax : 0)}</strong></p>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">General estimate. Does not cover cess or special rates.</p>
    </div>
  );
}

/** Hero preview: a sample GST reconciliation summary. Illustrative figures, not client data. */
function ReconPreview() {
  const rows = [
    { label: 'Invoices matched', value: '248', tone: 'text-emerald-600' },
    { label: 'Mismatches in GSTR-2B', value: '6', tone: 'text-amber-700 dark:text-amber-400' },
    { label: 'ITC at risk', value: '₹18,400', tone: 'text-red-600' },
  ];
  return (
    <figure aria-label="Sample GST reconciliation preview" className="rounded-3xl border border-white/10 bg-white p-6 shadow-2xl shadow-black/30 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between">
        <p className="text-sm font-bold text-slate-900 dark:text-slate-100">GST Reconciliation</p>
        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">Sample</span>
      </div>
      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Purchase register vs GSTR-2B</p>
      <ul className="mt-5">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center justify-between border-b border-slate-100 py-3 text-sm last:border-0 dark:border-slate-800">
            <span className="text-slate-600 dark:text-slate-400">{r.label}</span>
            <span className={`font-bold ${r.tone}`}>{r.value}</span>
          </li>
        ))}
      </ul>
      <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="img" aria-label="About 97 percent of invoices matched">
        <div className="h-full w-[97%] rounded-full bg-[#0B1A3A] dark:bg-blue-300" />
      </div>
      <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">About 97% matched</p>
    </figure>
  );
}

// Shared styles. Light bands use card/section; the navy band uses the dark variants.
const card = 'rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800 dark:bg-slate-900';
const darkCard = 'rounded-3xl border border-white/10 bg-white/5 p-6 text-white backdrop-blur';
const section = 'mx-auto max-w-6xl scroll-mt-24 px-4 py-20 sm:px-6 md:py-24';
const eyebrow = 'mb-3 text-xs font-bold uppercase tracking-[0.2em] text-amber-700 dark:text-amber-400';
const h2 = 'text-3xl font-extrabold tracking-tight text-[#0B1A3A] md:text-4xl dark:text-slate-100';
const lead = 'mt-3 max-w-2xl text-base text-slate-600 dark:text-slate-400';
const band = 'bg-white dark:bg-slate-950';
const bandAlt = 'bg-slate-50 dark:bg-slate-900/60';
const btnPrimary = 'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B1A3A] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors duration-150 hover:bg-[#13295B] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-300 dark:bg-blue-300 dark:text-slate-950 dark:hover:bg-blue-200';
const btnAccent = 'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-amber-600/25 transition-colors duration-150 hover:bg-amber-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400';
const btnOutline = 'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors duration-150 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-300 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800';
const btnGhost = 'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/25 px-5 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300';
const field = 'mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 focus:border-[#0B1A3A] focus:outline-none focus:ring-2 focus:ring-blue-300 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';

interface WebLandingProps {
  onEnter: () => void;
}

/**
 * Public landing page for the web build (finpulse.co.in).
 * FinPulse Consulting offers registration and compliance services; Audit with Vaswani is the software.
 */
export const WebLanding = ({ onEnter }: WebLandingProps) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [pricingTab, setPricingTab] = useState<'services' | 'software'>('services');
  const [service, setService] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');

  const enquire = (name: string) => {
    setService(name);
    goTo('contact');
  };

  const navClick = (id: string) => {
    setMenuOpen(false);
    goTo(id);
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
    if (!data.name?.trim()) return setError('Please enter your name.');
    if (!/^[+\d][\d\s-]{9,14}$/.test(data.phone?.trim() ?? '')) return setError('Please enter a valid phone number.');
    if (data.email && !/^\S+@\S+\.\S+$/.test(data.email)) return setError('Please enter a valid email address.');
    setError('');
    setStatus('sending');
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error(String(res.status));
      setStatus('sent');
      form.reset();
      setService('');
    } catch {
      setStatus('error');
    }
  };

  return (
    <div className="min-h-screen bg-white pb-16 text-slate-900 dark:bg-slate-950 dark:text-slate-100 md:pb-0">
      <a href="#main" onClick={(e) => { e.preventDefault(); goTo('main'); }} className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-slate-900">
        Skip to content
      </a>

      {/* Header: navy bar */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0B1A3A]/95 text-white backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <img src="/logo.png" alt="FinPulse logo" className="h-8 w-auto rounded bg-white/95 p-0.5" />
            <div className="leading-tight">
              <span className="block text-lg font-extrabold tracking-tight">FinPulse</span>
              <span className="block text-[11px] font-semibold text-white/60">Consulting · Audit with Vaswani</span>
            </div>
          </div>
          <nav aria-label="Main" className="hidden items-center gap-1 lg:flex">
            {NAV.map((n) => (
              <button key={n.id} onClick={() => navClick(n.id)} className="cursor-pointer rounded-lg px-3 py-2 text-sm font-medium text-white/80 transition-colors hover:bg-white/10 hover:text-white">
                {n.label}
              </button>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <button onClick={onEnter} className={`${btnAccent} hidden sm:inline-flex`}>Open Web Tools</button>
            <button
              onClick={() => setMenuOpen((o) => !o)}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border border-white/20 lg:hidden"
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {menuOpen && (
          <nav aria-label="Mobile" className="border-t border-white/10 bg-[#0B1A3A] px-4 py-3 lg:hidden">
            {NAV.map((n) => (
              <button key={n.id} onClick={() => navClick(n.id)} className="block min-h-11 w-full cursor-pointer rounded-lg px-3 text-left text-base font-medium text-white/90 hover:bg-white/10">
                {n.label}
              </button>
            ))}
            <button onClick={onEnter} className={`${btnAccent} mt-2 w-full`}>Open Web Tools</button>
          </nav>
        )}
      </header>

      <main id="main">
        {/* Hero: full-bleed navy */}
        <section className="relative overflow-hidden bg-[#0B1A3A] text-white">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_80%_10%,rgba(59,130,246,0.28),transparent_45%),radial-gradient(circle_at_0%_100%,rgba(217,119,6,0.18),transparent_40%)]" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 pb-28 pt-16 sm:px-6 md:grid-cols-2 md:pb-32 md:pt-24">
            <div>
              <p className={`${eyebrow} text-amber-400`}>Serving clients across India, online</p>
              <h1 className="text-4xl font-extrabold leading-[1.1] tracking-tight md:text-5xl">
                <RevealWords text="Business registration, tax compliance and professional software, in one place." />
              </h1>
              <p className="mt-6 max-w-xl text-base leading-relaxed text-white/75 md:text-lg">
                FinPulse Consulting handles registrations, GST, income tax, TDS and ROC compliance for businesses, and offers browser-based
                reconciliation and audit tools for CA, CS and CMA professionals.
              </p>
              <div className="mt-10 grid gap-4 sm:grid-cols-2">
                <div className={`${darkCard} flex flex-col`}>
                  <p className="text-xs font-bold uppercase tracking-widest text-amber-400">For Businesses</p>
                  <h2 className="mt-2 text-lg font-bold">Registration and compliance, handled end to end</h2>
                  <p className="mt-2 flex-1 text-sm text-white/70">Company and LLP formation, GST, income tax, TDS, ROC filings and notice replies.</p>
                  <button onClick={() => goTo('services')} className={`${btnAccent} mt-6 w-full sm:w-auto sm:self-start`}>
                    Explore Services <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
                <div className={`${darkCard} flex flex-col`}>
                  <p className="text-xs font-bold uppercase tracking-widest text-blue-300">For Professionals</p>
                  <h2 className="mt-2 text-lg font-bold">Reconciliation, audit and Tally tools in your browser</h2>
                  <p className="mt-2 flex-1 text-sm text-white/70">Free during early access. No installation and no login required.</p>
                  <button onClick={onEnter} className={`${btnGhost} mt-6 w-full sm:w-auto sm:self-start`}>
                    Open Web Tools <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
            <div className="md:pl-4">
              <ReconPreview />
            </div>
          </div>
        </section>

        {/* Stats: card that overlaps the hero */}
        <section aria-label="Highlights" className="relative z-10 mx-auto -mt-16 max-w-5xl px-4 sm:px-6">
          <ul className="grid grid-cols-2 divide-x divide-y divide-slate-200 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10 md:grid-cols-4 md:divide-y-0 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            <Stat to={2} suffix="+" text="years of experience" />
            <Stat to={ALL_SERVICES.length} text="services offered" />
            <Stat label="Pan-India" text="online service delivery" />
            <Stat label="Your device" text="software data stays with you" />
          </ul>
        </section>

        {/* Why FinPulse */}
        <section aria-labelledby="why" className={band}>
          <div className={section}>
            <p className={eyebrow}>Why FinPulse</p>
            <h2 id="why" className={h2}>Work you can check, at your pace</h2>
            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {[
                { icon: ShieldCheck, title: 'You approve before filing', text: 'Every application or return is shared with you for approval before it is submitted.' },
                { icon: Clock, title: 'Clear timelines', text: 'We confirm the steps, documents and fee before any work starts.' },
                { icon: Lock, title: 'Private by design', text: 'Software files are processed in your browser and are not sent to our servers.' },
              ].map((w) => (
                <div key={w.title} className={card}>
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0B1A3A]/5 text-[#0B1A3A] dark:bg-blue-300/10 dark:text-blue-300">
                    <w.icon className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <h3 className="mt-5 font-bold">{w.title}</h3>
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{w.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Services */}
        <section id="services" aria-labelledby="services-title" className={bandAlt}>
          <div className={section}>
            <p className={eyebrow}>Services</p>
            <h2 id="services-title" className={h2}>Our Services</h2>
            <p className={lead}>Registration, return filing and compliance services for proprietors, firms, LLPs and companies.</p>
            {SERVICE_GROUPS.map((g) => (
              <div key={g.title} className="mt-12">
                <h3 className="mb-5 text-xs font-bold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">{g.title}</h3>
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {g.items.map((s) => (
                    <div key={s.name} className={`${card} flex flex-col`}>
                      <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#0B1A3A] text-white dark:bg-blue-300 dark:text-slate-950">
                        <s.icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <h4 className="mt-4 font-bold">{s.name}</h4>
                      <p className="mt-1 flex-1 text-sm text-slate-600 dark:text-slate-400">{s.text}</p>
                      <div className="mt-5 flex items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                        <span className="text-sm font-semibold text-amber-700 dark:text-amber-400">{PRICE}</span>
                        <button onClick={() => enquire(s.name)} className="min-h-11 cursor-pointer rounded-lg px-3 text-sm font-semibold text-[#0B1A3A] hover:bg-slate-100 dark:text-blue-300 dark:hover:bg-slate-800" aria-label={`Enquire about ${s.name}`}>
                          Enquire
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* How we work */}
        <section aria-labelledby="how" className={band}>
          <div className={section}>
            <p className={eyebrow}>Process</p>
            <h2 id="how" className={h2}>How we work</h2>
            <ol className="mt-12 grid gap-10 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <Step key={s.title} i={i} title={s.title} text={s.text} />
              ))}
            </ol>
          </div>
        </section>

        {/* Software as a Service: navy band */}
        <section id="software" aria-labelledby="software-title" className="bg-[#0B1A3A] text-white">
          <div className={section}>
            <p className={`${eyebrow} text-amber-400`}>Software as a Service</p>
            <h2 id="software-title" className="text-3xl font-extrabold tracking-tight md:text-4xl">Audit with Vaswani</h2>
            <p className="mt-3 max-w-2xl text-base text-white/70">
              Tools for CA, CS, CMA and finance professionals. Upload your files, review the results and export Excel reports.
              Free during early access.
            </p>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {SOFTWARE_SUITES.map((s) => (
                <div key={s.title} className={darkCard}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold uppercase tracking-widest text-amber-400">{s.suite}</p>
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${s.web ? 'bg-emerald-400/15 text-emerald-300' : 'bg-white/10 text-white/70'}`}>
                      {s.web ? 'Partly on web' : 'Desktop only'}
                    </span>
                  </div>
                  <h3 className="mt-2 font-bold">{s.title}</h3>
                  <p className="mt-2 text-sm text-white/75">{s.text}</p>
                </div>
              ))}
            </div>
            <button onClick={onEnter} className={`${btnAccent} mt-10 w-full sm:w-auto`}>Open Web Tools <ArrowRight className="h-4 w-4" /></button>

            <div className="mt-16 grid gap-5 lg:grid-cols-2">
              <div className={darkCard}>
                <Plug className="h-7 w-7 text-blue-300" aria-hidden="true" />
                <h3 className="mt-3 text-lg font-bold">FinPulse Tally Bridge</h3>
                <p className="mt-2 text-sm text-white/70">
                  A browser cannot reach TallyPrime on your computer by itself. This small Chrome/Edge extension connects finpulse.co.in
                  to your own Tally (port 9000) only. No data goes anywhere else.
                </p>
                <ol className="mt-4 list-decimal space-y-1.5 pl-5 text-sm text-white/80">
                  <li>Download the zip and extract it to a folder.</li>
                  <li>Open <code className="rounded bg-white/10 px-1">chrome://extensions</code> and turn on <strong>Developer mode</strong>.</li>
                  <li>Click <strong>Load unpacked</strong> and select the extracted folder.</li>
                  <li>Start TallyPrime with Tally as Server on port 9000 (F12 → Advanced) and reload this page.</li>
                </ol>
                <a href="/finpulse-tally-bridge.zip" download className={`${btnGhost} mt-5`}>
                  <Download className="h-4 w-4" /> Download extension
                </a>
              </div>
              <div className="grid gap-5">
                <div className={darkCard}>
                  <Lock className="h-7 w-7 text-emerald-400" aria-hidden="true" />
                  <h3 className="mt-3 text-lg font-bold">Your data stays on your device</h3>
                  <p className="mt-2 text-sm text-white/70">
                    Uploaded files are processed in your browser and are not sent to our servers. Saved work goes to a folder you choose
                    (Chrome/Edge) or stays in your browser's storage.
                  </p>
                </div>
                <div className={darkCard}>
                  <MonitorDown className="h-7 w-7 text-blue-300" aria-hidden="true" />
                  <h3 className="mt-3 text-lg font-bold">Desktop application</h3>
                  <p className="mt-2 text-sm text-white/70"><strong className="text-white">Desktop only:</strong> {DESKTOP_ONLY}</p>
                  <button disabled className="mt-4 inline-flex min-h-11 cursor-not-allowed items-center gap-2 rounded-xl bg-white/10 px-5 text-sm font-semibold text-white/50">
                    <Download className="h-4 w-4" /> Download coming soon
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Quick start */}
        <section aria-labelledby="quick" className={bandAlt}>
          <div className={section}>
            <p className={eyebrow}>Quick start</p>
            <h2 id="quick" className={h2}>Try a tool or get a quote</h2>
            <div className="mt-10 grid gap-5 md:grid-cols-3">
              <div className={card}>
                <h3 className="font-bold">Income Tax</h3>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Compare the old and new tax regime and check your deductions in the web calculator.</p>
                <button onClick={onEnter} className={`${btnOutline} mt-5 w-full`}>Open Income Tax Calculator</button>
              </div>
              <GstCalc />
              <div className={card}>
                <h3 className="font-bold">Company Formation</h3>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Private limited company or LLP, from name approval to certificate. Share your details and we will confirm the steps and fee.</p>
                <button onClick={() => enquire('Company Formation')} className={`${btnPrimary} mt-5 w-full`}>Enquire now</button>
              </div>
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" aria-labelledby="pricing-title" className={band}>
          <div className={section}>
            <p className={eyebrow}>Pricing</p>
            <h2 id="pricing-title" className={h2}>Simple, transparent pricing</h2>
            <div role="tablist" aria-label="Pricing" className="mt-8 inline-flex rounded-xl border border-slate-300 p-1 dark:border-slate-700">
              {(['services', 'software'] as const).map((t) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={pricingTab === t}
                  onClick={() => setPricingTab(t)}
                  className={`min-h-10 cursor-pointer rounded-lg px-5 text-sm font-semibold capitalize transition-colors ${pricingTab === t ? 'bg-[#0B1A3A] text-white dark:bg-blue-300 dark:text-slate-950' : 'text-slate-700 dark:text-slate-300'}`}
                >
                  {t}
                </button>
              ))}
            </div>
            {pricingTab === 'services' ? (
              <div role="tabpanel" className="mt-6 overflow-x-auto rounded-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <table className="w-full min-w-[480px] text-left text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-800">
                    <tr><th className="px-5 py-3 font-semibold">Service</th><th className="px-5 py-3 font-semibold">Category</th><th className="px-5 py-3 font-semibold">Fee</th></tr>
                  </thead>
                  <tbody>
                    {SERVICE_GROUPS.flatMap((g) => g.items.map((s) => (
                      <tr key={s.name} className="border-t border-slate-200 dark:border-slate-800">
                        <td className="px-5 py-3 font-medium">{s.name}</td>
                        <td className="px-5 py-3 text-slate-600 dark:text-slate-400">{g.title}</td>
                        <td className="px-5 py-3 font-semibold text-amber-700 dark:text-amber-400">{PRICE}</td>
                      </tr>
                    )))}
                  </tbody>
                </table>
                <p className="border-t border-slate-200 px-5 py-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">Government fees, where applicable, are charged at actuals.</p>
              </div>
            ) : (
              <div role="tabpanel" className="mt-6 grid gap-5 md:grid-cols-2">
                <div className="rounded-3xl border-2 border-[#0B1A3A] bg-white p-7 shadow-lg dark:border-blue-300 dark:bg-slate-900">
                  <p className="text-xs font-bold uppercase tracking-widest text-amber-700 dark:text-amber-400">Early access</p>
                  <h3 className="mt-2 text-xl font-bold">Free</h3>
                  <p className="mt-1 text-4xl font-extrabold">₹0</p>
                  <ul className="mt-5 space-y-2 text-sm text-slate-600 dark:text-slate-400">
                    {['All web tools', 'No login required', 'Excel and PDF exports', 'Tally Bridge extension'].map((f) => (
                      <li key={f} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />{f}</li>
                    ))}
                  </ul>
                  <button onClick={onEnter} className={`${btnPrimary} mt-7 w-full`}>Open Web Tools</button>
                </div>
                <div className={card}>
                  <p className="text-xs font-bold uppercase tracking-widest text-amber-700 dark:text-amber-400">Coming soon</p>
                  <h3 className="mt-2 text-xl font-bold">Professional</h3>
                  <p className="mt-1 text-4xl font-extrabold">{PRICE}</p>
                  <ul className="mt-5 space-y-2 text-sm text-slate-600 dark:text-slate-400">
                    {['Everything in Free', 'Desktop application', 'Priority support', 'Multi-user office setup'].map((f) => (
                      <li key={f} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />{f}</li>
                    ))}
                  </ul>
                  <button onClick={() => enquire(SOFTWARE_PLAN)} className={`${btnOutline} mt-7 w-full`}>Notify me</button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Clients: blank frames until real logos are added */}
        <section aria-labelledby="clients" className={bandAlt}>
          <div className={section}>
            <p className={eyebrow}>Clients</p>
            <h2 id="clients" className={h2}>Our clients</h2>
            <div className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-6">
              {(CLIENT_LOGOS.length ? CLIENT_LOGOS : Array.from({ length: 6 }, () => null)).map((c, i) => (
                <div key={c ? c.name : i} aria-hidden="true" className="flex h-24 items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
                  {c && <img src={c.src} alt="" className="max-h-12 w-auto object-contain" />}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Testimonials: blank frames until real client quotes are added */}
        <section aria-labelledby="testimonials" className={band}>
          <div className={section}>
            <p className={eyebrow}>Testimonials</p>
            <h2 id="testimonials" className={h2}>What our clients say</h2>
            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {(TESTIMONIALS.length ? TESTIMONIALS : [null, null, null]).map((t, i) =>
                t ? (
                  <figure key={t.name} className={card}>
                    <blockquote className="text-sm text-slate-700 dark:text-slate-300">“{t.quote}”</blockquote>
                    <figcaption className="mt-5 text-sm">
                      <span className="font-bold">{t.name}</span>
                      <span className="block text-slate-600 dark:text-slate-400">{t.business}, {t.city}</span>
                    </figcaption>
                  </figure>
                ) : (
                  <div key={i} aria-hidden="true" className="min-h-48 rounded-3xl border border-dashed border-slate-300 dark:border-slate-700" />
                ),
              )}
            </div>
          </div>
        </section>

        {/* Blog */}
        <section id="blog" aria-labelledby="blog-title" className={bandAlt}>
          <div className={section}>
            <p className={eyebrow}>Insights</p>
            <h2 id="blog-title" className={h2}>From our blog</h2>
            <p className={lead}>Short guides on registration and compliance.</p>
            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {BLOG_POSTS.map((p) => (
                <a key={p.href} href={p.href} className={`${card} group flex flex-col focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-300`}>
                  <h3 className="font-bold group-hover:text-amber-700 dark:group-hover:text-amber-400">{p.title}</h3>
                  <p className="mt-2 flex-1 text-sm text-slate-600 dark:text-slate-400">{p.text}</p>
                  <span className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-[#0B1A3A] dark:text-blue-300">Read article <ArrowRight className="h-4 w-4" /></span>
                </a>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section aria-labelledby="faq" className={band}>
          <div className={section}>
            <p className={eyebrow}>FAQ</p>
            <h2 id="faq" className={h2}>Frequently asked questions</h2>
            <div className="mt-10 grid gap-4 md:grid-cols-2">
              {FAQS.map((f) => (
                <details key={f.q} className={`${card} group p-0 hover:translate-y-0`}>
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 p-5 font-semibold">
                    {f.q}
                    <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <p className="px-5 pb-5 text-sm text-slate-600 dark:text-slate-400">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Contact */}
        <section id="contact" aria-labelledby="contact-title" className={bandAlt}>
          <div className={section}>
            <p className={eyebrow}>Contact</p>
            <h2 id="contact-title" className={h2}>Contact us</h2>
            <p className={lead}>Tell us what you need. We usually reply within one working day.</p>
            <div className="mt-10 grid gap-6 lg:grid-cols-5">
              <form onSubmit={submit} noValidate className={`${card} hover:translate-y-0 lg:col-span-3`}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-medium">Full name *<input name="name" autoComplete="name" required className={field} /></label>
                  <label className="block text-sm font-medium">Phone *<input name="phone" type="tel" autoComplete="tel" inputMode="tel" required className={field} /></label>
                  <label className="block text-sm font-medium">Email<input name="email" type="email" autoComplete="email" className={field} /></label>
                  <label className="block text-sm font-medium">Service
                    <select name="service" value={service} onChange={(e) => setService(e.target.value)} className={field}>
                      <option value="">Select a service</option>
                      {ALL_SERVICES.map((s) => <option key={s}>{s}</option>)}
                      <option>{SOFTWARE_PLAN}</option>
                      <option>Other</option>
                    </select>
                  </label>
                </div>
                <label className="mt-4 block text-sm font-medium">Message<textarea name="message" rows={4} maxLength={2000} className={field} /></label>
                {/* Honeypot: hidden from people, bots fill it */}
                <input name="company_website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
                {error && <p role="alert" className="mt-3 text-sm font-medium text-red-600">{error}</p>}
                {status === 'sent' && <p role="status" className="mt-3 text-sm font-medium text-emerald-600">Thank you. Your enquiry has been sent and we will contact you shortly.</p>}
                {status === 'error' && <p role="alert" className="mt-3 text-sm font-medium text-red-600">The enquiry could not be sent. Please call or WhatsApp us at {CONTACT.phone}.</p>}
                <button type="submit" disabled={status === 'sending'} className={`${btnAccent} mt-6 w-full sm:w-auto disabled:cursor-wait disabled:opacity-70`}>
                  {status === 'sending' ? 'Sending…' : 'Send enquiry'}
                </button>
              </form>
              <address className={`${card} not-italic hover:translate-y-0 lg:col-span-2`}>
                <ul className="space-y-4 text-sm">
                  <li><a href={CONTACT.tel} className="flex min-h-11 items-center gap-3 hover:text-[#0B1A3A] dark:hover:text-blue-300"><Phone className="h-5 w-5 shrink-0 text-[#0B1A3A] dark:text-blue-300" aria-hidden="true" />{CONTACT.phone}</a></li>
                  <li><a href={CONTACT.whatsapp} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-3 hover:text-[#0B1A3A] dark:hover:text-blue-300"><MessageCircle className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />WhatsApp {CONTACT.phone}</a></li>
                  <li><a href={`mailto:${CONTACT.email}`} className="flex min-h-11 items-center gap-3 break-all hover:text-[#0B1A3A] dark:hover:text-blue-300"><Mail className="h-5 w-5 shrink-0 text-[#0B1A3A] dark:text-blue-300" aria-hidden="true" />{CONTACT.email}</a></li>
                  <li className="flex gap-3"><MapPin className="h-5 w-5 shrink-0 text-[#0B1A3A] dark:text-blue-300" aria-hidden="true" />{CONTACT.address}</li>
                  <li className="flex gap-3"><Clock className="h-5 w-5 shrink-0 text-[#0B1A3A] dark:text-blue-300" aria-hidden="true" />{CONTACT.hours}</li>
                  <li className="flex gap-3"><ShieldCheck className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />Services delivered online across India.</li>
                </ul>
              </address>
            </div>
          </div>
        </section>
      </main>

      {/* Footer: navy */}
      <footer className="bg-[#0B1A3A] text-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 text-sm sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
          <div>
            <p className="font-bold">FinPulse Consulting</p>
            <p className="mt-2 text-white/70">{CONTACT.address}</p>
          </div>
          <div>
            <p className="font-bold">Services</p>
            <ul className="mt-2 space-y-1 text-white/70">{SERVICE_GROUPS.map((g) => <li key={g.title}>{g.title}</li>)}</ul>
          </div>
          <div>
            <p className="font-bold">Software</p>
            <ul className="mt-2 space-y-1 text-white/70">
              <li><button onClick={onEnter} className="cursor-pointer hover:text-white hover:underline">Open Web Tools</button></li>
              <li><a href="/finpulse-tally-bridge.zip" download className="hover:text-white hover:underline">Tally Bridge extension</a></li>
            </ul>
          </div>
          <div>
            <p className="font-bold">Company</p>
            <ul className="mt-2 space-y-1 text-white/70">
              <li><a href="/blog/" className="hover:text-white hover:underline">Blog</a></li>
              <li><a href="/terms.html" className="hover:text-white hover:underline">Terms of Service</a></li>
              <li><a href="/privacy.html" className="hover:text-white hover:underline">Privacy Policy</a></li>
            </ul>
          </div>
        </div>
        <p className="border-t border-white/10 px-4 py-5 text-center text-xs text-white/60">
          © {new Date().getFullYear()} FinPulse Consulting · Audit with Vaswani. All rights reserved.
        </p>
      </footer>

      {/* Mobile contact bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-2 border-t border-slate-200 bg-white md:hidden dark:border-slate-800 dark:bg-slate-950">
        <a href={CONTACT.whatsapp} target="_blank" rel="noopener noreferrer" className="flex h-14 items-center justify-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
          <MessageCircle className="h-5 w-5" aria-hidden="true" /> WhatsApp
        </a>
        <a href={CONTACT.tel} className="flex h-14 items-center justify-center gap-2 border-l border-slate-200 text-sm font-semibold text-[#0B1A3A] dark:border-slate-800 dark:text-blue-300">
          <Phone className="h-5 w-5" aria-hidden="true" /> Call
        </a>
      </div>
    </div>
  );
};
