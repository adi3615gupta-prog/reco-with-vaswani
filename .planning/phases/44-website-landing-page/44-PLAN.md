# Phase 44 — Website Landing Page (finpulse.co.in)

Status: PLANNED (awaiting content: prices, contact details, testimonials, blog topics — see section 11)
Scope: `finpulse-web/` only (website). Desktop app landing (`src/pages/LandingPage.tsx`) is not touched.
Main file: `finpulse-web/src/components/WebLanding.tsx` (rewrite). No new npm dependencies (`next-themes` and Tailwind `darkMode: ["class"]` already exist).

## 1. Goal

One public page for two audiences:

| Audience | What they want | Page outcome |
|---|---|---|
| Businesses, startups and individuals | Registration, returns, compliance and notice work done for them | See services and prices, contact FinPulse Consulting |
| CA, CS, CMA and finance professionals | Software for reconciliation, audit and Tally work | Open the web tools (free today, paid plans later) |

Success: both paths reachable from the first screen at 375px and 1440px; professional English copy; light and dark mode; enquiry form delivers to the owner's inbox; Lighthouse accessibility 95+.

## 2. Copy rules

- Professional, corporate, plain English. No Hinglish, no exclamation marks.
- Owner is not a Chartered Accountant. Never write "CA services", "CA firm" or "Chartered Accountancy". CA / CS / CMA appear only as the audience of the software.
- Services are offered by **FinPulse Consulting**. Software is **Audit with Vaswani** by FinPulse.
- Testimonials must be real (name, business, city, written consent). No invented reviews.
- Prices are "Starting from ₹X" plus "Government fees extra" where applicable.

## 3. Services (final list from owner)

| Group | Services |
|---|---|
| Business Registration | Company Formation · LLP Formation · GST Registration · Shop Act Licence · Udyam (MSME) Registration · LEI Number |
| GST Compliance | GST Returns · GST Amendments · GST Notices |
| Income Tax & TDS | Income Tax Returns · TDS Returns · Income Tax Notices |
| Corporate Compliance | Company / LLP ROC Filings · MCA Filings |
| Software as a Service | Audit with Vaswani web tools · Desktop application (see section 5) |

Each service card: Lucide icon, title, one-line description, "Starting from ₹X", "Enquire" button (pre-fills the enquiry form / WhatsApp message with the service name).

## 4. Page structure (top to bottom)

1. **Header** — logo, nav (Services, Software, Pricing, Blog, Contact), theme toggle (sun/moon), primary button "Open Web Tools".
2. **Hero (split)** — H1 + sub; two cards: "For Businesses → Explore Services" and "For Professionals → Open Web Tools".
3. **Trust strip** — 4 factual points (e.g. years of experience, clients served, filings completed, "Data stays on your device").
4. **Services** `#services` — 4 groups from section 3, cards with price and Enquire.
5. **How we work** — 3 steps: Share documents → We prepare and file → Acknowledgement and follow-up.
6. **Software as a Service** `#software` — the 8 web modules grouped (GST & TDS · Audit · Reporting & CMA · Tally), Tally Bridge download, desktop app ("Download coming soon"), privacy assurance.
7. **Pricing** `#pricing` — two tabs: "Services" (table of starting prices) and "Software" (Free plan today; "Professional" plan marked "Coming soon").
8. **Testimonials** — 3 real quotes; carousel not used (static grid).
9. **Blog** `#blog` — latest 3 articles (title, date, 1-line summary, "Read article").
10. **FAQ** — 6 questions (documents needed, timelines, data safety, software pricing, refunds, service areas). Native `<details>` elements.
11. **Contact** `#contact` — enquiry form + phone, WhatsApp, email, address, office hours, Google Maps link.
12. **Footer** — services list, software links, blog, privacy policy, terms, © FinPulse Consulting.

## 5. Software as a Service

- Today: web tools are free and need no login. Page says "Free during early access".
- Later: paid plans. Pricing tab shows a "Professional — Coming soon" card with a "Notify me" button that uses the same enquiry form (subject "Software plan interest"). No login, payment or plan logic is built in this phase.

## 6. Layout — Laptop (≥1024px)

```
┌──────────────────────────────────────────────────────────────────────┐
│ [logo] FinPulse   Services Software Pricing Blog Contact  ☾ [Open Web Tools] │ sticky
├──────────────────────────────────────────────────────────────────────┤
│   Business registration, tax compliance and professional software.   │  H1 48px
│   ┌──────── For Businesses ────────┐  ┌──────── For Professionals ───────┐ │
│   │ Registration, GST, ITR, ROC    │  │ Reconciliation, audit and Tally  │ │
│   │ [Explore Services →]           │  │ tools. Free. [Open Web Tools →]  │ │
│   └────────────────────────────────┘  └──────────────────────────────────┘ │
├──────────────────────────────────────────────────────────────────────┤
│  [stat] [stat] [stat] [stat]                                          │ 4 columns
├──────────────────────────────────────────────────────────────────────┤
│  Services: group title, then 3-column card grid per group             │
├──────────────────────────────────────────────────────────────────────┤
│  How we work: ① ──── ② ──── ③                                         │
├──────────────────────────────────────────────────────────────────────┤
│  Software: 4 tool groups (4 columns) │ Tally Bridge + Desktop (2 cols) │
├──────────────────────────────────────────────────────────────────────┤
│  Pricing: [Services | Software] tabs, table / 2 plan cards           │
│  Testimonials: 3 columns   │   Blog: 3 cards                          │
│  FAQ: 2 columns of <details>                                          │
├──────────────────────────────────────────────────────────────────────┤
│  Contact: enquiry form (left)  │  phone, WhatsApp, email, address     │
│  Footer: 4 link columns                                               │
└──────────────────────────────────────────────────────────────────────┘
```

