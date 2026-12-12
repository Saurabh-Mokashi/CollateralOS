import { formatBps, formatUsdc } from '../lib/format'

type Props = {
  raised: bigint
  principal: bigint
  progressBps?: bigint | number
}

export function FundingBar({ raised, principal, progressBps }: Props) {
  const bps =
    progressBps !== undefined
      ? Number(progressBps)
      : principal === 0n
        ? 0
        : Number((raised * 10_000n) / principal)
  const pct = Math.min(100, bps / 100)

  return (
    <div className="rounded-xl border border-line bg-panel p-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted">
            Funding
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">
            {formatUsdc(raised)}
          </p>
        </div>
        <p className="text-sm text-ink-muted">
          of {formatUsdc(principal)} · {formatBps(bps)}
        </p>
      </div>
      <div className="mt-4 h-3 overflow-hidden rounded-full bg-surface">
        <div
          className="h-full rounded-full bg-accent transition-all duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}
