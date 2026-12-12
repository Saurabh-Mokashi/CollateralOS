import { formatBps } from '../lib/format'

type Props = {
  ltvBps: number | bigint
  maxLtvBps: number | bigint
}

function bandColor(ltv: number, max: number): string {
  if (ltv > max) return 'bg-danger'
  if (ltv >= 7000) return 'bg-warn'
  return 'bg-ok'
}

function bandLabel(ltv: number, max: number): string {
  if (ltv > max) return 'Above covenant'
  if (ltv >= 7000) return 'Elevated'
  return 'Healthy'
}

export function LtvGauge({ ltvBps, maxLtvBps }: Props) {
  const ltv = Number(ltvBps)
  const max = Number(maxLtvBps)
  const pct = Math.min(100, (ltv / 10_000) * 100)
  const maxPct = Math.min(100, (max / 10_000) * 100)
  const color = bandColor(ltv, max)

  return (
    <div className="rounded-xl border border-line bg-panel p-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted">LTV</p>
          <p className="mt-1 font-mono text-3xl font-semibold tabular-nums text-ink">
            {formatBps(ltv)}
          </p>
        </div>
        <div className="text-right text-sm text-ink-muted">
          <p>Max {formatBps(max)}</p>
          <p className="mt-1 font-medium text-ink">{bandLabel(ltv, max)}</p>
        </div>
      </div>
      <div className="relative mt-5 h-3 overflow-hidden rounded-full bg-surface">
        <div className={`absolute inset-y-0 left-0 ${color}`} style={{ width: `${pct}%` }} />
        <div
          className="absolute inset-y-0 w-0.5 bg-ink/70"
          style={{ left: `${maxPct}%` }}
          title="Max LTV"
        />
      </div>
      <div className="mt-3 flex justify-between text-[11px] text-ink-muted">
        <span>0%</span>
        <span className="text-ok">green &lt; 70%</span>
        <span className="text-warn">amber 70% to max</span>
        <span className="text-danger">red &gt; max</span>
        <span>100%</span>
      </div>
    </div>
  )
}