Content width `max-w-6xl`; section padding `py-20`; H1 48px, H2 30px, body 16px.

## 7. Layout — Mobile (<768px, designed at 375px)

```
┌───────────────────────────┐
│ [logo] FinPulse   ☾  [☰]  │ sticky 56px; menu = nav links + Open Web Tools
├───────────────────────────┤
│ H1 32px, left-aligned     │
│ [For Businesses card]     │ full width, 48px buttons
│ [For Professionals card]  │
├───────────────────────────┤
│ stats 2×2                 │
├───────────────────────────┤
│ Services: group headings, │
│ 1 card per row            │ 2 per row from 640px
├───────────────────────────┤
│ How we work: vertical     │
│ Software: stacked groups  │
│ Pricing: tabs, table      │ table scrolls inside its own box, not the page
│ Testimonials: stacked     │
│ Blog: stacked cards       │
│ FAQ: accordion            │
│ Contact: form, then info  │
│ Footer: stacked links     │
└───────────────────────────┘
│ [WhatsApp]  [Call]        │ sticky bottom bar, mobile only, 56px
```

Tablet (768–1023px): 2-column grids, hero cards side by side, no bottom bar. Touch targets ≥ 44px, no page-level horizontal scroll at 375px.

## 8. Visual design (ui-ux-pro-max: Trust & Authority + Conversion, Accessible & Ethical, motion 3/10)

| Token | Light | Dark | Use |
|---|---|---|---|
| Primary | `#1E3A8A` navy | `#93C5FD` | Accents, primary buttons |
| Accent | `#B45309` amber | `#F59E0B` | One highlight per screen ("Explore Services", price) |
| Background | `#F8FAFC` | `#0B1220` | Page |
| Card | `#FFFFFF` / border `#CBD5E1` | `#111A2E` / border `#1E293B` | Cards |
| Text | `#0F172A` / muted `#475569` | `#E2E8F0` / muted `#94A3B8` | Body / secondary |

- Dark mode: `next-themes` (`attribute="class"`), toggle in header, default = system preference. Every colour class gets a `dark:` pair.
- Font: current project sans font. Icons: Lucide only, no emojis.
- Motion: CSS hover/focus transitions 150–200ms; respect `prefers-reduced-motion`. No GSAP, no auto-playing carousel.
- Accessibility: contrast ≥ 4.5:1 in both themes, visible focus ring, skip link, one `<h1>`, labelled form fields with inline errors.

## 9. Technical decisions

| Item | Decision | Why |
|---|---|---|
| Blog | Static HTML files in `finpulse-web/public/blog/` (like `privacy.html`), one shared CSS; landing lists them from a small array | App uses hash routing (`#/…`), which search engines do not index. Plain HTML pages rank and need no new library. |
| Enquiry form | Cloudflare Pages Function `functions/api/contact.ts` that emails the owner (provider decided in Q4) | Site deploys on Cloudflare Pages (Phase 46); keeps form data off third-party form sites. Honeypot field + server-side validation for spam. |
| WhatsApp / Call | `https://wa.me/<number>?text=<service>` and `tel:` links | No backend needed. |
| Pricing data | One array in `WebLanding.tsx` | Owner edits one place. |
| Testimonials | One array; section hidden when empty | Never ship placeholders as real reviews. |
| Terms page | Static `public/terms.html` | Needed once prices and refunds are shown. |

## 10. Tasks

1. Owner supplies content (section 11).
2. Rewrite `WebLanding.tsx`: sections 4–8, data arrays at the top.
3. Wrap the web landing in `ThemeProvider` (`next-themes`); add theme toggle.
4. Add `functions/api/contact.ts` + form with validation, honeypot, success/error states.
5. Add `public/blog/` (index + 3 articles) and `public/terms.html`; update `public/sitemap.xml`.
6. Vitest: H1, both CTAs, `onEnter` fires, form validation errors, testimonials hidden when array empty.
7. Verify: `npx tsc --noEmit`, `npm test`, `npm run build`; widths 375 / 768 / 1440 in light and dark.
8. `/ponytail-review`, ui-ux-pro-max pre-delivery checklist, update `.planning/STATE.md` and `ROADMAP.md` (Phase 44).

Skipped on purpose: login, payments, plan enforcement, CMS, comments on blog, newsletter, analytics/tracking.

## 11. Open questions (content needed before build)

Answered 2026-11-29:
- Phone / WhatsApp: +91 89899 98663 (`tel:+918989998663`, `https://wa.me/918989998663`)
- Email: sourav.vaswani01@gmail.com
- Address: Shiv Colony, Pimple Saudagar, PCMC, Pune 411017, Maharashtra
- Service area: all of India, online
- Refund / cancellation: draft a standard policy in `terms.html`; owner will revise later.

Still open:
1. **Office hours:** not given yet (default draft: Mon–Sat, 10:00 AM – 7:00 PM).
2. **Prices:** "Starting from" amount for each of the 14 services, and whether government fees are extra.
3. **Testimonials:** 3 real client quotes with name, business and city (with their consent). If none yet, the section stays hidden.
4. **Enquiry email delivery:** which inbox, and OK to use Resend (free tier, needs an API key added in Cloudflare by you) for sending?
5. **Blog:** 3 first article topics (suggested: "GST registration documents checklist", "How to reply to a GST notice", "Udyam registration: benefits and steps"). Will you write them, or should drafts be prepared for your review?
6. **Proof numbers:** years of experience, clients served, filings completed, cities served.
7. **Service area:** all of India online, or a specific city for in-person work?
8. **Refund / cancellation policy** text for the terms page.
