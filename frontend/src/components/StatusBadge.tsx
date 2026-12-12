import { statusName, type LoanStatusName } from '../lib/format'

const STYLES: Record<LoanStatusName, string> = {
  Funding: 'bg-sky-100 text-sky-900',
  Cancelled: 'bg-slate-200 text-slate-700',
  Active: 'bg-ok-soft text-ok',
  Breach: 'bg-warn-soft text-warn',
  Defaulted: 'bg-danger-soft text-danger',
  Repaid: 'bg-emerald-100 text-emerald-900',
  Closed: 'bg-slate-200 text-slate-700',
}

export function StatusBadge({ status }: { status: number | LoanStatusName }) {
  const name = typeof status === 'number' ? statusName(status) : status
  return (
    <span
      className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold tracking-wide ${STYLES[name]}`}
    >
      {name}
    </span>
  )
}
