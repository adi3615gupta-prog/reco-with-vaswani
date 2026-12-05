import { Check } from 'lucide-react';
import type { ReturnStepId, ReturnStepView } from '@/lib/returnsStepper';

interface ReturnsStepperBarProps {
  steps: ReturnStepView[];
  onSelect: (id: ReturnStepId) => void;
}

export function ReturnsStepperBar({ steps, onSelect }: ReturnsStepperBarProps) {
  return (
    <nav aria-label="GSTR-3B working steps" className="bg-white rounded-2xl border border-slate-200 px-3.5 py-3 overflow-x-auto">
      <ol className="flex items-start gap-2 min-w-max">
        {steps.map((step, index) => {
          const isReachable = step.status !== 'todo';
          const circleClass =
            step.status === 'current'
              ? 'bg-slate-900 text-white'
              : step.status === 'done'
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-300'
              : 'bg-slate-100 text-slate-500 border border-slate-200';

          const body = (
            <>
              <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 transition-colors duration-150 ${circleClass}`}>
                {step.status === 'done' ? <Check aria-hidden="true" className="w-3.5 h-3.5" /> : index + 1}
              </span>
              <span className="text-left">
                <span className={`block text-xs font-semibold ${step.status === 'todo' ? 'text-slate-500' : 'text-slate-900'}`}>{step.label}</span>
                <span className="block text-[11px] text-slate-500">{step.hint}</span>
              </span>
            </>
          );

          return (
            <li key={step.id} className="flex items-center gap-2">
              {isReachable ? (
                <button
                  type="button"
                  aria-current={step.status === 'current' ? 'step' : undefined}
                  onClick={() => onSelect(step.id)}
                  className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-slate-50 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  {body}
                </button>
              ) : (
                <span className="flex items-center gap-2 px-2 py-1">{body}</span>
              )}
              {index < steps.length - 1 && <span aria-hidden="true" className="w-6 h-px bg-slate-200 shrink-0" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
