import { useState } from 'react';
import { MessageSquarePlus, Pencil } from 'lucide-react';

interface RemarkEditorProps {
  value: string;
  locked: boolean;
  onSave: (text: string) => void;
  /** One-line layout for table rows: remark text, Edit link, and an inline input. */
  compact?: boolean;
  /** Compact only: a group-level remark shown greyed when this row has no remark of its own. */
  inherited?: string;
}

/** Shows a saved remark, and opens a box with a Save button to add or change it. */
export default function RemarkEditor({ value, locked, onSave, compact = false, inherited = '' }: RemarkEditorProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  const startEditing = () => { setDraft(value); setEditing(true); };
  const save = () => { onSave(draft.trim()); setEditing(false); };

  if (compact) {
    if (!editing) {
      return (
        <div className="flex items-center gap-2 min-w-0">
          {value && <span className="min-w-0 truncate text-amber-800" title={value}>{value}</span>}
          {!value && inherited && (
            <span className="min-w-0 truncate text-slate-500" title={`Group remark: ${inherited}`}>
              <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 mr-1.5">Group</span>
              <span className="italic">{inherited}</span>
            </span>
          )}
          {!locked && (
            <button
              type="button"
              onClick={startEditing}
              className="shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-700 hover:text-cyan-900 cursor-pointer"
            >
              {value ? <Pencil className="w-3 h-3" /> : <MessageSquarePlus className="w-3 h-3" />}
              <span>{value ? 'Edit remark' : 'Add remark'}</span>
            </button>
          )}
        </div>
      );
    }

    return (
      <div className="flex items-center gap-1.5">
        <input
          aria-label="Remark"
          type="text"
          autoFocus
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') save();
            if (e.key === 'Escape') setEditing(false);
          }}
          placeholder="Reason, or the action taken"
          className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-cyan-600/30"
        />
        <button
          type="button"
          onClick={save}
          className="shrink-0 px-2.5 py-1 rounded-md bg-cyan-700 hover:bg-cyan-800 text-white text-[11px] font-bold cursor-pointer"
        >
          Save
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="shrink-0 px-2.5 py-1 rounded-md border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          Cancel
        </button>
      </div>
    );
  }

  if (!editing) {
    return (
      <div className="w-full flex flex-wrap items-start gap-2 text-[11px]">
        {value && (
          <p className="flex-1 min-w-0 rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-amber-900 whitespace-pre-wrap break-words">
            <span className="font-semibold">Remark: </span>{value}
          </p>
        )}
        {!locked && (
          <button
            type="button"
            onClick={startEditing}
            className="flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
          >
            {value ? <Pencil className="w-3 h-3" /> : <MessageSquarePlus className="w-3 h-3" />}
            <span>{value ? 'Edit remark' : 'Add remark'}</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="w-full space-y-2">
      <textarea
        aria-label="Remark"
        rows={2}
        value={draft}
        onChange={e => setDraft(e.target.value)}
        placeholder="Reason, or the action taken"
        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-cyan-600/30"
      />
      <div className="flex gap-2">
        <button
          type="button"
          onClick={save}
          className="px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-800 text-white text-xs font-bold shadow-2xs cursor-pointer"
        >
          Save
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
