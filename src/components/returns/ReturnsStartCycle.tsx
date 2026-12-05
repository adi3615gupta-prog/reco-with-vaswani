import { buildReturnSteps } from '@/lib/returnsStepper';

interface ReturnsStartCycleProps {
  onStart: () => void;
}

// Each card sits on the ring at a fixed spot (desktop only). Mobile stacks them below START.
const CARD_POSITIONS = [
  'md:top-0 md:left-1/2 md:-translate-x-1/2',
  'md:top-[22%] md:right-0',
  'md:bottom-[2%] md:right-[8%]',
  'md:bottom-[2%] md:left-[8%]',
  'md:top-[22%] md:left-0',
];

export function ReturnsStartCycle({ onStart }: ReturnsStartCycleProps) {
  const steps = buildReturnSteps('setup');

  return (
    <section aria-label="GSTR-3B working cycle" className="bg-white rounded-2xl border border-slate-200 px-4 py-8 sm:px-6">
      <div className="flex flex-col items-center gap-6 md:relative md:h-[500px] md:gap-0">
        <div
          aria-hidden="true"
          className="hidden md:block absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[320px] h-[320px] rounded-full border border-dashed border-slate-300"
        />

        <div className="md:absolute md:left-1/2 md:top-1/2 md:-translate-x-1/2 md:-translate-y-1/2 z-10">
          <button
            type="button"
            onClick={onStart}
            className="w-36 h-36 rounded-full bg-slate-900 text-white shadow-lg flex flex-col items-center justify-center gap-0.5 transition-transform duration-150 ease-out motion-safe:hover:scale-[1.03] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-300"
          >
            <span className="text-lg font-bold tracking-wide">START</span>
            <span className="text-[11px] text-slate-300">GSTR-3B working</span>
          </button>
        </div>

        <ol className="w-full flex flex-col gap-3 md:contents">
          {steps.map((step, index) => (
            <li
              key={step.id}
              className={`relative z-10 w-full md:w-56 md:absolute ${CARD_POSITIONS[index]} flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm`}
            >
              <span className="w-7 h-7 shrink-0 rounded-full bg-slate-900 text-white text-xs font-semibold flex items-center justify-center">
                {index + 1}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-900">{step.label}</span>
                <span className="block text-xs text-slate-500">{step.hint}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
