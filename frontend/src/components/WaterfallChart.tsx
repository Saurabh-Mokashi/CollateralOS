import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatUsdc } from '../lib/format'

export type WaterfallRow = {
  id: string
  amount: bigint
  toInterest: bigint
  toPrincipal: bigint
  toReserve: bigint
  toBorrower: bigint
  toPrepay: bigint
  blockNumber: bigint
}

function toNum(v: bigint): number {
  return Number(v) / 1e6
}

export function WaterfallChart({ rows }: { rows: WaterfallRow[] }) {
  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-line bg-panel p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted">
          Waterfall history
        </p>
        <p className="mt-4 text-sm text-ink-muted">No WaterfallExecuted events yet.</p>
      </div>
    )
  }

  const data = rows.map((r, i) => ({
    name: `#${i + 1}`,
    Interest: toNum(r.toInterest),
    Principal: toNum(r.toPrincipal),
    Reserve: toNum(r.toReserve),
    Borrower: toNum(r.toBorrower),
    Prepay: toNum(r.toPrepay),
    total: formatUsdc(r.amount),
  }))

  return (
    <div className="rounded-xl border border-line bg-panel p-5">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted">
        Waterfall history
      </p>
      <div className="mt-4 h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} stackOffset="none">
            <CartesianGrid strokeDasharray="3 3" stroke="#d7dee7" />
            <XAxis dataKey="name" tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} />
            <Tooltip
              formatter={(value) =>
                typeof value === 'number'
                  ? formatUsdc(BigInt(Math.round(value * 1e6)))
                  : String(value ?? '')
              }
            />
            <Legend />
            <Bar dataKey="Interest" stackId="a" fill="#0f766e" />
            <Bar dataKey="Principal" stackId="a" fill="#1d4ed8" />
            <Bar dataKey="Reserve" stackId="a" fill="#64748b" />
            <Bar dataKey="Borrower" stackId="a" fill="#0ea5e9" />
            <Bar dataKey="Prepay" stackId="a" fill="#b45309" />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
