import React from 'react';
import { ArrowLeft, ChevronRight, FileText, Landmark, ShieldAlert, Clock } from 'lucide-react';

interface NoticesHubProps {
  onBack: () => void;
  onOpenGst: () => void;
  onOpenIncomeTax: () => void;
}

interface HubCardProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action: string;
  status: { label: string; tone: 'muted' | 'live' };
  onClick: () => void;
}

function HubCard({ icon, title, description, action, status, onClick }: HubCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group w-full text-left bg-white border border-slate-200 rounded-xl p-6 flex flex-col gap-5 transition-colors hover:border-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
    >
      <div className="flex items-start justify-between">
        <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
          {icon}
        </div>
        <span
          className={
            status.tone === 'live'
              ? 'text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700'
              : 'text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-500'
          }
        >
          {status.label}
        </span>
      </div>

      <div className="space-y-1.5">
        <h4 className="text-base font-semibold text-slate-900">{title}</h4>
        <p className="text-sm text-slate-500 leading-relaxed">{description}</p>
      </div>

      <div className="mt-auto flex items-center justify-between text-sm font-medium text-slate-700">
        <span>{action}</span>
        <ChevronRight className="w-4 h-4 text-slate-400 transition-transform group-hover:translate-x-0.5" />
      </div>
    </button>
  );
}

/**
 * Notices & Orders Autonomous Suite: entry hub with two notice types.
 */
export function NoticesHub({ onBack, onOpenGst, onOpenIncomeTax }: NoticesHubProps) {
  return (
    <div className="min-h-[70vh] bg-slate-50 rounded-2xl p-6 md:p-10">
      <div className="max-w-5xl mx-auto space-y-8">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to all suites</span>
        </button>

        <header className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-white border border-slate-200 text-slate-700 flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs uppercase tracking-wider text-slate-500">2 notice types</p>
            <h3 className="text-2xl font-semibold text-slate-900">Notices &amp; Orders Autonomous Suite</h3>
          </div>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <HubCard
            icon={<FileText className="w-5 h-5" />}
            title="GST Notices"
            description="Portal notice scanner, ASMT-10, DRC-01 and DRC-07 tracking, reconciliation and reply drafting."
            action="Open GST Notices"
            status={{ label: 'Live', tone: 'live' }}
            onClick={onOpenGst}
          />
          <HubCard
            icon={<Landmark className="w-5 h-5" />}
            title="Income Tax Notices"
            description="Income Tax Department notices and orders: intimations, demands and scrutiny notices."
            action="Open Income Tax Notices"
            status={{ label: 'Coming soon', tone: 'muted' }}
            onClick={onOpenIncomeTax}
          />
        </div>
      </div>
    </div>
  );
}

interface IncomeTaxNoticesComingSoonProps {
  onBack: () => void;
}

/** Placeholder for the Income Tax Notices card until that module is built. */
export function IncomeTaxNoticesComingSoon({ onBack }: IncomeTaxNoticesComingSoonProps) {
  return (
    <div className="min-h-[60vh] bg-slate-50 rounded-2xl p-6 md:p-10 flex items-center justify-center">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center">
          <Clock className="w-6 h-6" />
        </div>
        <h3 className="text-lg font-semibold text-slate-900">Income Tax Notices</h3>
        <p className="text-sm text-slate-500 leading-relaxed">
          This module is not built yet. The Notices &amp; Orders suite currently covers GST notices only.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Notices Hub</span>
        </button>
      </div>
    </div>
  );
}
