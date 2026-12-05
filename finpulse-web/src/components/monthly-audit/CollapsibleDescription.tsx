import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';

interface CollapsibleDescriptionProps {
  text: string;
}

const EASE_OUT = 'ease-[cubic-bezier(0.23,1,0.32,1)]';

/**
 * First line of the text stays visible as a summary; the remaining lines (bullet pointers) fold open.
 * Single-line text is shown as-is.
 */
export default function CollapsibleDescription({ text }: CollapsibleDescriptionProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const [summary, ...details] = text.split('\n');

  if (details.length === 0) {
    return <p className="text-slate-600 text-xs leading-relaxed">{text}</p>;
  }

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(o => !o)}
        className={`flex w-full items-start gap-1.5 rounded-md text-left text-slate-600 text-xs leading-relaxed cursor-pointer hover:text-slate-900 active:scale-[0.98] transition-[transform,color] duration-150 ${EASE_OUT} motion-reduce:transition-none`}
      >
        <ChevronDown
          aria-hidden="true"
          className={`mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 ${EASE_OUT} motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
        />
        <span className="min-w-0">{summary}</span>
      </button>
      <div
        id={panelId}
        className={`grid transition-[grid-template-rows,opacity,visibility] duration-200 ${EASE_OUT} motion-reduce:transition-none ${
          open ? 'grid-rows-[1fr] opacity-100 visible' : 'grid-rows-[0fr] opacity-0 invisible'
        }`}
      >
        <div className="min-h-0 overflow-hidden">
          <p className="mt-1.5 pl-5 text-slate-600 text-xs leading-relaxed whitespace-pre-line">{details.join('\n')}</p>
        </div>
      </div>
    </div>
  );
}
