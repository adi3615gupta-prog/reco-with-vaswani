/** Financial year (April to March) that a date falls in, as its starting calendar year. */
export const fyStartYear = (d: Date = new Date()): number => (d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1);

const isoToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Period of the financial year starting in `year` (YYYY-MM-DD). The running year ends today (so ageing is not dated
 *  in the future) unless `fullYear` asks for 31 March, e.g. depreciation's 180-day rule. */
export const fyRange = (year: number = fyStartYear(), fullYear = false) => {
  const end = `${year + 1}-03-31`;
  const today = isoToday();
  return { from: `${year}-04-01`, to: fullYear || end < today ? end : today };
};

const label = (y: number) => `FY ${String(y).slice(2)}-${String(y + 1).slice(2)}`;

/** Dropdown of the current and previous 4 financial years; picks set the period to 1 Apr - 31 Mar. */
export function FySelect({ fromDate, onChange, className, fullYear }: {
  fromDate: string;
  fullYear?: boolean;
  onChange: (from: string, to: string) => void;
  className?: string;
}) {
  const current = fyStartYear();
  const years = Array.from({ length: 5 }, (_, i) => current - i);
  return (
    <select
      aria-label="Financial year"
      value={fyStartYear(new Date(`${fromDate}T00:00:00`))}
      onChange={(e) => { const r = fyRange(Number(e.target.value), fullYear); onChange(r.from, r.to); }}
      className={className ?? 'h-8 px-2 bg-white border border-slate-200 rounded-lg text-slate-900 outline-none focus:border-indigo-500 cursor-pointer'}
    >
      {years.map((y) => <option key={y} value={y}>{label(y)}</option>)}
    </select>
  );
}
