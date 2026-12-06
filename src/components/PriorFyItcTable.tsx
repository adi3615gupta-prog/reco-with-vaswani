import type { PriorFyItcRow } from '@/lib/priorFyItc';

const fmtDate = (d: Date) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const fmtINR = (v: number) => `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** Per-invoice list of earlier-FY ITC with its Section 16(4) deadline. Renders nothing when empty. */
export function PriorFyItcTable({ rows }: { rows: PriorFyItcRow[] }) {
  if (rows.length === 0) return null;
  const expiredCount = rows.filter((r) => r.expired).length;

  return (
    <section
      aria-label="Prior-FY ITC by Section 16(4) deadline"
      className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden"
    >
      <header className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-widest text-slate-700 dark:text-slate-300">
          Prior-FY ITC: Section 16(4) deadline
        </h3>
        <span className="text-[11px] text-slate-600 dark:text-slate-400">
          {expiredCount} of {rows.length} past deadline
        </span>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
            <tr>
              <th scope="col" className="text-left px-4 py-2 font-semibold">Invoice</th>
              <th scope="col" className="text-left px-4 py-2 font-semibold">Supplier</th>
              <th scope="col" className="text-left px-4 py-2 font-semibold">FY</th>
              <th scope="col" className="text-right px-4 py-2 font-semibold">Tax</th>
              <th scope="col" className="text-left px-4 py-2 font-semibold">Deadline</th>
              <th scope="col" className="text-left px-4 py-2 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={`${r.gstin}-${r.invoiceNo}-${i}`} className="border-t border-slate-100 dark:border-slate-800 text-slate-800 dark:text-slate-200">
                <td className="px-4 py-2 font-mono">{r.invoiceNo || '—'}</td>
                <td className="px-4 py-2">{r.supplierName || '—'}</td>
                <td className="px-4 py-2 font-mono">{r.financialYear}</td>
                <td className="px-4 py-2 text-right font-mono">{fmtINR(r.tax)}</td>
                <td className="px-4 py-2 font-mono">{fmtDate(r.deadline)}</td>
                <td className="px-4 py-2">
                  <span
                    className={
                      r.expired
                        ? 'inline-block rounded-full px-2 py-0.5 font-semibold text-rose-700 bg-rose-50 dark:text-rose-300 dark:bg-rose-950/50'
                        : 'inline-block rounded-full px-2 py-0.5 font-semibold text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/50'
                    }
                  >
                    {r.expired ? 'Expired' : 'Claimable'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
