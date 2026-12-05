import { AlertTriangle, Users } from 'lucide-react';
import { salaryQueryKey, type SalaryScan } from '@/lib/salaryScan';
import RemarkEditor from './RemarkEditor';

interface SalaryPaymentsPanelProps {
  scan?: SalaryScan;
  locked?: boolean;
  /** Remarks keyed by query key */
  remarks?: Record<string, string>;
  onSaveRemark?: (key: string, text: string) => void;
}

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

function monthLabel(ym: string): string {
  const [y, m] = ym.split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${names[Number(m) - 1] || m} ${y}`;
}

export default function SalaryPaymentsPanel({ scan, locked = false, remarks = {}, onSaveRemark }: SalaryPaymentsPanelProps) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 space-y-5">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
            <Users className="w-4 h-4 text-cyan-700" />
            <span>Salary payments (per employee)</span>
          </h3>
          <p className="text-xs text-slate-500">
            Salary paid to each employee ledger (Salary Payable Employee). The same amount paid twice in one month is queried. The same amount in different months is normal.
          </p>
        </div>
      </div>

      {!scan && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500">
          Salary payments are read with the 3.12 sync above.
        </div>
      )}

      {scan && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Employees paid</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">{scan.employeeCount}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Salary payments</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">{scan.paymentCount}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Total paid</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">{inr(scan.totalPaid)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Queries</div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">{scan.issues.length}</div>
            </div>
          </div>

          {scan.issues.length === 0 && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-800">
              No employee was paid the same amount twice in one month.
            </div>
          )}

          <ul className="space-y-2.5">
            {scan.issues.map((i, idx) => (
              <li key={`${i.employee}-${i.month}-${idx}`} className="rounded-xl border border-slate-200 p-3.5 flex gap-3">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-rose-600" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2 py-0.5 rounded-md border font-semibold bg-rose-50 text-rose-700 border-rose-200">High</span>
                    <span className="font-semibold text-slate-900 break-words">{i.employee}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-600">{monthLabel(i.month)}</span>
                  </div>
                  <p className="text-xs text-slate-600">
                    Paid twice: {inr(i.amount)} on {i.first.date} (Payment #{i.first.voucherNumber}, from {i.first.paidFrom}) and {i.second.date} (Payment #{i.second.voucherNumber}, from {i.second.paidFrom}).
                  </p>
                  <p className="text-[11px] text-slate-500">Check for a duplicate salary payment. If it is two genuine instalments, note the reason.</p>
                  <RemarkEditor
                    value={remarks[salaryQueryKey(i)] || ''}
                    locked={locked}
                    onSave={text => onSaveRemark?.(salaryQueryKey(i), text)}
                  />
                </div>
                <div className="font-mono tabular-nums text-xs font-bold text-slate-900 shrink-0">{inr(i.amount)}</div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
